/**
 * TEXTOS das descobertas — funções PURAS que só formatam números que vieram do resultado. Cada lente tem 2–3 redações,
 * escolhidas de forma determinística pelo id (o mesmo achado soa igual sempre; achados diferentes não soam chumbados).
 *
 * Regras de linguagem (testadas em `textos.test.ts`): decomposição não é causa — diz-se "X explica 92% da queda",
 * nunca "caiu porque…"; nenhuma palavra de interpretação (porque, devido, compensou, indicando, culpa, graças,
 * provavelmente, deve ser) e nenhuma de comissão/desconto/margem; sem base de comparação não há frase de variação.
 */
import { brl, brlShort, int, pct, signedBrl } from "../engine/format";
import {
  COMPRAS_MINIMAS_DA_MARCA,
  DIAS_DO_MES_DO_RITMO,
  JANELA_RECENTE_DIAS,
  LIMIAR_DE_TOM,
  MARCAS_LARGADAS_MINIMAS,
  RAZAO_MINIMA_DO_RELOGIO,
  RECOMPRAS_MINIMAS,
  SILENCIO_EM_CICLOS,
  SILENCIO_MINIMO_DIAS,
} from "./pisos";

export const PALAVRAS_PROIBIDAS = [
  "porque",
  "devido",
  "compensou",
  "indicando",
  "culpa",
  "graças",
  "provavelmente",
  "deve ser",
  "comissão",
  "desconto",
  "margem",
] as const;

/**
 * Limite do título de descoberta (caracteres). DERIVADO da medição em 1366×768 (BI-titulos-curtos.md): o cartão da
 * Visão Geral dá ~419px ao título (18px, serifada, ~9px por caractere = ~46 por linha); em 2 linhas com folga de 20% para
 * a quebra de palavra cabem ~73, e 70 é o teto que a casa já usava. O título leva só a CONCLUSÃO; o detalhe (as outras
 * bases, datas, pisos, nomes) mora na leitura (ⓘ).
 */
export const LIMITE_DO_TITULO_DA_DESCOBERTA = 70;

/** Entre as redações que cabem no limite, a que o id escolhe; se nenhuma cabe, a mais curta (nunca a mais longa). */
function escolherTitulo(titulos: string[], id: string): string {
  const cabem = titulos.filter((t) => t.length <= LIMITE_DO_TITULO_DA_DESCOBERTA);
  const lista = cabem.length ? cabem : [titulos.reduce((a, b) => (b.length < a.length ? b : a))];
  return lista[variacaoDe(id, lista.length)]!;
}

/** "28/10, último dia com venda" → "28/10": o título leva o dia; o rótulo inteiro fica na leitura. */
const diaCurto = (s: string) => s.split(",")[0]!;

/** Hash estável (djb2) → índice da variação de redação. */
export function variacaoDe(id: string, total: number): number {
  let h = 5381;
  for (let i = 0; i < id.length; i++) h = ((h << 5) + h + id.charCodeAt(i)) >>> 0;
  return h % total;
}

const pctAbs = (fracao: number) => pct(Math.abs(fracao) * 100, false).replace(/^[−+]/, "");
const pctSinal = (fracao: number) => pct(fracao * 100);

/* ── L1: comparação justa ────────────────────────────────────────────────────────────────────────────────────────── */

export interface TotaisTxt {
  fat: number;
  ped: number;
  ticket: number | null;
  dias: number;
}
export interface BaseTxt extends TotaisTxt {
  /** Com artigo: "o mês anterior (Set/2026)", "o mesmo mês do ano anterior (Out/2025)". */
  rotulo: string;
  delta: number;
  /** Fração (−0,044 = −4,4%); null se a base faturou zero. */
  pct: number | null;
}
export interface DadosComparacao {
  /** "de IMA", "do cliente X" — ou null no recorte geral. */
  escopo: string | null;
  periodo: string;
  atual: TotaisTxt;
  /** "20/10" quando o mês corrente é parcial; o corte (dia D) vem em `corte`. */
  ateDia: string | null;
  corte: number | null;
  /** Só bases válidas (acima do piso de pedidos). */
  bases: BaseTxt[];
  /** Índice da base que dá a manchete. */
  principal: number;
}
export interface Texto {
  titulo: string;
  leitura: string[];
}

const dsc = (n: number) => `${int(n)} dia${n === 1 ? "" : "s"}`;

/** null quando não há base de comparação: sem base, nenhuma frase de variação. */
export function textoComparacaoJusta(d: DadosComparacao, id: string): Texto | null {
  const b = d.bases[d.principal];
  if (!b || b.pct == null) return null;
  const S = `O faturamento${d.escopo ? ` ${d.escopo}` : ""}`;
  const X = pctAbs(b.pct);
  const dias = `${int(d.atual.dias)} × ${dsc(b.dias)}`;
  const movimento = b.pct === 0 ? null : b.pct < 0;
  // Duas bases com sinais opostos além do limiar: a manchete diz as duas (nada de esconder a má notícia).
  const oposta = d.bases.find(
    (x, i) =>
      i !== d.principal &&
      x.pct != null &&
      Math.sign(x.pct) !== Math.sign(b.pct!) &&
      Math.abs(x.pct) > LIMIAR_DE_TOM,
  );
  // O título leva só a conclusão (sem datas nem dias): o rótulo curto tira o parêntese e o artigo; datas e dias ficam na leitura.
  const curto = (r: string) =>
    r
      .replace(/ \(.*\)$/, "")
      .replace(/^(o|a|os|as) /, "")
      .replace(/^mesmo (mês|período) do ano anterior$/, "ano anterior");
  const r1 = curto(b.rotulo);
  const ateT = d.ateDia ? ` (até ${diaCurto(d.ateDia)})` : "";
  const titulos = oposta
    ? [
        `${S}: ${pctSinal(b.pct)} × ${r1}; ${pctSinal(oposta.pct!)} × ${curto(oposta.rotulo)}`,
        `${S}: ${pctSinal(b.pct)} vs. ${r1}; ${pctSinal(oposta.pct!)} vs. ${curto(oposta.rotulo)}`,
      ]
    : [
        movimento == null
          ? `${S} está igual ao de ${r1}${ateT}`
          : `${S} está ${X} ${movimento ? "menor" : "maior"} contra ${r1}${ateT}`,
        `Contra ${r1}, ${S.charAt(0).toLowerCase()}${S.slice(1)} variou ${pctSinal(b.pct)}${ateT}`,
        `${S}: ${pctSinal(b.pct)} contra ${r1}${ateT}`,
      ];
  const leitura = [
    `Período ${d.periodo}${d.ateDia ? `, dados até ${d.ateDia}` : ""}: ${brl(d.atual.fat)} em ${dsc(d.atual.dias)}, ${int(d.atual.ped)} pedidos${d.atual.ticket != null ? `, ticket médio ${brl(d.atual.ticket)}` : ""}.`,
    `Dias comparados: ${dias}.`,
    ...d.bases.map(
      (x) =>
        `Contra ${x.rotulo}: ${brl(x.fat)} em ${dsc(x.dias)} — ${signedBrl(x.delta)}${x.pct != null ? ` (${pctSinal(x.pct)})` : ""}; pedidos ${int(d.atual.ped)} × ${int(x.ped)}${x.ticket != null && d.atual.ticket != null ? `; ticket médio ${brl(d.atual.ticket)} × ${brl(x.ticket)}` : ""}.`,
    ),
    ...(d.corte != null && d.ateDia
      ? [
          `O mês corrente vai até ${d.ateDia}: os dois lados cobrem o dia 1 ao dia ${int(d.corte)}, não o mês cheio.`,
        ]
      : []),
  ];
  return { titulo: escolherTitulo(titulos, id), leitura };
}

/* ── L2: quem explica ────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ContribuinteTxt {
  nome: string;
  /** Variação em R$ da categoria (com sinal). */
  delta: number;
  cur: number;
  base: number;
}
export interface PrincipalTxt extends ContribuinteTxt {
  /** Fração da variação líquida (0,92 = 92%). Pode passar de 1 quando outras categorias foram em sentido contrário. */
  parte: number;
}
export interface DadosQuemExplica {
  escopo: string | null;
  periodo: string;
  /** Com artigo, como em L1. */
  baseRotulo: string;
  /** "indústria", "cliente", "grupo de produto", "UF". */
  dimRotulo: string;
  direcao: "queda" | "alta";
  /** Variação líquida em R$ (com sinal) e em fração da base. */
  delta: number;
  deltaPct: number | null;
  diasAtual: number;
  diasBase: number;
  principais: PrincipalTxt[];
  contrarios: ContribuinteTxt[];
}

export function textoQuemExplica(d: DadosQuemExplica, id: string): Texto | null {
  const t = d.principais[0];
  if (!t) return null;
  const q = d.direcao;
  const liquido = brl(Math.abs(d.delta));
  const dias = `${int(d.diasAtual)} × ${dsc(d.diasBase)}`;
  const X = pctAbs(t.parte);
  const titulos =
    t.parte <= 1
      ? [
          `${t.nome} explica ${X} da ${q} de ${liquido}`,
          `Por ${d.dimRotulo}, ${t.nome} responde por ${X} da ${q}`,
          `${t.nome} mexeu ${signedBrl(t.delta)}: ${X} da ${q} total`,
        ]
      : [
          `${t.nome} movimentou ${signedBrl(t.delta)}, mais que a ${q} líquida de ${liquido}`,
          `Por ${d.dimRotulo}, ${t.nome}: ${signedBrl(t.delta)}, mais que a ${q} líquida`,
        ];
  const soma = d.principais.reduce((s, x) => s + x.delta, 0);
  const somaParte = d.principais.reduce((s, x) => s + x.parte, 0);
  const leitura = [
    ...d.principais.map(
      (x) =>
        `${x.nome}: ${signedBrl(x.delta)} (${pctAbs(x.parte)} da ${q}); ${brl(x.cur)} contra ${brl(x.base)}.`,
    ),
    ...(d.principais.length > 1
      ? [
          `Os ${int(d.principais.length)} maiores somam ${signedBrl(soma)} (${pctAbs(somaParte)} da ${q}).`,
        ]
      : []),
    ...d.contrarios.map((x) => `Em sentido contrário, ${x.nome}: ${signedBrl(x.delta)}.`),
    `Variação líquida de ${d.periodo} contra ${d.baseRotulo}: ${signedBrl(d.delta)}${d.deltaPct != null ? ` (${pctSinal(d.deltaPct)})` : ""}, ${dias}${d.escopo ? ` (${d.escopo})` : ""}.`,
  ];
  return { titulo: escolherTitulo(titulos, id), leitura };
}

/* ── L3: dependência ─────────────────────────────────────────────────────────────────────────────────────────────── */

export interface PositivacaoTxt {
  refRotulo: string;
  /** Clientes que compraram no mês de referência (mesmo recorte de dias) e no melhor mês dos últimos 12. */
  n: number;
  melhorRotulo: string;
  melhor: number;
  ateDia: string | null;
  corte: number | null;
  /** O faturamento do mês de referência é o maior da janela. */
  recorde: boolean;
  meses: number;
  /** Positivação baixa o bastante para ser notícia. */
  baixa: boolean;
}
export interface DadosDependencia {
  escopo: string | null;
  periodo: string;
  nClientes: number;
  top3: { parte: number; fat: number; nomes: string[] };
  top5Parte: number;
  positivacao: PositivacaoTxt | null;
  /** A concentração, por si, passa do limiar de atenção. */
  concentrada: boolean;
}

export function textoDependencia(d: DadosDependencia, id: string): Texto | null {
  const p = d.positivacao;
  const E = d.escopo ? ` ${d.escopo}` : "";
  const ate = p?.ateDia ? ` (até ${p.ateDia})` : "";
  const ateT = p?.ateDia ? ` (até ${diaCurto(p.ateDia)})` : "";
  let titulos: string[];
  if (p && p.baixa && p.recorde) {
    titulos = [
      `${p.refRotulo} é o maior faturamento dos últimos ${int(p.meses)} meses, com ${int(p.n)} clientes`,
      `Recorde de faturamento em ${p.refRotulo}${ateT} com ${int(p.n)} clientes`,
    ];
  } else if (p && p.baixa) {
    titulos = [
      `${int(p.n)} clientes compraram em ${p.refRotulo}${ateT}; o melhor mês teve ${int(p.melhor)}`,
      `Positivação de ${p.refRotulo}: ${int(p.n)} clientes, contra ${int(p.melhor)} em ${p.melhorRotulo}`,
    ];
  } else if (d.concentrada) {
    const parte = pctAbs(d.top3.parte);
    titulos = [
      `Os 3 maiores clientes somam ${parte} do faturamento${E} em ${d.periodo}`,
      `${d.top3.nomes[0] ?? "O maior cliente"} e mais 2 clientes respondem por ${parte} do faturamento${E}`,
      `${parte} do faturamento${E} de ${d.periodo} vem de 3 clientes entre ${int(d.nClientes)}`,
    ];
  } else return null;
  const leitura = [
    ...(d.concentrada || !p?.baixa
      ? [
          `3 maiores clientes: ${d.top3.nomes.join(", ")} = ${brl(d.top3.fat)} (${pctAbs(d.top3.parte)} do faturamento${E}); 5 maiores: ${pctAbs(d.top5Parte)}, entre ${int(d.nClientes)} clientes em ${d.periodo}.`,
        ]
      : []),
    ...(p
      ? [
          `Clientes que compraram em ${p.refRotulo}${ate}: ${int(p.n)}; melhor mês dos últimos ${int(p.meses)}: ${p.melhorRotulo}, com ${int(p.melhor)} — mesmo recorte de dias${p.corte != null ? ` (dia 1 ao ${int(p.corte)})` : ""}.`,
        ]
      : []),
  ];
  return { titulo: escolherTitulo(titulos, id), leitura };
}

/* ── Lentes de "agir agora" ──────────────────────────────────────────────────────────────────────────────────────────
 * Mesmas regras: só números do resultado, nunca "porque". "Piso" = estimativa (queda mensal × 12), nunca previsão. */

/** Inteiro sem casas ("8"), senão uma casa com vírgula ("8,5"). */
const dec = (v: number) => (Number.isInteger(v) ? int(v) : v.toFixed(1).replace(".", ","));
const pctInt = (fracao: number) => `${int(Math.round(fracao * 100))}%`;
const plural = (n: number, um: string, varios: string) => (n === 1 ? um : varios);
const listaDe = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`;

/* ── L4: encolhendo em silêncio ──────────────────────────────────────────────────────────────────────────────────── */

export interface LinhaEncolhendoTxt {
  nome: string;
  /** R$ por mês (30 dias) na base e nos últimos 90 dias. */
  base: number;
  recente: number;
  /** Fração (0,4 = 40%). */
  queda: number;
  /** "06/10". */
  ultima: string;
  diasSem: number;
  /** Queda mensal × 12: o piso do que está em risco por ano. */
  risco: number;
}
export interface DadosEncolhendo {
  escopo: string | null;
  /** Unidades que passam nos cortes (as `linhas` são as maiores). */
  n: number;
  demais: number;
  /** O corte da queda (0,25). */
  corte: number;
  /** Piso anual de TODAS as unidades que passam. */
  riscoAnual: number;
  linhas: LinhaEncolhendoTxt[];
}

export function textoEncolhendo(d: DadosEncolhendo, id: string): Texto | null {
  const p = d.linhas[0];
  if (!p || d.n < 1) return null;
  const titulos =
    d.n === 1
      ? [
          `${p.nome} ainda compra, mas o ritmo está ${pctAbs(p.queda)} abaixo do usual`,
          `${p.nome} comprou há ${dsc(p.diasSem)} e o ritmo mensal caiu ${pctAbs(p.queda)}`,
        ]
      : [
          `${int(d.n)} clientes ativos estão com o ritmo ${pctInt(d.corte)} ou mais abaixo do usual`,
          `${int(d.n)} clientes ainda compram, mas o ritmo caiu ${pctInt(d.corte)} ou mais`,
          `${p.nome} comprou há ${dsc(p.diasSem)} e o ritmo caiu ${pctAbs(p.queda)}; mais ${int(d.demais)} assim`,
        ];
  const leitura = [
    ...(d.escopo ? [`Recorte: ${d.escopo}.`] : []),
    `Piso em risco: ${brl(d.riscoAnual)} por ano${d.n > 1 ? ` (${int(d.n)} clientes)` : ""}.`,
    ...d.linhas.map(
      (x) =>
        `${x.nome}: ${brl(x.base)} por mês na base e ${brl(x.recente)} por mês nos últimos ${int(JANELA_RECENTE_DIAS)} dias (${pctSinal(-x.queda)}); última compra em ${x.ultima}, há ${dsc(x.diasSem)}; piso de ${brl(x.risco)} por ano.`,
    ),
    ...(d.n > d.linhas.length
      ? [
          `Os ${int(d.linhas.length)} maiores de ${int(d.n)}; no conjunto, o piso é de ${brl(d.riscoAnual)} por ano.`,
        ]
      : []),
    `Ritmo mensal = vendas ÷ meses de ${int(DIAS_DO_MES_DO_RITMO)} dias; a base vai da 1ª compra na série até ${int(JANELA_RECENTE_DIAS)} dias atrás. O piso é a queda mensal × 12: uma estimativa, não uma previsão.`,
  ];
  return { titulo: escolherTitulo(titulos, id), leitura };
}

/* ── L5: largou marcas ───────────────────────────────────────────────────────────────────────────────────────────── */

export interface MarcaLargadaTxt {
  industria: string;
  /** "06/10". */
  ultima: string;
  diasSem: number;
  /** R$ nos 12 meses até a última compra da marca. */
  v12: number;
  /** A parada está na janela de 14 dias que reúne mais paradas da unidade. */
  naJanela: boolean;
}
export interface UnidadeLargouTxt {
  nome: string;
  largadas: number;
  /** Marcas que a unidade comprava com regularidade (as largadas incluídas). */
  regulares: number;
  /** Paradas dentro da mesma janela de 14 dias (a maior reunião). */
  juntas: number;
  /** Modo indústria: as outras marcas largadas junto. */
  outrasJunto: number;
  v12: number;
  marcas: MarcaLargadaTxt[];
}
export interface DadosLargou {
  escopo: string | null;
  modo: "carteira" | "industria" | "cliente";
  /** Indústria(s) do pedido, no modo indústria. */
  foco: string | null;
  /** Unidades que passam nos cortes (as `linhas` são as maiores). */
  n: number;
  /** R$ 12m das marcas largadas de TODAS as unidades que passam (no modo indústria, só da indústria do pedido). */
  v12Total: number;
  /** Janela da "mesma semana" (14). */
  janela: number;
  linhas: UnidadeLargouTxt[];
}

export function textoLargou(d: DadosLargou, id: string): Texto | null {
  const p = d.linhas[0];
  if (!p || d.n < 1) return null;
  const total = brlShort(d.v12Total);
  const nomes = p.marcas.map((m) => m.industria);
  let titulos: string[];
  if (d.modo === "industria") {
    const F = d.foco ?? "a indústria";
    titulos = [
      `${int(d.n)} ${plural(d.n, "cliente ativo largou", "clientes ativos largaram")} ${F} e segue comprando outras marcas`,
      `${F} deixou de ser comprada por ${int(d.n)} ${plural(d.n, "cliente ativo", "clientes ativos")}`,
    ];
  } else if (d.modo === "cliente") {
    titulos = [
      `${p.nome} largou ${int(p.largadas)} ${plural(p.largadas, "marca que comprava", "marcas que comprava")} com regularidade`,
      `${p.nome} segue comprando, mas parou de comprar ${listaDe(nomes)}`,
    ];
  } else if (p.juntas >= 2) {
    const todas = p.juntas === p.largadas;
    titulos = [
      todas
        ? `${p.nome} largou ${int(p.largadas)} de ${int(p.regulares)} marcas dentro de ${int(d.janela)} dias e segue comprando`
        : `${p.nome} largou ${int(p.largadas)} de ${int(p.regulares)} marcas, ${int(p.juntas)} delas dentro de ${int(d.janela)} dias`,
      `Em ${int(d.janela)} dias, ${p.nome} parou de comprar ${int(p.juntas)} marcas e segue comprando`,
    ];
  } else {
    titulos = [
      `${int(d.n)} ${plural(d.n, "cliente ativo largou", "clientes ativos largaram")} ${int(MARCAS_LARGADAS_MINIMAS)} ou mais marcas e ${plural(d.n, "segue comprando", "seguem comprando")}`,
      `${p.nome} largou ${int(p.largadas)} de ${int(p.regulares)} marcas e segue comprando${d.n > 1 ? `; mais ${int(d.n - 1)} assim` : ""}`,
    ];
  }
  const leitura = [
    ...(d.escopo && d.modo !== "industria" ? [`Recorte: ${d.escopo}.`] : []),
    `${total} em 12 meses nas marcas largadas.`,
    ...d.linhas.map((u) => {
      const lista = u.marcas
        .map(
          (m) =>
            `${m.industria} (última compra em ${m.ultima}, ${dsc(m.diasSem)} sem comprar, ${brl(m.v12)} em 12 meses)`,
        )
        .join("; ");
      const junto =
        d.modo === "industria" && u.outrasJunto > 0
          ? ` Largou também outras ${int(u.outrasJunto)} ${plural(u.outrasJunto, "marca", "marcas")}.`
          : "";
      const janela =
        u.juntas >= 2
          ? ` ${int(u.juntas)} das paradas têm a última compra dentro de ${int(d.janela)} dias entre si.`
          : "";
      return `${u.nome}: ${int(u.largadas)} de ${int(u.regulares)} marcas largadas — ${lista}.${janela}${junto}`;
    }),
    ...(d.n > d.linhas.length
      ? [
          `Os ${int(d.linhas.length)} maiores de ${int(d.n)}; no conjunto, ${brl(d.v12Total)} em 12 meses.`,
        ]
      : []),
    `Marca "com regularidade" = ao menos ${int(COMPRAS_MINIMAS_DA_MARCA)} dias de compra nos 12 meses até a última compra dela; "largou" = sem comprar há ${int(SILENCIO_MINIMO_DIAS)} dias ou ${int(SILENCIO_EM_CICLOS)} ciclos, o que for maior; "12 meses" = vendas da marca nesses 12 meses.`,
  ];
  return { titulo: escolherTitulo(titulos, id), leitura };
}

/* ── L6: relógio de recompra ─────────────────────────────────────────────────────────────────────────────────────── */

export interface LinhaRelogioTxt {
  unidade: string;
  industria: string;
  /** Mediana dos intervalos (dias) e nº de recompras medidas. */
  ciclo: number;
  recompras: number;
  diasSem: number;
  /** dias sem ÷ ciclo. */
  razao: number;
  v12: number;
  /** "06/10". */
  ultima: string;
}
export interface DadosRelogio {
  escopo: string | null;
  /** Pares vencidos no recorte (as `linhas` são os primeiros). */
  n: number;
  demais: number;
  /** Soma do R$ 12m das linhas mostradas. */
  v12Mostrado: number;
  linhas: LinhaRelogioTxt[];
}

export function textoRelogio(d: DadosRelogio, id: string): Texto | null {
  const p = d.linhas[0];
  if (!p || d.n < 1) return null;
  const cabeca = `${p.unidade} está há ${dsc(p.diasSem)} sem comprar ${p.industria} (${dec(p.razao)}× o ciclo)`;
  const titulos =
    d.n === 1
      ? [
          cabeca,
          `A compra de ${p.industria} de ${p.unidade} está vencida: ciclo de ${dec(p.ciclo)} dias`,
        ]
      : [
          `${int(d.n)} compras recorrentes estão vencidas; a 1ª é ${p.unidade} × ${p.industria}`,
          `Fila do dia: ${int(d.n)} pares cliente × indústria com a compra vencida`,
          `${p.unidade} está há ${dsc(p.diasSem)} sem comprar ${p.industria}; mais ${int(d.demais)} vencidas`,
        ];
  const leitura = [
    ...(d.escopo ? [`Recorte: ${d.escopo}.`] : []),
    ...d.linhas.map(
      (x) =>
        `${x.unidade} × ${x.industria}: ciclo mediano de ${dec(x.ciclo)} dias em ${int(x.recompras)} recompras; última compra em ${x.ultima}, há ${dsc(x.diasSem)} (${dec(x.razao)}× o ciclo); ${brl(x.v12)} em 12 meses.`,
    ),
    ...(d.n > d.linhas.length
      ? [`Os ${int(d.linhas.length)} primeiros de ${int(d.n)}, na ordem razão × R$ de 12 meses.`]
      : []),
    `Compra vencida = de ${dec(RAZAO_MINIMA_DO_RELOGIO)}× o ciclo mediano até completar ${int(SILENCIO_MINIMO_DIAS)} dias ou ${int(SILENCIO_EM_CICLOS)} ciclos (o que for maior); a partir daí o caso passa a ser de marca largada. Só entram pares com ${int(RECOMPRAS_MINIMAS)} recompras ou mais e intervalos regulares (desvio padrão até o ciclo).`,
  ];
  return { titulo: escolherTitulo(titulos, id), leitura };
}

/* ── Despachante ─────────────────────────────────────────────────────────────────────────────────────────────────── */

export type EntradaDeTexto =
  | { lente: "comparacao_justa"; dados: DadosComparacao }
  | { lente: "quem_explica"; dados: DadosQuemExplica }
  | { lente: "dependencia"; dados: DadosDependencia }
  | { lente: "encolhendo_em_silencio"; dados: DadosEncolhendo }
  | { lente: "largou_marcas"; dados: DadosLargou }
  | { lente: "relogio_de_recompra"; dados: DadosRelogio };

/** `textoDeDescoberta` por lente: escolhe a função certa. Null quando não há o que dizer (sem base, sem contribuinte…). */
export function textoDeDescobertaPorLente(e: EntradaDeTexto, id: string): Texto | null {
  switch (e.lente) {
    case "comparacao_justa":
      return textoComparacaoJusta(e.dados, id);
    case "quem_explica":
      return textoQuemExplica(e.dados, id);
    case "dependencia":
      return textoDependencia(e.dados, id);
    case "encolhendo_em_silencio":
      return textoEncolhendo(e.dados, id);
    case "largou_marcas":
      return textoLargou(e.dados, id);
    case "relogio_de_recompra":
      return textoRelogio(e.dados, id);
  }
}
