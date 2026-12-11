/**
 * PAINEL IRIS DO PEDIDO (raspa R2, item 13): o Briefing de visita (a faixa do topo), a IRIS Analisa e o «Criar pedido com N
 * produtos». A aba Recomprar é `pedido.recomprar.ts`; o «Expandir mix» é `pedido.expandirMix.ts` (já prontos).
 *
 * ── O que o V1 fazia (`RepOne/backend/src/modules/orders/orders.controller.ts`) ──────────────────────────────────────
 *   - `POST /orders/iris-panel-narrative` (1846-1892): o NAVEGADOR mandava os números (críticos, em risco, produto, dias) e o
 *     servidor só os pedia ao modelo — o texto saía de números que ninguém conferia; o prompt dizia «45+ dias» e o SQL
 *     usava 120 (inconsistência registrada na missão); sem cache, a cada abertura.
 *   - `POST /orders/iris-analisa` (1500-1709): coletava últimos 8 pedidos, total 12m × 12m anteriores, nº de pedidos, primeiro
 *     e último, produtos parados 30+/críticos 120+, produtos nunca comprados e as 3 categorias do ano, e pedia um JSON
 *     `{raio_x, oportunidade_principal, alertas[2], argumentos[3], frase_abertura}`. Quando o modelo não devolvia JSON, o V1
 *     INVENTAVA um objeto com o texto cru no «raio_x» (1654-1665).
 *
 * ── O que o V2 faz (a IRIS NARRA, o servidor MEDE: memória `iris-executora-nao-formula`) ─────────────────────────────
 *   1. TODO número vem do servidor (nada do corpo da requisição); o prompt leva só os fatos medidos, com os limiares REAIS
 *      (30/60/120 dias: a inconsistência 45×120 some porque o texto usa a mesma constante do SQL);
 *   2. o texto que volta é CONFERIDO: qualquer número que não esteja nos fatos, a palavra «comissão» ou um placeholder
 *      («[Nome]») derruba o texto e a tela mostra só os números medidos — nunca um texto que o servidor não confirma;
 *   3. sem IA (gate da IRIS, `podeUsarIrisChat`), sem chave ou com o provedor fora do ar, a resposta TRAZ os números e diz
 *      o porquê em palavras do REP; resposta fora do formato NÃO vira objeto inventado (o V1 inventava);
 *   4. cache em memória por (tenant, usuário, cliente, indústria, tabela, tipo, assinatura dos fatos), TTL de 30 min — o
 *      mesmo da leitura dos mapas (`shared/irisLeitura.ts`): um REP que abre e fecha o painel várias vezes na mesma visita não
 *      paga o modelo de novo, e como a assinatura dos fatos entra na chave, um pedido novo (ou uma compra importada) muda os
 *      fatos e o cache se desfaz sozinho; falha NUNCA é guardada (a próxima abertura tenta de novo);
 *   5. lei VENDAS (nunca «comissão»), o REP vende PELA indústria (nada de margem/desconto como coisa dele);
 *   6. o cliente HTTP do provedor é injetável (`ChamadaLlm`): os testes provam prompt e parse com um dublê, sem chamar ninguém.
 *
 *   «Criar pedido com N produtos»: o V1 DESCARTAVA itens e cliente ao abrir o pedido (`IrisPanel.tsx`, estranheza do corpus
 *   §3). Aqui a rota monta um RASCUNHO do próprio REP (serviço `salvarRascunho`, mesmas travas de escrita de pedido) com
 *   cliente, indústria, tabela, os descontos padrão e os itens COM CÓDIGO e quantidade, e a tela abre o editor sobre ele.
 *   Origem do rascunho = `iris` (a lista foi montada pela IRIS e é o que a janela de rascunhos mostra como «preparado pela
 *   IRIS»; o CHECK aceita janela/iris/duplicacao/importacao). Reversível numa constante. A conferência e a gravação moram
 *   em `pedido.rascunhoDeItens.ts` (R4 B1), o molde que o funil «Importar para o pedido» também usa.
 */
import { createHash } from "node:crypto";
import type { Request } from "express";
import { pedidoAutoriaClause } from "../../shared/carteira";
import { pedidoTemItensSQL } from "../../shared/pedidoComItens";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../shared/scope";
import { MODEL_HAIKU } from "../iris/router";
import { podeUsarIrisChat } from "../iris/entitlement";
import {
  brlTexto,
  canonico,
  idDeRascunhoValido,
  inteiroDoCorpo,
} from "./pedido.regras";
import * as repo from "./pedido.repositorio";
import { emLeitura, usuarioDaRequisicao } from "./pedido.leitura";
import { dataBR, exigirClienteEIndustria } from "./pedido.service";
import { ErroPedido, type Rascunho } from "./pedido.tipos";
import {
  DIAS_ATENCAO,
  DIAS_CRITICA,
  montarRecomprar,
  type PainelRecomprar,
} from "./pedido.recomprar";
import type { DescontosDoCatalogo } from "./pedido.consultaCliente";
import { criarRascunhoDeItens } from "./pedido.rascunhoDeItens";

/** Origem do rascunho criado pelo painel (CHECK `rsc_origem`). Mudar para `janela` desliga o selo «IRIS preparou». */
export const ORIGEM_DO_RASCUNHO_DO_PAINEL = "iris" as const;
/** TTL do cache do texto da IRIS (o mesmo dos mapas, `shared/irisLeitura.ts`). */
export const CACHE_IRIS_MS = 30 * 60_000;
const CACHE_MAXIMO = 300;
const LIMITE_ITENS_DO_RASCUNHO = 150;

/* ============================== o cliente do provedor (injetável) ============================== */

export interface PedidoAoModelo {
  system: string;
  usuario: string;
  maxTokens: number;
}
export type RespostaDoModelo =
  | { ok: true; texto: string }
  | { ok: false; motivo: "sem_chave" | "provedor" | "formato" };
/** O que se injeta nos testes no lugar do `fetch` à Anthropic. */
export type ChamadaLlm = (p: PedidoAoModelo) => Promise<RespostaDoModelo>;

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

/** Padrão `bi/iris-llm.ts` e `shared/irisLeitura.ts`: fetch cru, Haiku, sem raciocínio (redação curta sobre fatos prontos). */
export const chamarAnthropic: ChamadaLlm = async (p) => {
  const chave = process.env.ANTHROPIC_API_KEY;
  if (!chave) {
    console.error(
      "❌ [IRIS-PEDIDO] ANTHROPIC_API_KEY ausente — painel sem texto.",
    );
    return { ok: false, motivo: "sem_chave" };
  }
  try {
    const resp = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": chave,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        model: MODEL_HAIKU,
        max_tokens: p.maxTokens,
        thinking: { type: "disabled" },
        system: p.system,
        messages: [{ role: "user", content: p.usuario }],
      }),
    });
    if (!resp.ok) {
      console.error(
        `❌ [IRIS-PEDIDO] Anthropic respondeu ${resp.status}:`,
        (await resp.text().catch(() => "")).slice(0, 200),
      );
      return { ok: false, motivo: "provedor" };
    }
    const dados = (await resp.json()) as {
      content?: { type?: string; text?: string }[];
    };
    const texto = (Array.isArray(dados?.content) ? dados.content : []).find(
      (b) => b?.type === "text",
    )?.text;
    if (!texto || texto.trim() === "") return { ok: false, motivo: "formato" };
    return { ok: true, texto };
  } catch (e) {
    console.error(
      "❌ [IRIS-PEDIDO] falha na chamada:",
      e instanceof Error ? e.message : e,
    );
    return { ok: false, motivo: "provedor" };
  }
};

export interface DependenciasDaIris {
  chamar: ChamadaLlm;
  agora: () => number;
}
const PADRAO: DependenciasDaIris = { chamar: chamarAnthropic, agora: Date.now };

/* ============================== as leis e os prompts (puros, testáveis) ============================== */

/** As leis da casa, em todo prompt: VENDAS, o REP vende PELA indústria, só os fatos medidos. */
export const LEIS_DO_PAINEL = `Leis inegociáveis: NUNCA diga 'comissão' (é sigilo) — fale em vendas, faturamento, recompra, oportunidade. O REP vende PELA indústria: nunca fale de margem, preço ou desconto como coisa dele. Só use os FATOS dados — NUNCA invente número, nome, produto ou data; copie os valores exatamente como estão nos fatos. Nunca use placeholder entre colchetes. Português do Brasil, direto e específico, sem markdown e sem emoji.`;

export const SYSTEM_BRIEFING = `Você é a IRIS, a parceira de um REPRESENTANTE comercial de autopeças. Escreva o BRIEFING DE VISITA deste cliente: no máximo 3 frases curtas, em texto corrido, sem bullets: o que fazer, por que agora e qual produto priorizar (pelo código). Nunca repita o nome do cliente no meio da frase.
${LEIS_DO_PAINEL}
Responda SOMENTE o texto do briefing.`;

export const SYSTEM_ANALISA = `Você é a IRIS, a parceira de um REPRESENTANTE comercial de autopeças. Analise os FATOS deste cliente com esta indústria e gere um briefing estratégico para ele.
${LEIS_DO_PAINEL}
Responda SOMENTE com um JSON válido, sem markdown e sem texto antes ou depois, com esta estrutura exata:
{"raio_x":"2 frases sobre o perfil e o momento deste cliente com esta indústria","oportunidade_principal":"1 frase sobre a maior oportunidade agora","alertas":["alerta curto 1","alerta curto 2"],"argumentos":["argumento 1","argumento 2","argumento 3"],"frase_abertura":"frase natural para o representante ligar ou visitar o cliente, usando o nome EXATO dado em cliente_nome_curto"}`;

export interface FatosDoBriefing {
  cliente: string;
  industria: string;
  pedidos_com_a_industria: number;
  produtos_parados: number;
  criticos: number;
  /** a régua real do servidor: o texto fala «{n} dias» com ESTE número */
  dias_para_critico: number;
  em_risco: string;
  produto_prioritario: {
    codigo: string;
    nome: string | null;
    dias_sem_compra: number;
  } | null;
}

/** Os fatos do briefing saem do Recomprar JÁ calculado (mesmos números da aba): nada vem do navegador. */
export function fatosDoBriefing(
  nomeCliente: string,
  r: PainelRecomprar,
): FatosDoBriefing {
  const topo = r.itens[0] ?? null;
  return {
    cliente: nomeCliente,
    industria: r.industria,
    pedidos_com_a_industria: r.total_pedidos,
    produtos_parados: r.contagens.produtos,
    criticos: r.contagens.criticos,
    dias_para_critico: DIAS_CRITICA,
    em_risco: r.em_risco_txt,
    produto_prioritario: topo
      ? {
          codigo: topo.codigo,
          nome: topo.nome,
          dias_sem_compra: topo.dias_sem_compra,
        }
      : null,
  };
}

export const usuarioDoBriefing = (f: FatosDoBriefing): string =>
  `FATOS MEDIDOS:\n${JSON.stringify(f)}\nEscreva o briefing de visita em 2 a 3 frases curtas.`;

export const usuarioDaAnalise = (f: FatosDaAnalise): string =>
  `FATOS MEDIDOS:\n${JSON.stringify(f)}`;

/* ============================== a conferência do texto (o que a IRIS escreve não inventa) ============================== */

const NUMERO = /\d+(?:[.,]\d+)*/g;

/** As formas em que um número dos fatos pode aparecer no texto: os dígitos e, se tem decimais, a parte inteira. */
function formasDoNumero(t: string): string[] {
  const formas = [t.replace(/\D/g, "")];
  const m = /^(\d+(?:[.,]\d{3})*)[.,]\d{1,2}$/.exec(t);
  if (m) formas.push(m[1]!.replace(/\D/g, ""));
  return formas;
}

/** Todos os números que o texto PODE citar: os que estão nos fatos (e a parte inteira dos valores em reais). */
export function numerosPermitidos(fatos: unknown): Set<string> {
  const s = new Set<string>();
  for (const t of JSON.stringify(fatos).match(NUMERO) ?? []) {
    for (const f of formasDoNumero(t)) s.add(f);
  }
  return s;
}

export type VeredictoDoTexto =
  | { ok: true }
  | {
      ok: false;
      motivo: "numero_inventado" | "comissao" | "placeholder" | "vazio";
      detalhe?: string;
    };

/**
 * O texto da IRIS só vale se (a) cada número que ele cita está nos fatos, (b) não diz «comissão» e (c) não deixou um
 * placeholder («[Nome]»). Qualquer reprovação derruba o texto inteiro: a tela mostra só os números medidos.
 */
export function conferirTexto(
  texto: string,
  permitidos: Set<string>,
): VeredictoDoTexto {
  if (texto.trim() === "") return { ok: false, motivo: "vazio" };
  if (/comiss/i.test(texto)) return { ok: false, motivo: "comissao" };
  if (/\[[^\]]*\]|\{\{|\}\}/.test(texto)) {
    return { ok: false, motivo: "placeholder" };
  }
  for (const t of texto.match(NUMERO) ?? []) {
    const d = t.replace(/\D/g, "");
    if (!permitidos.has(d)) {
      return { ok: false, motivo: "numero_inventado", detalhe: t };
    }
  }
  return { ok: true };
}

export interface AnaliseDaIris {
  raio_x: string;
  oportunidade_principal: string;
  alertas: string[];
  argumentos: string[];
  frase_abertura: string;
}

function extrairJson(texto: string): unknown {
  const limpo = texto
    .replace(/```json\s*/gi, "")
    .replace(/```/g, "")
    .trim();
  try {
    return JSON.parse(limpo);
  } catch {
    const a = limpo.indexOf("{");
    const b = limpo.lastIndexOf("}");
    if (a === -1 || b <= a) return null;
    try {
      return JSON.parse(limpo.slice(a, b + 1));
    } catch {
      return null;
    }
  }
}

const textoDe = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const listaDe = (v: unknown, max: number): string[] =>
  Array.isArray(v)
    ? v
        .map(textoDe)
        .filter((x) => x !== "")
        .slice(0, max)
    : [];

/**
 * A resposta do modelo → a análise. Sem `raio_x` (ou sem JSON) = `null`: NÃO se inventa um objeto com o texto cru (o V1
 * fazia, `orders.controller.ts:1654-1665`). O resto é aparado: no máximo 3 alertas e 4 argumentos.
 */
export function lerAnalise(texto: string): AnaliseDaIris | null {
  const j = extrairJson(texto) as Record<string, unknown> | null;
  if (!j || typeof j !== "object") return null;
  const raio = textoDe(j.raio_x);
  if (raio === "") return null;
  return {
    raio_x: raio,
    oportunidade_principal: textoDe(j.oportunidade_principal),
    alertas: listaDe(j.alertas, 3),
    argumentos: listaDe(j.argumentos, 4),
    frase_abertura: textoDe(j.frase_abertura),
  };
}

const textosDaAnalise = (a: AnaliseDaIris): string[] => [
  a.raio_x,
  a.oportunidade_principal,
  ...a.alertas,
  ...a.argumentos,
  a.frase_abertura,
];

/* ============================== o cache (em memória, curto) ============================== */

const cache = new Map<string, { em: number; v: unknown }>();
const voando = new Map<string, Promise<unknown>>();

export function limparCacheDoPainel(): void {
  cache.clear();
  voando.clear();
}

const assinatura = (fatos: unknown): string =>
  createHash("sha256").update(JSON.stringify(fatos)).digest("hex").slice(0, 16);

/** Cache de sucesso + junção de chamadas simultâneas (a janela abre duas vezes em modo estrito; paga-se uma). */
async function comCache<T>(
  chave: string,
  agora: () => number,
  produzir: () => Promise<{ valor: T; guardar: boolean }>,
): Promise<T> {
  const quente = cache.get(chave);
  if (quente && agora() - quente.em < CACHE_IRIS_MS) return quente.v as T;
  const emVoo = voando.get(chave);
  if (emVoo) return (await emVoo) as T;
  const p = produzir().then(({ valor, guardar }) => {
    if (guardar) {
      if (cache.size >= CACHE_MAXIMO) {
        const mais_velho = cache.keys().next().value;
        if (mais_velho !== undefined) cache.delete(mais_velho);
      }
      cache.set(chave, { em: agora(), v: valor });
    }
    return valor;
  });
  voando.set(chave, p);
  try {
    return await p;
  } finally {
    voando.delete(chave);
  }
}

/* ============================== o que o REP lê quando a IRIS não escreve ============================== */

export type MotivoSemTexto =
  "sem_ia" | "sem_chave" | "indisponivel" | "texto_recusado";

export const MENSAGEM_SEM_TEXTO: Record<MotivoSemTexto, string> = {
  sem_ia:
    "A análise da IRIS está desligada para o seu usuário (plano de IA inativo). Os números abaixo são os medidos pelo RepOne.",
  sem_chave:
    "A IRIS não pôde escrever agora: a chave do provedor de IA não está configurada neste ambiente. Os números abaixo são os medidos pelo RepOne.",
  indisponivel:
    "A IRIS não conseguiu escrever agora (o provedor de IA não respondeu). Os números abaixo são os medidos pelo RepOne; tente de novo em instantes.",
  texto_recusado:
    "A IRIS escreveu algo que não bate com os números medidos, então descartei o texto. Os números abaixo são os medidos pelo RepOne.",
};

const motivoDaFalha = (
  m: "sem_chave" | "provedor" | "formato",
): MotivoSemTexto => (m === "sem_chave" ? "sem_chave" : "indisponivel");

/* ============================== a coleta dos fatos (só leitura) ============================== */

export interface FatosDaAnalise {
  cliente_nome_curto: string;
  cliente: string;
  industria: string;
  janela_meses: 12;
  faturamento_12m: string;
  faturamento_12m_anterior: string;
  /** «+12,3%» sobre os 12 meses anteriores; `null` quando não havia faturamento antes */
  variacao_12m: string | null;
  pedidos_12m: number;
  primeiro_pedido: string | null;
  ultimo_pedido: string | null;
  dias_desde_o_ultimo_pedido: number | null;
  ultimos_pedidos: {
    pedido: string;
    data: string;
    total: string;
    itens: number;
  }[];
  categorias_12m: { nome: string; total: string; produtos: number }[];
  produtos_parados: number;
  /** o limiar do crítico, o MESMO do SQL e da aba Recomprar */
  dias_para_critico: number;
  dias_para_parado: number;
  criticos: number;
  em_risco: string;
  produtos_nunca_comprados: number;
  parados_mais_urgentes: {
    codigo: string;
    nome: string | null;
    dias_sem_compra: number;
    urgencia: string;
  }[];
}

export interface ContextoMedido {
  cliente: string;
  industria: string;
  tabela: string;
  fatos: FatosDaAnalise;
  recomprar: PainelRecomprar;
}

/** O nome com que o REP chama o cliente: o reduzido, senão a razão social (o V1 cortava a razão em 2 palavras). */
async function nomesDoCliente(
  cx: repo.Cx,
  cliente: number,
): Promise<{ curto: string; cheio: string }> {
  const r = (
    await cx.query(
      `SELECT COALESCE(NULLIF(btrim(cli_nomred), ''), NULLIF(btrim(cli_nome), ''), 'cliente ' || cli_codigo::text) AS curto,
              COALESCE(NULLIF(btrim(cli_nome), ''), NULLIF(btrim(cli_nomred), ''), 'cliente ' || cli_codigo::text) AS cheio
         FROM clientes WHERE cli_codigo = $1`,
      [cliente],
    )
  ).rows[0] as { curto: string; cheio: string } | undefined;
  return {
    curto: r?.curto ?? `cliente ${cliente}`,
    cheio: r?.cheio ?? `cliente ${cliente}`,
  };
}

/** Os fatos da Analisa: o que o V1 coletava (1500-1709), na transação de leitura, com a autoria de quem pede. */
export async function coletarContexto(
  req: Request,
  clienteEntrada: unknown,
  industriaEntrada: unknown,
  tabelaEntrada: unknown,
  doPedido: DescontosDoCatalogo = {},
): Promise<ContextoMedido> {
  const user = usuarioDaRequisicao(req);
  const cliente = inteiroDoCorpo(clienteEntrada, "cliente");
  const industria = inteiroDoCorpo(industriaEntrada, "industria");
  const tabelaPedida =
    typeof tabelaEntrada === "string" ? tabelaEntrada.trim() : "";
  return emLeitura(req, async (cx) => {
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    const ind = await exigirClienteEIndustria(
      req,
      cx,
      escopo,
      user,
      cliente,
      industria,
    );
    const recomprar = await montarRecomprar(req, cx, escopo, user, {
      cliente,
      industria,
      tabelaPedida,
      doPedido,
      ind,
    });
    const hoje = await repo.hojeNoBrasil(cx);
    const params: unknown[] = [cliente, industria, hoje];
    const autoria = await pedidoAutoriaClause(req, params, "p", {
      escopo,
      leitor: cx as unknown as LeitorSql,
    });
    const venda = `p.ped_cliente = $1 AND p.ped_industria = $2 AND p.ped_situacao IN ('P','F')
              AND p.ped_data >= DATE '1990-01-01' AND p.ped_data <= $3::date AND ${pedidoTemItensSQL("p")}${autoria}`;
    const nomes = await nomesDoCliente(cx, cliente);

    const fin = (
      await cx.query(
        `WITH t AS (
           SELECT COALESCE(sum(p.ped_totliq::numeric) FILTER (WHERE p.ped_data >= $3::date - interval '12 months'), 0) AS t12,
                  COALESCE(sum(p.ped_totliq::numeric) FILTER (WHERE p.ped_data >= $3::date - interval '24 months'
                                                               AND p.ped_data <  $3::date - interval '12 months'), 0) AS t24,
                  count(*) FILTER (WHERE p.ped_data >= $3::date - interval '12 months') AS n12,
                  max(p.ped_data) AS ult, min(p.ped_data) AS prim
             FROM pedidos p WHERE ${venda})
         SELECT t12::numeric(14,2)::text AS t12, t24::numeric(14,2)::text AS t24, n12::text AS n12,
                to_char(ult, 'YYYY-MM-DD') AS ult, to_char(prim, 'YYYY-MM-DD') AS prim,
                ($3::date - ult)::text AS dias,
                CASE WHEN t24 > 0 THEN round((t12 - t24) * 100 / t24, 1)::text END AS variacao
           FROM t`,
        params,
      )
    ).rows[0] as Record<string, string | null>;

    const ultimos = (
      await cx.query(
        `SELECT p.ped_pedido AS pedido, to_char(p.ped_data, 'YYYY-MM-DD') AS data,
                COALESCE(p.ped_totliq::numeric, 0)::numeric(14,2)::text AS total,
                (SELECT count(*) FROM itens_ped i WHERE i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria)::text AS n
           FROM pedidos p WHERE ${venda}
          ORDER BY p.ped_data DESC, p.ped_pedido DESC LIMIT 8`,
        params,
      )
    ).rows as Record<string, string>[];

    const cats = (
      await cx.query(
        `SELECT COALESCE(g.gru_nome, 'Sem categoria') AS nome, sum(i.ite_totliquido::numeric)::numeric(14,2)::text AS total,
                count(DISTINCT TRIM(i.ite_produto))::text AS produtos
           FROM pedidos p
           JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
           LEFT JOIN LATERAL (SELECT pro_grupo FROM cad_prod
                               WHERE pro_industria = p.ped_industria AND TRIM(pro_codprod) = TRIM(i.ite_produto)
                               ORDER BY pro_id LIMIT 1) c ON true
           LEFT JOIN grupos g ON g.gru_codigo = c.pro_grupo
          WHERE ${venda} AND p.ped_data >= $3::date - interval '12 months'
          GROUP BY COALESCE(g.gru_nome, 'Sem categoria')
          ORDER BY sum(i.ite_totliquido::numeric) DESC NULLS LAST LIMIT 3`,
        params,
      )
    ).rows as Record<string, string>[];

    // produtos da tabela que o cliente NUNCA comprou desta indústria (os candidatos do «Expandir mix», sem o filtro da carteira)
    const jaCompra = new Set(
      (await repo.codigosJaComprados(cx, cliente, industria)).map((c) =>
        c.toUpperCase(),
      ),
    );
    const catalogo = await repo.produtosDaTabelaComPreco(
      cx,
      industria,
      recomprar.tabela,
    );
    const nuncaComprados = new Set(
      catalogo
        .map((p) => p.codigo.trim().toUpperCase())
        .filter((k) => !jaCompra.has(k)),
    ).size;

    const brl = (t: string | null | undefined): string => brlTexto(t ?? "0");
    const variacao = fin.variacao
      ? `${Number(fin.variacao) >= 0 ? "+" : ""}${fin.variacao.replace(".", ",")}%`
      : null;
    const fatos: FatosDaAnalise = {
      cliente_nome_curto: nomes.curto,
      cliente: nomes.cheio,
      industria: ind.nomeIndustria,
      janela_meses: 12,
      faturamento_12m: brl(fin.t12),
      faturamento_12m_anterior: brl(fin.t24),
      variacao_12m: variacao,
      pedidos_12m: Number(fin.n12 ?? 0),
      primeiro_pedido: fin.prim ? dataBR(fin.prim) : null,
      ultimo_pedido: fin.ult ? dataBR(fin.ult) : null,
      dias_desde_o_ultimo_pedido:
        fin.dias !== null && fin.dias !== undefined ? Number(fin.dias) : null,
      ultimos_pedidos: ultimos.map((u) => ({
        pedido: u.pedido!.trim(),
        data: dataBR(u.data!),
        total: brl(u.total),
        itens: Number(u.n),
      })),
      categorias_12m: cats.map((c) => ({
        nome: c.nome!,
        total: brl(c.total),
        produtos: Number(c.produtos),
      })),
      produtos_parados: recomprar.contagens.produtos,
      dias_para_critico: DIAS_CRITICA,
      dias_para_parado: DIAS_ATENCAO,
      criticos: recomprar.contagens.criticos,
      em_risco: recomprar.em_risco_txt,
      produtos_nunca_comprados: nuncaComprados,
      parados_mais_urgentes: recomprar.itens.slice(0, 5).map((i) => ({
        codigo: i.codigo,
        nome: i.nome,
        dias_sem_compra: i.dias_sem_compra,
        urgencia: i.urgencia,
      })),
    };
    return {
      cliente: nomes.curto,
      industria: ind.nomeIndustria,
      tabela: recomprar.tabela,
      fatos,
      recomprar,
    };
  });
}

/* ============================== o Briefing de visita ============================== */

export interface BriefingDaIris {
  /** o gate da IRIS deixou escrever? (`false` = a faixa diz que está desligada) */
  ia: boolean;
  texto: string | null;
  motivo: MotivoSemTexto | null;
  /** o que a tela diz quando não há texto */
  mensagem: string | null;
  /** os números que a faixa mostra mesmo sem texto */
  numeros: {
    criticos: number;
    em_risco: string;
    produtos_parados: number;
    pedidos_com_a_industria: number;
    produto_prioritario: FatosDoBriefing["produto_prioritario"];
  };
  /** `true` = veio do cache (a tela não precisa dizer nada; os testes provam o gasto único) */
  do_cache: boolean;
}

const semTexto = (
  f: FatosDoBriefing,
  motivo: MotivoSemTexto,
  ia: boolean,
): BriefingDaIris => ({
  ia,
  texto: null,
  motivo,
  mensagem: MENSAGEM_SEM_TEXTO[motivo],
  numeros: {
    criticos: f.criticos,
    em_risco: f.em_risco,
    produtos_parados: f.produtos_parados,
    pedidos_com_a_industria: f.pedidos_com_a_industria,
    produto_prioritario: f.produto_prioritario,
  },
  do_cache: false,
});

/** Núcleo puro do briefing (fatos → texto), com o provedor injetado: é o que os testes provam. */
export async function redigirBriefing(
  chaveDoCache: string,
  fatos: FatosDoBriefing,
  gate: boolean,
  dep: DependenciasDaIris,
): Promise<BriefingDaIris> {
  if (!gate) return semTexto(fatos, "sem_ia", false);
  if (fatos.pedidos_com_a_industria === 0 || fatos.produtos_parados === 0) {
    // sem parado não há o que narrar: a faixa mostra os números (e a aba diz «em dia»), sem gastar o modelo
    return {
      ...semTexto(fatos, "indisponivel", true),
      motivo: null,
      mensagem:
        fatos.pedidos_com_a_industria === 0
          ? "Este cliente ainda não comprou desta indústria: não há briefing de recompra."
          : "Nenhum produto parado: o cliente está em dia com esta indústria.",
    };
  }
  const chave = `${chaveDoCache}|briefing|${assinatura(fatos)}`;
  let veioDoCache = true;
  const r = await comCache<BriefingDaIris>(chave, dep.agora, async () => {
    veioDoCache = false;
    const resp = await dep.chamar({
      system: SYSTEM_BRIEFING,
      usuario: usuarioDoBriefing(fatos),
      maxTokens: 300,
    });
    if (!resp.ok) {
      return {
        valor: semTexto(fatos, motivoDaFalha(resp.motivo), true),
        guardar: false,
      };
    }
    const texto = resp.texto.trim().replace(/^["“]|["”]$/g, "");
    const v = conferirTexto(texto, numerosPermitidos(fatos));
    if (!v.ok) {
      console.error(
        `❌ [IRIS-PEDIDO] briefing recusado (${v.motivo}${v.detalhe ? `: ${v.detalhe}` : ""})`,
      );
      return { valor: semTexto(fatos, "texto_recusado", true), guardar: false };
    }
    return {
      valor: {
        ...semTexto(fatos, "texto_recusado", true),
        texto,
        motivo: null,
        mensagem: null,
      },
      guardar: true,
    };
  });
  return { ...r, do_cache: veioDoCache };
}

const chaveDoUsuario = (
  req: Request,
  cliente: number,
  industria: number,
  tabela: string,
): string =>
  `${req.user?.schema ?? "?"}|${req.user?.userId ?? 0}|${cliente}|${industria}|${tabela}`;

/** `GET /orders/iris-painel/briefing?cliente=&industria=[&tabela=]`: a faixa do topo, ao abrir o painel. */
export async function briefingDeVisita(
  req: Request,
  clienteEntrada: unknown,
  industriaEntrada: unknown,
  tabelaEntrada: unknown,
  doPedido: DescontosDoCatalogo = {},
  dep: DependenciasDaIris = PADRAO,
): Promise<BriefingDaIris> {
  const cliente = inteiroDoCorpo(clienteEntrada, "cliente");
  const industria = inteiroDoCorpo(industriaEntrada, "industria");
  const ctx = await coletarContexto(
    req,
    cliente,
    industria,
    tabelaEntrada,
    doPedido,
  );
  const fatos = fatosDoBriefing(ctx.cliente, ctx.recomprar);
  return redigirBriefing(
    chaveDoUsuario(req, cliente, industria, ctx.tabela),
    fatos,
    podeUsarIrisChat(req.user),
    dep,
  );
}

/* ============================== a IRIS Analisa ============================== */

export interface AnaliseDoPainel {
  ia: boolean;
  analise: AnaliseDaIris | null;
  motivo: MotivoSemTexto | null;
  mensagem: string | null;
  /** os números medidos, SEMPRE (a tela os mostra com ou sem texto) */
  numeros: FatosDaAnalise;
  /** os parados mais urgentes (código + nome + dias) para «Produtos identificados» */
  produtos_identificados: PainelRecomprar["itens"];
  do_cache: boolean;
}

export async function redigirAnalise(
  chaveDoCache: string,
  ctx: ContextoMedido,
  gate: boolean,
  dep: DependenciasDaIris,
): Promise<AnaliseDoPainel> {
  const base = {
    numeros: ctx.fatos,
    produtos_identificados: ctx.recomprar.itens.slice(0, 5),
    do_cache: false,
  };
  const sem = (motivo: MotivoSemTexto, ia: boolean): AnaliseDoPainel => ({
    ia,
    analise: null,
    motivo,
    mensagem: MENSAGEM_SEM_TEXTO[motivo],
    ...base,
  });
  if (!gate) return sem("sem_ia", false);
  const chave = `${chaveDoCache}|analisa|${assinatura(ctx.fatos)}`;
  let veioDoCache = true;
  const r = await comCache<AnaliseDoPainel>(chave, dep.agora, async () => {
    veioDoCache = false;
    const resp = await dep.chamar({
      system: SYSTEM_ANALISA,
      usuario: usuarioDaAnalise(ctx.fatos),
      maxTokens: 1200,
    });
    if (!resp.ok)
      return { valor: sem(motivoDaFalha(resp.motivo), true), guardar: false };
    const analise = lerAnalise(resp.texto);
    if (!analise) {
      console.error("❌ [IRIS-PEDIDO] analisa: resposta fora do formato");
      return { valor: sem("indisponivel", true), guardar: false };
    }
    const permitidos = numerosPermitidos(ctx.fatos);
    for (const t of textosDaAnalise(analise)) {
      const v = conferirTexto(t, permitidos);
      if (!v.ok && v.motivo !== "vazio") {
        console.error(
          `❌ [IRIS-PEDIDO] analisa recusada (${v.motivo}${v.detalhe ? `: ${v.detalhe}` : ""})`,
        );
        return { valor: sem("texto_recusado", true), guardar: false };
      }
    }
    return {
      valor: { ia: true, analise, motivo: null, mensagem: null, ...base },
      guardar: true,
    };
  });
  return { ...r, do_cache: veioDoCache };
}

/** `GET /orders/iris-painel/analisa?cliente=&industria=[&tabela=]`: o botão «Analisar com IRIS». */
export async function analisarComIris(
  req: Request,
  clienteEntrada: unknown,
  industriaEntrada: unknown,
  tabelaEntrada: unknown,
  doPedido: DescontosDoCatalogo = {},
  dep: DependenciasDaIris = PADRAO,
): Promise<AnaliseDoPainel> {
  const cliente = inteiroDoCorpo(clienteEntrada, "cliente");
  const industria = inteiroDoCorpo(industriaEntrada, "industria");
  const ctx = await coletarContexto(
    req,
    cliente,
    industria,
    tabelaEntrada,
    doPedido,
  );
  return redigirAnalise(
    chaveDoUsuario(req, cliente, industria, ctx.tabela),
    ctx,
    podeUsarIrisChat(req.user),
    dep,
  );
}

/* ============================== «Criar pedido com N produtos» ============================== */

const entradaInvalida = (campo: string, mensagem: string): ErroPedido =>
  new ErroPedido(
    "ENTRADA_INVALIDA",
    `O campo ${campo} está inválido: ${mensagem}`,
    400,
    { campos: [{ campo, mensagem }] },
  );

/** Quantidade do painel (texto pt-BR ou decimal) → texto decimal positivo com até 3 casas; senão 400 com o código do item. */
export function quantidadeDoPainel(entrada: unknown, produto: string): string {
  const t =
    typeof entrada === "number"
      ? String(entrada)
      : typeof entrada === "string"
        ? entrada.trim()
        : "";
  const c = t.replace(/\./g, "").replace(",", ".");
  const m = /^(\d+)(?:\.(\d{1,3}))?$/.exec(t.includes(",") ? c : t);
  const dec = m ? canonico(m[0]) : null;
  if (!dec || dec === "0") {
    throw entradaInvalida(
      "itens",
      `a quantidade do produto ${produto} precisa ser maior que zero (até 3 casas decimais).`,
    );
  }
  return dec;
}

export interface CorpoDoRascunhoDoPainel {
  cliente?: unknown;
  industria?: unknown;
  tabela?: unknown;
  itens?: unknown;
  id?: unknown;
}

/**
 * `POST /orders/iris-painel/rascunho`: leva cliente, indústria, tabela e os itens (código + quantidade) do painel a um
 * RASCUNHO do próprio REP (D-22: sem número, fora de `pedidos`/`itens_ped`). O servidor confere tudo — cliente na carteira,
 * indústria permitida, tabela da indústria, cada código no catálogo da tabela (404/422/400, nunca grava às cegas) — e monta
 * o cabeçalho com os padrões do cliente × indústria (`defaultsDoCliente`). O `id` (uuid escolhido pela tela) torna o clique
 * idempotente: repetir devolve o mesmo rascunho.
 */
export async function criarRascunhoDoPainel(
  req: Request,
  corpo: CorpoDoRascunhoDoPainel,
): Promise<Rascunho> {
  usuarioDaRequisicao(req); // sem usuário = 401 ANTES de olhar o corpo (a ordem de sempre)
  const cliente = inteiroDoCorpo(corpo.cliente, "cliente");
  const industria = inteiroDoCorpo(corpo.industria, "industria");
  const tabela = typeof corpo.tabela === "string" ? corpo.tabela.trim() : "";
  if (tabela === "")
    throw entradaInvalida("tabela", "informe a tabela de preços.");
  if (!Array.isArray(corpo.itens) || corpo.itens.length === 0) {
    throw entradaInvalida("itens", "informe ao menos um produto.");
  }
  if (corpo.itens.length > LIMITE_ITENS_DO_RASCUNHO) {
    throw entradaInvalida(
      "itens",
      `no máximo ${LIMITE_ITENS_DO_RASCUNHO} produtos por vez.`,
    );
  }
  if (corpo.id !== undefined && !idDeRascunhoValido(corpo.id)) {
    throw entradaInvalida("id", "o identificador do rascunho está inválido.");
  }
  const pedidos: { produto: string; quantidade: string }[] = [];
  const vistos = new Set<string>();
  for (const bruto of corpo.itens as {
    produto?: unknown;
    quantidade?: unknown;
  }[]) {
    const produto =
      typeof bruto?.produto === "string" ? bruto.produto.trim() : "";
    if (produto === "" || produto.length > 25) {
      throw entradaInvalida(
        "itens",
        "todo item precisa de um código de produto (até 25 caracteres).",
      );
    }
    const k = produto.toUpperCase();
    if (vistos.has(k))
      throw entradaInvalida(
        "itens",
        `o produto ${produto} aparece duas vezes.`,
      );
    vistos.add(k);
    pedidos.push({
      produto,
      quantidade: quantidadeDoPainel(bruto.quantidade, produto),
    });
  }
  // a conferência no servidor (carteira, indústria, tabela, catálogo), o cabeçalho e a gravação são o molde «itens →
  // rascunho» (R4 B1), o mesmo do funil «Importar para o pedido»
  return criarRascunhoDeItens(req, {
    cliente,
    industria,
    tabela,
    itens: pedidos,
    ...(typeof corpo.id === "string" ? { id: corpo.id } : {}),
    origem: ORIGEM_DO_RASCUNHO_DO_PAINEL,
    prefixoChave: "iris",
  });
}
