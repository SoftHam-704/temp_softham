/* ============================================================================
   ANTECIPAÇÃO — a IRIS traz o que o REP não pediu, mas precisa ver.

   ── O QUE ESTA PEÇA É ──────────────────────────────────────────────────────
   Rota A do gate `CC-D-06` (aprovada pelo Hamilton em 11/09/2026).

   A pergunta do REP é uma; a decisão que ele vai tomar precisa de mais. Ele
   pergunta "quanto vendi este mês" e precisa ver, na mesma tela, contra o que
   esse número está comparado, quem são os dez que sustentam ele, e onde o
   faturamento se concentra. Nada disso é pedido — tudo isso é óbvio.

   ── O QUE ELA NÃO É ────────────────────────────────────────────────────────
   **Não é o modelo escolhendo ferramenta.** Nenhuma chamada de LLM acontece
   aqui. A regra é fixa: `(tool que respondeu, período)` ⇒ três companheiras
   conhecidas. A casa já mediu que lei em prompt não segura forma nem escolha
   (cabeçalho de `ambienteGenerico.ts`: *"A lei do prompt já proibia lista
   numerada. Ela fez."*). Determinismo aqui não é preferência estética: é a
   única coisa que não volta a falhar.

   **Não é invenção.** Cada bloco vem de uma tool real, com o mesmo escopo de
   tenant e vendedor da pergunta original. Se a companheira falhar, ela **não
   aparece** — nunca é preenchida com zero, média ou estimativa.

   **Não é recálculo.** Os valores exibidos são os que as tools devolveram. A
   única aritmética aqui é a variação percentual entre dois valores reais, e
   ela vem rotulada como variação — não como dado do banco.
   ============================================================================ */

import { consultarVendasPeriodo } from "./tools/consultar-vendas-periodo";
import { rankingClientes } from "./tools/ranking-clientes";
import type { ToolContext } from "./tools/ctx";
import type { ObjetoVivo } from "./ambienteGap";
import { brl } from "../../shared/formatoBR";

/* ── Orçamento ─────────────────────────────────────────────────────────── */

/** Teto de cada companheira. Estourado, ela simplesmente não vem. */
const TIMEOUT_MS = 8_000;

/** Acima disso a pergunta não é "um período de vendas" — é série longa, e
 *  comparar com "o período anterior" de um ano inteiro costuma enganar mais
 *  do que ajudar. */
const MAX_DIAS = 366;

const TOP_N = 10;

/* ── Formato ───────────────────────────────────────────────────────────── */

export interface Companheira {
  /** Nome da tool — é a proveniência do bloco na tela. */
  tool: string;
  /** O que este bloco acrescenta, em linguagem do REP. */
  rotulo: string;
  dados: unknown;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Converte `YYYY-MM-DD` em Date LOCAL — `new Date("2026-08-01")` é UTC e
 *  desloca o dia em fuso negativo, o que já custou um recorte errado aqui. */
function dia(data: string): Date | null {
  if (!DATE_RE.test(data)) return null;
  const [a, m, d] = data.split("-").map(Number);
  if (!a || !m || !d) return null;
  const dt = new Date(a, m - 1, d);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function formatar(dt: Date): string {
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${dt.getFullYear()}-${m}-${d}`;
}

/** A janela do MESMO TAMANHO imediatamente anterior.
 *
 *  Espelhar o tamanho é o que faz a comparação ser honesta: comparar um mês
 *  cheio com "os 30 dias anteriores" atravessando duas viradas de mês não diz
 *  nada. */
export function periodoAnterior(
  de: string,
  ate: string,
): { de: string; ate: string } | null {
  const ini = dia(de);
  const fim = dia(ate);
  if (!ini || !fim) return null;
  const dias = Math.round((fim.getTime() - ini.getTime()) / 86_400_000) + 1;
  if (dias <= 0 || dias > MAX_DIAS) return null;

  const fimAnterior = new Date(
    ini.getFullYear(),
    ini.getMonth(),
    ini.getDate() - 1,
  );
  const iniAnterior = new Date(
    fimAnterior.getFullYear(),
    fimAnterior.getMonth(),
    fimAnterior.getDate() - (dias - 1),
  );
  return { de: formatar(iniAnterior), ate: formatar(fimAnterior) };
}

/** Quais tools autorizam antecipação — e com qual período.
 *
 *  Só entram tools cujo resultado é "vendas de um período". Antecipar em cima
 *  de escrita, catálogo ou cadastro produziria blocos sem relação com a
 *  pergunta — e bloco fora de contexto é ruído com cara de dado. */
const ELEGIVEIS = new Set([
  "consultar_vendas_periodo",
  "minhas_vendas",
  "panorama_vendas",
  "ranking_clientes",
  "curva_abc",
]);

/** Roda as companheiras. Falha de uma não derruba as outras nem a resposta. */
export async function buscarCompanheiras(
  primaria: { tool: string; args?: unknown },
  ctx: ToolContext,
): Promise<Companheira[]> {
  if (!ELEGIVEIS.has(primaria.tool)) return [];

  const args = (primaria.args ?? {}) as Record<string, unknown>;
  const de = String(args.data_inicio ?? "");
  const ate = String(args.data_fim ?? "");
  if (!DATE_RE.test(de) || !DATE_RE.test(ate)) return [];

  const anterior = periodoAnterior(de, ate);

  /* Paralelas e isoladas: `allSettled` porque o atraso de uma não pode custar
     as outras, e o teto individual porque três consultas somadas não podem
     empurrar o REP para fora da ponte. */
  const comTeto = <T>(p: Promise<T>): Promise<T> =>
    Promise.race([
      p,
      new Promise<never>((_, rej) =>
        setTimeout(() => rej(new Error("timeout da companheira")), TIMEOUT_MS),
      ),
    ]);

  const [totais, clientes, industrias] = await Promise.allSettled([
    anterior
      ? comTeto(
          consultarVendasPeriodo(
            {
              data_inicio: anterior.de,
              data_fim: anterior.ate,
              agrupar_por: "nenhum",
            },
            ctx,
          ),
        )
      : Promise.resolve(null),
    comTeto(
      rankingClientes(
        { data_inicio: de, data_fim: ate, limite: TOP_N, por: "valor" },
        ctx,
      ),
    ),
    comTeto(
      consultarVendasPeriodo(
        { data_inicio: de, data_fim: ate, agrupar_por: "industria" },
        ctx,
      ),
    ),
  ]);

  /* ── O SILÊNCIO DA ANTECIPAÇÃO (15/09/2026) ──────────────────────────────
     Hamilton viu a tela com quatro blocos; a medição seguinte trouxe dois; a
     outra, nenhum. Fui investigar e não havia UMA LINHA em lugar nenhum
     dizendo por que um bloco sumiu — nem aqui, nem nos construtores.

     O caminho do descarte calado, provado em memória:

       a tool falha  →  devolve `{ erro, mensagem }`  →  isso é TRUTHY
                     →  passa no `&& value` abaixo
                     →  vira companheira "válida"
                     →  morre lá na frente em `if (!Array.isArray(grupos))`
                     →  o bloco some da tela, e ninguém registrou nada

     Log só nos pontos onde algo que EXISTIA é descartado. Os `return null`
     de validação de data (`dia`, `periodoAnterior`) ficam mudos de propósito:
     entrada inválida é comportamento previsto, e instrumentar tudo vira
     ruído — ruído ensina o time a ignorar o log. */
  const porQueCaiu = (r: PromiseSettledResult<unknown>): string | null => {
    if (r.status === "rejected")
      return String((r.reason as Error)?.message ?? r.reason).slice(0, 120);
    const v = r.value as { erro?: string; mensagem?: string } | null;
    if (!v) return "a tool devolveu vazio";
    /* O caso que motivou tudo isto: erro da tool é objeto truthy. */
    if (v.erro) return `${v.erro}: ${String(v.mensagem ?? "").slice(0, 90)}`;
    return null;
  };

  const anota = (nome: string, r: PromiseSettledResult<unknown>) => {
    const motivo = porQueCaiu(r);
    if (motivo)
      console.warn(`⚠️ [iris/antecipacao] ${nome} não veio — ${motivo}`);
  };
  anota("período anterior", totais);
  anota("ranking_clientes", clientes);
  anota("por indústria", industrias);

  const companionheiras: Companheira[] = [];
  if (anterior && totais.status === "fulfilled" && totais.value) {
    companionheiras.push({
      tool: "consultar_vendas_periodo",
      rotulo: `Período anterior (${anterior.de} a ${anterior.ate})`,
      dados: { ...(totais.value as object), _periodo: anterior },
    });
  }
  if (clientes.status === "fulfilled" && clientes.value) {
    companionheiras.push({
      tool: "ranking_clientes",
      rotulo: `Top ${TOP_N} clientes do período`,
      dados: clientes.value,
    });
  }
  if (industrias.status === "fulfilled" && industrias.value) {
    companionheiras.push({
      tool: "consultar_vendas_periodo",
      rotulo: "Faturamento por indústria",
      dados: industrias.value,
    });
  }
  return companionheiras;
}

/* ── Os blocos ─────────────────────────────────────────────────────────── */

/* ⚠️ O `num` LOGO ABAIXO não é irmão do `num` de `ambienteGap`/`ambienteVendas`
   (que formatam texto): este devolve NÚMERO, é conversor. Nome igual, papel
   diferente — como o `brl` de `consumo.controller.ts`, que arredonda em vez de
   formatar. Nenhum dos dois entra no dono único. */
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

interface TotalDePeriodo {
  valor?: number;
  pecas?: number;
  pedidos?: number;
}

function totalDe(dados: unknown): TotalDePeriodo {
  const t = (dados as { total?: TotalDePeriodo } | null)?.total;
  return t && typeof t === "object" ? t : {};
}

/** Comparação do período pedido com o anterior — os dois números vêm de tool.
 *
 *  A variação percentual é a ÚNICA conta feita aqui, e ela é derivada de dois
 *  valores reais. Está rotulada como variação para ninguém ler como coluna do
 *  banco. Quando o anterior é zero, não há variação: dividir por zero e
 *  imprimir "∞%" ou "+100%" seria inventar comportamento. */
function blocoComparacao(
  atual: unknown,
  anterior: Companheira | undefined,
): ObjetoVivo | null {
  if (!anterior) return null;
  const periodo = (anterior.dados as { _periodo?: { de: string; ate: string } })
    ._periodo;
  if (!periodo) return null;

  const a = totalDe(atual);
  const b = totalDe(anterior.dados);

  /* 🔴 AUSÊNCIA NÃO É ZERO (medido em 14/09/2026, causa isolada por Hamilton).
     O código era `num(a.valor)`, e `num(undefined)` devolve 0. Mas
     `minhas_vendas` só emite `total` em 2 dos 4 eixos: agrupada por cliente ou
     produto, ela devolve `total: null`. O gráfico então desenhava
     [8.591.429,47 · 0] e o subtítulo dizia "-100%" — a tela afirmando onze
     milhões na manchete e zero no gráfico, no MESMO turno.

     A assinatura é aritmética e denuncia o caso: `(atual − anterior)/anterior`
     só dá EXATAMENTE −100% quando `atual === 0` e `anterior > 0`.

     E ninguém desconfia de um zero. Um erro aparece; um zero parece dado — é
     a família mais cara do silêncio, porque não parece sinal.

     A distinção que importa: zero MEDIDO (o REP realmente não vendeu) é fato e
     deve ser desenhado; zero por AUSÊNCIA de medição é invenção da
     apresentação. Sem número do lado atual, o bloco não vem — a regra da casa
     desta peça, escrita no cabeçalho: "se a companheira falhar, ela não
     aparece — nunca é preenchida com zero, média ou estimativa". */
  const medido = (v: unknown): number | null => {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    /* `pg` devolve `numeric` como string — número medido, mesmo assim. */
    if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };

  const valorAtual = medido(a.valor);
  const valorAnterior = medido(b.valor);
  if (valorAtual === null || valorAnterior === null) {
    /* Ausência não é zero (a correção de 14/09). Mas ausência TAMBÉM não é
       silêncio: o bloco não vem, e agora se sabe de qual lado faltou. */
    console.warn(
      "⚠️ [iris/antecipacao] comparação descartada — sem total medido: " +
        `atual=${valorAtual === null ? "ausente" : valorAtual} · ` +
        `anterior=${valorAnterior === null ? "ausente" : valorAnterior}`,
    );
    return null;
  }
  if (valorAtual === 0 && valorAnterior === 0) return null;

  const variacao =
    valorAnterior > 0
      ? Number(
          (((valorAtual - valorAnterior) / valorAnterior) * 100).toFixed(1),
        )
      : null;

  return {
    id: "antecipacao-comparacao",
    kind: "grafico",
    title: "Contra o período anterior",
    subtitle:
      variacao === null
        ? `${periodo.de} a ${periodo.ate} · sem base para variação`
        : `${periodo.de} a ${periodo.ate} · ${variacao > 0 ? "+" : ""}${String(
            variacao,
          ).replace(".", ",")}%`,
    icon: "trending",
    weight: 0.95,
    accent: "aureole",
    /* O recorte é declaração, não enfeite: o REP precisa saber CONTRA O QUE
       está comparando antes de acreditar na seta. */
    qualification: {
      scope: `período atual contra ${periodo.de}–${periodo.ate}`,
      caveat:
        variacao === null
          ? "o período anterior não teve faturamento; não há variação a calcular"
          : undefined,
    },
    payload: {
      kind: "grafico",
      chartKind: "bar",
      x: ["Anterior", "Atual"],
      series: [
        {
          label: "Faturamento",
          values: [valorAnterior, valorAtual],
          valueFormat: "currency_brl",
        },
      ],
    },
  };
}

/** Top N clientes — a lista vem pronta e já classificada pela tool. */
function blocoTopClientes(c: Companheira | undefined): ObjetoVivo | null {
  const dados = c?.dados as
    | {
        clientes?: Array<Record<string, unknown>>;
        total?: { valor?: number; clientes?: number };
        cobertura_pct?: number;
      }
    | undefined;
  if (!dados) return null;
  const linhas = dados.clientes;
  if (!Array.isArray(linhas) || linhas.length === 0) {
    /* A companheira CHEGOU (senão `!dados` já teria saído acima) e mesmo
       assim não há lista. É o retorno de erro da tool se passando por dado —
       o caso que motivou a instrumentação. */
    console.warn(
      "⚠️ [iris/antecipacao] top-clientes descartado — sem `clientes` em: " +
        JSON.stringify(dados).slice(0, 140),
    );
    return null;
  }

  const colunas = [
    /* A posição vem PRIMEIRA porque é a pergunta que o ranking responde:
       "quem é o maior" se lê de cima para baixo, e o número dá o endereço da
       linha quando o REP cita ela em voz alta.

       🔴 `format: "number"` aqui até 14/09/2026 — formato que o Protocolo 0.3
       não define. O conjunto é FECHADO: text | integer | currency_brl | date.
       A casca não tem regra para "number", então caía no caminho de texto: o
       número perdia a formatação e a coluna deixava de ordenar como número.
       Nada quebrava, nada avisava. */
    { key: "posicao", label: "#", format: "integer" as const },
    /* 🔴 `format` EXPLÍCITO nas duas de texto (14/09/2026, medido em
       produção). Sem ele a coluna saía `format: undefined`, e formato ausente
       é decisão implícita: a casca escolhe por conta dela. O conjunto é
       fechado — declarar "text" custa uma palavra e tira a adivinhação. */
    { key: "cliente", label: "Cliente", format: "text" as const },
    { key: "valor", label: "Faturamento", format: "currency_brl" as const },
    { key: "pedidos", label: "Pedidos", format: "integer" as const },
    { key: "status", label: "Status", format: "text" as const },
  ];

  return {
    id: "antecipacao-top-clientes",
    kind: "relacao",
    title: c!.rotulo,
    subtitle:
      dados.cobertura_pct != null
        ? `representam ${String(dados.cobertura_pct).replace(".", ",")}% do período`
        : undefined,
    icon: "users",
    weight: 0.9,
    accent: "lumina",
    payload: {
      kind: "relacao",
      columns: colunas,
      /* 🔴 PROJEÇÃO EXPLÍCITA — era `{...l, posicao}` até 14/09/2026.
         MEDIDO EM PRODUÇÃO no mesmo dia: a tabela declarava 5 colunas e cada
         linha viajava com 14 campos. Nove iam para a tela sem coluna que os
         mostrasse — entre eles o **CNPJ do cliente**, `cliente_id`, `uf`,
         `ultima_compra` e `dias_sem_compra`.

         A casca não desenha o que não tem coluna, e é por isso que ninguém
         viu: o dado não aparecia, mas SAÍA do backend, trafegava pelo fio e
         ficava no payload dentro do navegador. Silêncio outra vez — nada
         quebrou, nada avisou, e dado de cliente estava atravessando a
         fronteira sem ninguém ter decidido isso.

         `{...l}` é cômodo e é a forma errada: ele leva o que a tool quis
         devolver, não o que a tela precisa. Projetar coluna por coluna faz o
         payload dizer exatamente o que foi declarado — e um campo novo na
         tool deixa de virar vazamento por acidente. */
      rows: linhas.slice(0, TOP_N).map((l, i) => ({
        /* A posição é do RANKING da tool, não da ordem do array — e começa em
           1 porque ninguém fala "o zero maior cliente". */
        posicao: i + 1,
        cliente: l.cliente,
        valor: l.valor,
        pedidos: l.pedidos,
        status: l.status,
      })),
      displayedRows: Math.min(linhas.length, TOP_N),
      totalRows: num(dados.total?.clientes) || linhas.length,
      truncated: (num(dados.total?.clientes) || linhas.length) > TOP_N,
      /* 🔴 `source: "ranking_clientes"` morava aqui até 14/09/2026.
         O Protocolo IRIS 0.3 não tem essa chave: a proveniência do bloco vem
         de `_fonte.origem`, no Environment, não do payload da relação. A casca
         em modo observação ENGOLE chave desconhecida sem reclamar — por isso
         sobreviveu tanto tempo. É a família do silêncio: não errou, foi
         ignorada. Proveniência quem declara é `fontesDaAntecipacao()`. */
    },
  };
}

/** Faturamento por indústria — já vem ordenado e com percentual da tool. */
function blocoIndustrias(c: Companheira | undefined): ObjetoVivo | null {
  const dados = c?.dados as
    | { grupos?: Array<{ rotulo?: string; valor?: number; pct?: number }> }
    | undefined;
  if (!dados) return null;
  const grupos = dados.grupos;
  if (!Array.isArray(grupos) || grupos.length === 0) {
    /* O bloco que Hamilton viu sumir em 5 de 6 turnos. Sem esta linha, a
       investigação começava no escuro. */
    console.warn(
      "⚠️ [iris/antecipacao] indústrias descartado — sem `grupos` em: " +
        JSON.stringify(dados).slice(0, 140),
    );
    return null;
  }

  const top = grupos.slice(0, 8);
  return {
    id: "antecipacao-industrias",
    kind: "grafico",
    title: "Onde o faturamento se concentra",
    subtitle: "por indústria, no mesmo período",
    icon: "layers",
    weight: 0.85,
    accent: "violeta",
    payload: {
      kind: "grafico",
      chartKind: "bar-horizontal",
      x: top.map((g) => String(g.rotulo ?? "(sem nome)")),
      series: [
        {
          label: "Faturamento",
          values: top.map((g) => num(g.valor)),
          valueFormat: "currency_brl",
        },
      ],
    },
  };
}

/** A ficha completa da antecipação.
 *
 *  Ordem: comparação (o que o número significa), depois quem sustenta, depois
 *  onde se concentra. É a ordem em que o REP decide. */
export function objetosDaAntecipacao(
  atual: unknown,
  companheiras: Companheira[],
): ObjetoVivo[] {
  return [
    blocoComparacao(
      atual,
      companheiras.find((c) => c.rotulo.startsWith("Período anterior")),
    ),
    blocoTopClientes(companheiras.find((c) => c.tool === "ranking_clientes")),
    blocoIndustrias(
      companheiras.find(
        (c) =>
          c.tool === "consultar_vendas_periodo" &&
          c.rotulo.includes("indústria"),
      ),
    ),
  ].filter((x): x is ObjetoVivo => x !== null);
}

/** Rodapé honesto: quais tools sustentam a antecipação. */
export function fontesDaAntecipacao(companheiras: Companheira[]): string {
  const nomes = toolsDaAntecipacao(companheiras);
  return nomes.length ? `antecipação: ${nomes.join(" + ")}` : "";
}

/**
 * As MESMAS tools, em LISTA — o identificador, não o rótulo.
 *
 * ── Por que existe (15/09/2026) ──────────────────────────────────────────
 * A coluna de proveniência da casca (alpha.37) promoveu a `origem` de rodapé
 * discreto a painel com título. E aí o que era aceitável ficou barulhento: o
 * REP passou a ler **"minhas_vendas + antecipação: consultar_vendas_periodo +
 * ranking_clientes"** dentro de "Camadas de Proveniência".
 *
 * `minhas_vendas` não é vocabulário do REP. A casa tem lei sobre isso —
 * *"nunca trocar o vocabulário do REP por iniciativa própria"* —, e nome de
 * tool é vocabulário nosso, não dele.
 *
 * O gerente da casca já tinha posto a peça no lugar: `_fonte.ferramentas` é
 * a lista estruturada, e a `origem` fica com a frase humana. Esta função é o
 * lado de cá dessa separação.
 *
 * ⚠️ As duas saem do MESMO `Set`, de propósito: rótulo e identificador que se
 * calculam por caminhos diferentes divergem no dia em que alguém mexe num só.
 * É a doença que o gerente da casca catalogou como P-01 — duas fontes para o
 * mesmo fato — e que aqui custou 17 formatadores de moeda.
 */
export function toolsDaAntecipacao(companheiras: Companheira[]): string[] {
  return [...new Set(companheiras.map((c) => c.tool))];
}

/* `brl` fica disponível para quem estender este módulo; hoje os valores vão
   formatados pelo contrato (`valueFormat`), que é o lugar certo — a casca
   formata, o backend não decide casa decimal. */
export { brl };
