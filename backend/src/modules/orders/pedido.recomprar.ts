/**
 * RECOMPRAR (raspa R2, item 13): os produtos que ESTE cliente comprava desta indústria e PARARAM de comprar — a lista de
 * trabalho da aba «Recomprar» do painel IRIS do pedido. Só leitura (transação `READ ONLY`), mesmo escopo K1/K2 do cálculo
 * (cliente na carteira, indústria permitida, 404 idêntico) e a MESMA autoria da lista/histórico (`pedidoAutoriaClause`).
 * Lei VENDAS; produto sempre com código; a tela só exibe: preço, quantidade, total em risco e contagens saem prontos.
 *
 * ── A regra do V1 (`RepOne/backend/src/modules/orders/orders.controller.ts:1333-1433`, `smartSuggestionsHandler`) ──────
 *   por produto que o cliente comprou desta indústria (P/F): frequência (pedidos distintos), última compra, dias sem compra,
 *   última quantidade, MÉDIA da quantidade (`ROUND(AVG(ite_quant), 2)` sobre todas as linhas), histórico de 6 meses; só
 *   produto que está no cadastro; `WHERE dias_sem_compra >= 30`; urgência >= 120 CRÍTICA, >= 60 ALTA, senão ATENÇÃO; ordem
 *   urgência, última compra mais antiga primeiro; LIMIT 150. A tela (`IrisPanel.tsx:488-496`, `565-567`, `717-721`)
 *   pré-seleciona os críticos com a média arredondada e soma «EM RISCO» = Σ preço × média dos críticos.
 *
 *   DECISÃO (Hamilton, 30/11/2026, ordem «finalizar sem parar»): a aba Recomprar segue ESTA regra do painel do V1, e não
 *   «Recomprar = último pedido» (a pergunta 3 do §4 de `modulo-pedidos.md` fica REABERTA em favor do V1). Aplicada e
 *   REVERSÍVEL: é só esta rota e a janela; a tool `preparar_rascunho_pedido` da IRIS continua recomprando o último pedido.
 *
 * ── O que o V2 CORRIGE (as correções da casa) ────────────────────────────────────────────────────────────────────────
 *   - o V1 contava a BASE INTEIRA, de qualquer autor; aqui vale a autoria de quem pede (como o histórico do cliente);
 *   - o V1 juntava `itens_ped` com `ped_pedido` apenas (TRIM) — aqui SEMPRE com `ite_industria` (a chave é pedido+indústria);
 *   - o V1 mostrava o `itab_precobruto` CRU (sem desconto, sem camada) e até produto sem linha na tabela com preço 0; aqui
 *     só entra produto com linha ATIVA na tabela e o preço é o do MOTOR para este cliente (o mesmo do catálogo e do
 *     «Expandir mix»); produto parado que o motor não precifica fica FORA e a rota AVISA quantos;
 *   - a quantidade do V1 era `Math.round(média) || 1` no navegador; aqui o SERVIDOR arredonda e leva ao múltiplo da embalagem
 *     (D-17: a sugestão não nasce recusada), com texto pronto;
 *   - o V1 contava «ATENÇÃO» com o número das ALTAS (bug de `IrisPanel.tsx:565`); aqui cada contagem é a sua;
 *   - «em risco» sai do servidor (Σ preço do motor × quantidade sugerida dos críticos), em NUMERIC, nunca em float;
 *   - o teto de 150 AVISA (`truncado`), e as contagens/«em risco» valem para a lista INTEIRA, não só para as 150;
 *   - filtro de ativos (análise de «agir agora»): cliente ou indústria INATIVOS não geram sugestão (a mensagem diz por quê).
 */
import type { Request } from "express";
import { pedidoAutoriaClause } from "../../shared/carteira";
import { clienteAtivoSQL, industriaAtivaSQL } from "../../shared/clienteAtivo";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../shared/scope";
import {
  brlTexto,
  canonico,
  inteiroDoCorpo,
  proximoMultiplo,
} from "./pedido.regras";
import * as repo from "./pedido.repositorio";
import { emLeitura, usuarioDaRequisicao } from "./pedido.leitura";
import {
  resolverPrecos,
  type DescontosDoCatalogo,
} from "./pedido.consultaCliente";
import { dataBR, exigirClienteEIndustria } from "./pedido.service";
import { ErroPedido } from "./pedido.tipos";

/** Teto de itens da lista (o do V1). Acima disso a rota AVISA (`truncado`), nunca corta calada. */
export const LIMITE_RECOMPRAR = 150;
/** Limiares de urgência (V1 `orders.controller.ts:1389-1392`): ATENÇÃO desde 30 dias, ALTA desde 60, CRÍTICA desde 120. */
export const DIAS_ATENCAO = 30;
export const DIAS_ALTA = 60;
export const DIAS_CRITICA = 120;

export type Urgencia = "critica" | "alta" | "atencao";

const ROTULO: Record<Urgencia, string> = {
  critica: "CRÍTICO",
  alta: "ALTA",
  atencao: "ATENÇÃO",
};
const ORDEM: Record<Urgencia, number> = { critica: 0, alta: 1, atencao: 2 };

/** Urgência pelos dias sem comprar; `null` abaixo de 30 dias (ainda não é parado). Mesma comparação do V1 (`>=`). */
export function urgenciaDe(dias: number): Urgencia | null {
  if (!Number.isFinite(dias) || dias < DIAS_ATENCAO) return null;
  if (dias >= DIAS_CRITICA) return "critica";
  if (dias >= DIAS_ALTA) return "alta";
  return "atencao";
}

export const seloDaUrgencia = (u: Urgencia, dias: number): string =>
  `${ROTULO[u]} · ${dias}d`;

export interface ContagensRecomprar {
  criticos: number;
  altas: number;
  atencao: number;
  /** todos os produtos parados da lista (críticos + altas + atenção) */
  produtos: number;
}

/** Cada contagem é a SUA (o V1 mostrava as altas no lugar da atenção, `IrisPanel.tsx:565`). */
export function contarUrgencias(
  itens: { urgencia: Urgencia }[],
): ContagensRecomprar {
  const c = { criticos: 0, altas: 0, atencao: 0 };
  for (const i of itens) {
    if (i.urgencia === "critica") c.criticos++;
    else if (i.urgencia === "alta") c.altas++;
    else c.atencao++;
  }
  return { ...c, produtos: itens.length };
}

/** Texto decimal sem zeros à direita, em pt-BR («12», «1,5»), para o campo de quantidade e para o texto. */
export const quantidadeBR = (t: string): string =>
  (canonico(t) ?? "0").replace(".", ",");

/**
 * A quantidade que a tela já oferece: a MÉDIA arredondada para inteiro (mínimo 1; o V1 fazia `Math.round(média) || 1`),
 * levada ao PRÓXIMO múltiplo da embalagem quando há regra (D-17). Recebe a média JÁ arredondada pelo banco (texto).
 */
export function quantidadeDaMedia(
  mediaArredondada: string,
  embalagem: number | null,
): string {
  const base = canonico(mediaArredondada) ?? "1";
  const minimo = base === "0" ? "1" : base;
  return quantidadeBR(proximoMultiplo(minimo, embalagem) ?? minimo);
}

const MESES = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

/** Os 6 meses do minigráfico (o corrente e os 5 anteriores), do mais antigo ao mais novo: `["2026-06", …, "2026-11"]`. */
export function mesesDoHistorico(hoje: string): string[] {
  let a = Number(hoje.slice(0, 4));
  let m = Number(hoje.slice(5, 7));
  const out: string[] = [];
  for (let k = 0; k < 6; k++) {
    out.unshift(`${a}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      a -= 1;
    }
  }
  return out;
}

export interface MesDoHistorico {
  mes: string;
  /** «jun/26» */
  rotulo: string;
  quantidade: string;
  /** 0 a 100, relativo ao maior mês da série (o servidor mede; a tela só desenha a barra) */
  altura: number;
}

/** Completa os 6 meses (mês sem compra = 0) e mede a altura de cada barra pelo maior mês da série. */
export function historicoDe6Meses(
  meses: string[],
  compras: { mes: string; qtd: string }[],
): MesDoHistorico[] {
  const porMes = new Map(compras.map((c) => [c.mes, canonico(c.qtd) ?? "0"]));
  const valores = meses.map((m) => porMes.get(m) ?? "0");
  const maior = Math.max(0, ...valores.map((v) => Number(v)));
  return meses.map((mes, i) => ({
    mes,
    rotulo: `${MESES[Number(mes.slice(5, 7)) - 1]}/${mes.slice(2, 4)}`,
    quantidade: quantidadeBR(valores[i]!),
    altura: maior > 0 ? Math.round((Number(valores[i]) * 100) / maior) : 0,
  }));
}

export interface ItemRecomprar {
  codigo: string;
  nome: string | null;
  /** «12» (a embalagem do cadastro), `null` sem regra */
  embalagem: string | null;
  frequencia: number;
  ultima_compra: string;
  dias_sem_compra: number;
  urgencia: Urgencia;
  /** «CRÍTICO · 130d» */
  selo: string;
  /** quantidade da última compra e a média (texto pt-BR) */
  quantidade_ultima: string;
  media: string;
  /** «5x · méd 12 un» */
  frequencia_txt: string;
  /** a quantidade que a tela oferece (média arredondada ao múltiplo da embalagem), texto pt-BR pronto para o campo */
  quantidade: string;
  historico: MesDoHistorico[];
  preco: string;
  preco_txt: string;
  camada: string | null;
  motivo_do_preco: string;
  /** os críticos já vêm marcados (V1 `IrisPanel.tsx:488-496`) */
  preselecionado: boolean;
}

export interface PainelRecomprar {
  tabela: string;
  industria: string;
  /** pedidos de venda (P/F, com itens) deste cliente nesta indústria: «{n} pedidos (P/F) · produtos parados há 30+ dias» */
  total_pedidos: number;
  itens: ItemRecomprar[];
  contagens: ContagensRecomprar;
  /** Σ (preço do motor × quantidade sugerida) dos CRÍTICOS, texto decimal e pronto */
  em_risco: string;
  em_risco_txt: string;
  truncado: boolean;
  limite: number;
  /** parados que ficaram de fora por não terem linha ativa na tabela ou preço do motor */
  fora_da_tabela: number;
  /** o que a tela diz acima da lista, quando há algo a dizer (cliente inativo, parados fora da tabela…) */
  avisos: string[];
  /** o que a tela diz quando não há nada */
  vazio: string;
  limiares: { atencao: number; alta: number; critica: number };
}

const SEM_COMPRA =
  "Este cliente ainda não comprou desta indústria: não há o que recomprar.";
const EM_DIA = `Nenhum produto parado há ${DIAS_ATENCAO} dias ou mais: este cliente está em dia com esta indústria.`;

const vazioDoPainel = (
  tabela: string,
  industria: string,
  motivo: string,
  extra: Partial<PainelRecomprar> = {},
): PainelRecomprar => ({
  tabela,
  industria,
  total_pedidos: 0,
  itens: [],
  contagens: { criticos: 0, altas: 0, atencao: 0, produtos: 0 },
  em_risco: "0.00",
  em_risco_txt: brlTexto("0"),
  truncado: false,
  limite: LIMITE_RECOMPRAR,
  fora_da_tabela: 0,
  avisos: [],
  vazio: motivo,
  limiares: { atencao: DIAS_ATENCAO, alta: DIAS_ALTA, critica: DIAS_CRITICA },
  ...extra,
});

interface ParadoDoBanco {
  codigo: string;
  frequencia: number;
  ultima: string;
  dias: number;
  quantidadeUltima: string;
  media: string;
  mediaArredondada: string;
  historico: { mes: string; qtd: string }[];
}

/**
 * O que o cliente comprou desta indústria e está parado há 30+ dias (todos os produtos, ANTES de olhar a tabela). SQL
 * único, dentro da transação de leitura do chamador. `autoria` começa por ` AND ` e já está em `params`
 * ($1 cliente, $2 indústria, $3 hoje).
 */
export async function paradosDoCliente(
  cx: repo.Cx,
  params: unknown[],
  autoria: string,
): Promise<{ parados: ParadoDoBanco[]; totalPedidos: number }> {
  const r = (
    await cx.query(
      `WITH v AS (
         SELECT TRIM(i.ite_produto) AS codigo, p.ped_data, p.ped_pedido, i.ite_quant::numeric AS qtd
           FROM pedidos p
           JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
          WHERE p.ped_cliente = $1 AND p.ped_industria = $2 AND p.ped_situacao IN ('P','F')
            AND p.ped_data >= DATE '1990-01-01' AND p.ped_data <= $3::date${autoria}),
       agg AS (
         SELECT codigo, count(DISTINCT ped_pedido) AS freq, max(ped_data) AS ultima,
                ($3::date - max(ped_data)) AS dias, round(avg(qtd), 2) AS media, round(avg(qtd)) AS media_int
           FROM v WHERE codigo <> '' GROUP BY codigo),
       ult AS (
         SELECT DISTINCT ON (codigo) codigo, qtd FROM v ORDER BY codigo, ped_data DESC, ped_pedido DESC),
       hist AS (
         SELECT codigo, to_char(date_trunc('month', ped_data), 'YYYY-MM') AS mes, sum(qtd) AS q
           FROM v WHERE ped_data >= date_trunc('month', $3::date) - interval '5 months' GROUP BY 1, 2)
       SELECT a.codigo, a.freq::text AS freq, to_char(a.ultima, 'YYYY-MM-DD') AS ultima, a.dias::text AS dias,
              u.qtd::text AS qtd_ultima, a.media::text AS media, a.media_int::text AS media_int,
              COALESCE((SELECT json_agg(json_build_object('mes', h.mes, 'qtd', h.q::text) ORDER BY h.mes)
                          FROM hist h WHERE h.codigo = a.codigo), '[]'::json) AS historico,
              (SELECT count(DISTINCT ped_pedido) FROM v)::text AS total_pedidos
         FROM agg a JOIN ult u ON u.codigo = a.codigo
        WHERE a.dias >= ${DIAS_ATENCAO}
        ORDER BY a.ultima ASC, a.codigo`,
      params,
    )
  ).rows as Record<string, unknown>[];
  // `total_pedidos` repete em cada linha; quando não há parado, a contagem sai de uma consulta própria
  let totalPedidos = r[0] ? Number(r[0].total_pedidos) : -1;
  if (totalPedidos < 0) {
    totalPedidos = Number(
      (
        (
          await cx.query(
            `SELECT count(DISTINCT p.ped_pedido)::text AS n
               FROM pedidos p
               JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
              WHERE p.ped_cliente = $1 AND p.ped_industria = $2 AND p.ped_situacao IN ('P','F')
                AND p.ped_data >= DATE '1990-01-01' AND p.ped_data <= $3::date${autoria}`,
            params,
          )
        ).rows[0] as { n: string }
      ).n,
    );
  }
  return {
    totalPedidos,
    parados: r.map((l) => ({
      codigo: String(l.codigo),
      frequencia: Number(l.freq),
      ultima: String(l.ultima),
      dias: Number(l.dias),
      quantidadeUltima: String(l.qtd_ultima),
      media: String(l.media),
      mediaArredondada: String(l.media_int),
      historico: l.historico as { mes: string; qtd: string }[],
    })),
  };
}

/** Σ preço × quantidade em NUMERIC no banco (2 casas), nunca em float. */
async function somaEmRisco(
  cx: repo.Cx,
  linhas: { preco: string; quantidade: string }[],
): Promise<string> {
  if (linhas.length === 0) return "0.00";
  const r = (
    await cx.query(
      `SELECT COALESCE(round(sum(t.p::numeric * t.q::numeric), 2), 0)::text AS s
         FROM unnest($1::text[], $2::text[]) AS t(p, q)`,
      [
        linhas.map((l) => canonico(l.preco) ?? "0"),
        linhas.map((l) => canonico(l.quantidade.replace(",", ".")) ?? "0"),
      ],
    )
  ).rows[0] as { s: string };
  return r.s;
}

/**
 * `GET /orders/iris-painel/recomprar?cliente=&industria=[&tabela=][&d1..d9][&add][&especial]`. `tabela` ausente = a do
 * cliente nesta indústria (o painel abre da lista, que não conhece a tabela do pedido). Os descontos do pedido, quando a
 * tela os manda, valem como no catálogo.
 */
export async function recomprar(
  req: Request,
  clienteEntrada: unknown,
  industriaEntrada: unknown,
  tabelaEntrada: unknown,
  doPedido: DescontosDoCatalogo = {},
): Promise<PainelRecomprar> {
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
    return montarRecomprar(req, cx, escopo, user, {
      cliente,
      industria,
      tabelaPedida,
      doPedido,
      ind,
    });
  });
}

/** O miolo, na transação do chamador (a Analisa e o Briefing reusam sem repetir a conta). */
export async function montarRecomprar(
  req: Request,
  cx: repo.Cx,
  escopo: Awaited<ReturnType<typeof escopoDeCarteira>>,
  user: { userId: number; role: string | undefined },
  p: {
    cliente: number;
    industria: number;
    tabelaPedida: string;
    doPedido: DescontosDoCatalogo;
    ind: { nomeIndustria: string; usaMenorPreco: boolean };
  },
): Promise<PainelRecomprar> {
  const { cliente, industria, ind } = p;
  let tabela = p.tabelaPedida;
  if (tabela === "") {
    tabela =
      (await repo.defaultsDoCabecalho(cx, cliente, industria, user.userId))
        .ped_tabela ?? "";
  }
  if (tabela === "") {
    throw new ErroPedido(
      "TABELA_INEXISTENTE",
      `O cliente não tem tabela de preços cadastrada na indústria ${ind.nomeIndustria}: sem tabela não há preço para sugerir.`,
      422,
    );
  }
  if (!(await repo.tabelaExiste(cx, industria, tabela))) {
    throw new ErroPedido(
      "TABELA_INEXISTENTE",
      `A tabela ${tabela} não existe para a indústria ${ind.nomeIndustria}.`,
      422,
    );
  }
  // filtro de ativos: análise de «agir agora» só com cliente e indústria ATIVOS (histórico de dinheiro não filtra)
  const ativos = (
    await cx.query(
      `SELECT (SELECT ${clienteAtivoSQL("c")} FROM clientes c WHERE c.cli_codigo = $1) AS cliente_ativo,
              (SELECT ${industriaAtivaSQL("f")} FROM fornecedores f WHERE f.for_codigo = $2) AS industria_ativa`,
      [cliente, industria],
    )
  ).rows[0] as {
    cliente_ativo: boolean | null;
    industria_ativa: boolean | null;
  };
  if (ativos.cliente_ativo !== true) {
    return vazioDoPainel(
      tabela,
      ind.nomeIndustria,
      "Cliente inativo no cadastro: a IRIS não sugere recompra para quem não está ativo.",
    );
  }
  if (ativos.industria_ativa !== true) {
    return vazioDoPainel(
      tabela,
      ind.nomeIndustria,
      "Indústria inativa no cadastro: a IRIS não sugere recompra dela.",
    );
  }

  const hoje = await repo.hojeNoBrasil(cx);
  const params: unknown[] = [cliente, industria, hoje];
  const autoria = await pedidoAutoriaClause(req, params, "p", {
    escopo,
    leitor: cx as unknown as LeitorSql,
  });
  const { parados, totalPedidos } = await paradosDoCliente(cx, params, autoria);
  if (totalPedidos === 0) {
    return vazioDoPainel(tabela, ind.nomeIndustria, SEM_COMPRA);
  }
  if (parados.length === 0) {
    return vazioDoPainel(tabela, ind.nomeIndustria, EM_DIA, {
      total_pedidos: totalPedidos,
    });
  }

  // só o que está na tabela com linha ATIVA (o catálogo do editor) e que o motor precifica
  const catalogo = await repo.produtosDaTabelaComPreco(cx, industria, tabela);
  const porCodigo = new Map<string, (typeof catalogo)[number]>();
  for (const prod of catalogo) {
    const k = prod.codigo.trim().toUpperCase();
    if (!porCodigo.has(k)) porCodigo.set(k, prod); // o mesmo código duas vezes no cadastro: um só
  }
  const candidatos = parados
    .map((x) => porCodigo.get(x.codigo.toUpperCase()))
    .filter((x): x is (typeof catalogo)[number] => x !== undefined);
  const { itens: precos } =
    candidatos.length > 0
      ? await resolverPrecos(cx, {
          cliente,
          industria,
          tabela,
          usaMenorPreco: ind.usaMenorPreco,
          doPedido: p.doPedido,
          produtos: candidatos,
        })
      : { itens: [] };
  const precoDe = new Map(precos.map((x) => [x.codigo, x]));
  const meses = mesesDoHistorico(hoje);

  const lista: ItemRecomprar[] = [];
  let foraDaTabela = 0;
  for (const x of parados) {
    const prod = porCodigo.get(x.codigo.toUpperCase());
    const preco = prod ? precoDe.get(prod.codigo) : undefined;
    const urgencia = urgenciaDe(x.dias);
    if (
      !prod ||
      !preco ||
      preco.preco === null ||
      preco.preco_txt === null ||
      (canonico(preco.preco) ?? "0") === "0" ||
      urgencia === null
    ) {
      foraDaTabela++;
      continue;
    }
    const nome = prod.nome && prod.nome !== "None" ? prod.nome : null;
    lista.push({
      codigo: prod.codigo.trim(),
      nome,
      embalagem:
        prod.embalagem && prod.embalagem > 1 ? String(prod.embalagem) : null,
      frequencia: x.frequencia,
      ultima_compra: dataBR(x.ultima),
      dias_sem_compra: x.dias,
      urgencia,
      selo: seloDaUrgencia(urgencia, x.dias),
      quantidade_ultima: quantidadeBR(x.quantidadeUltima),
      media: quantidadeBR(x.media),
      frequencia_txt: `${x.frequencia}x · méd ${quantidadeBR(x.mediaArredondada)} un`,
      quantidade: quantidadeDaMedia(x.mediaArredondada, prod.embalagem),
      historico: historicoDe6Meses(meses, x.historico),
      preco: preco.preco,
      preco_txt: preco.preco_txt,
      camada: preco.camada,
      motivo_do_preco: preco.motivo,
      preselecionado: urgencia === "critica",
    });
  }
  // urgência, depois a última compra mais antiga, depois o código (ordem estável)
  lista.sort(
    (a, b) =>
      ORDEM[a.urgencia] - ORDEM[b.urgencia] ||
      b.dias_sem_compra - a.dias_sem_compra ||
      a.codigo.localeCompare(b.codigo),
  );
  const contagens = contarUrgencias(lista);
  const emRisco = await somaEmRisco(
    cx,
    lista.filter((i) => i.urgencia === "critica"),
  );
  const avisos: string[] = [];
  if (foraDaTabela > 0) {
    avisos.push(
      `${foraDaTabela} produto(s) parado(s) não aparecem: sem linha ativa ou sem preço na tabela ${tabela}.`,
    );
  }
  if (lista.length > LIMITE_RECOMPRAR) {
    avisos.push(
      `Há ${lista.length} produtos parados; a lista mostra os ${LIMITE_RECOMPRAR} mais urgentes.`,
    );
  }
  return {
    tabela,
    industria: ind.nomeIndustria,
    total_pedidos: totalPedidos,
    itens: lista.slice(0, LIMITE_RECOMPRAR),
    contagens,
    em_risco: emRisco,
    em_risco_txt: brlTexto(emRisco),
    truncado: lista.length > LIMITE_RECOMPRAR,
    limite: LIMITE_RECOMPRAR,
    fora_da_tabela: foraDaTabela,
    avisos,
    vazio:
      lista.length === 0
        ? `Os ${parados.length} produto(s) parado(s) deste cliente não estão ativos na tabela ${tabela} (ou não têm preço): nada a sugerir.`
        : EM_DIA,
    limiares: {
      atencao: DIAS_ATENCAO,
      alta: DIAS_ALTA,
      critica: DIAS_CRITICA,
    },
  };
}
