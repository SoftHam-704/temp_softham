/**
 * Colunas DERIVADAS do Mapa de Vendas (Curva ABC e Δ entre períodos) + as MANCHETES — agora no SERVIDOR (E3b, 21/11/2026;
 * decisão do Hamilton: a tela nunca calcula). Nasceram em `frontend/src/lib/pivot/derivadas.ts`; o oráculo de paridade
 * (`__tests__/vendas.oraculo/`) é a cópia CONGELADA daquele código, e em Valores a saída é idêntica à dele, até o texto das
 * frases. A novidade é a MEDIDA PRINCIPAL (D-M-01): a escolha do seletor Métricas (Valores → `valor`, Peças → `qtd`,
 * Pedidos → `pedidos`) manda na Curva ABC, no Δ, nas manchetes e nas leituras — só mudam a unidade e o verbo da frase.
 *
 * Funções PURAS sobre o `ResultadoPivot` (nem rede, nem relógio, nem React). Entregam `ColunaExtra` (texto pronto): a
 * grade desenha e o Excel exporta a MESMA coisa, então "Excel idêntico à tela" continua valendo.
 *
 * Regras que vêm da casa (não inventadas aqui):
 *   · ABC: o item que CRUZA o limite fica na classe mais ALTA (Hamilton, 2026-10-19); valor ≤ 0 fica FORA da curva; a
 *     curva é recalculada sobre as linhas da pergunta. Em PEDIDOS a participação é sobre a soma das linhas (ranking): num
 *     nível de item (produto, grupo) um pedido conta em cada item que leva, e a frase diz isso.
 *   · Δ: base zero → sem % e marcado "novo"; só entre colunas de TEMPO (ano/trimestre/mês), a última contra a anterior.
 *   · Manchete = FATO medido, nunca projeção (a "receita potencial" foi reprovada em 02/10).
 */
import { calcularDelta, curvaAbc } from "./pivotize";
import {
  ID_TOTAL,
  type Cabecalho,
  type ColunaExtra,
  type ResultadoPivot,
} from "./tipos";

/** A medida que manda no mapa: o seletor Métricas do sistema, traduzido para o id do cubo. */
export type MedidaPrincipal = "valor" | "qtd" | "pedidos";
export const MEDIDAS_PRINCIPAIS: readonly MedidaPrincipal[] = [
  "valor",
  "qtd",
  "pedidos",
];

const moeda = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const moedaCurta = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});
const inteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const inteiroCurto = new Intl.NumberFormat("pt-BR", {
  notation: "compact",
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});
const pct1 = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  maximumFractionDigits: 1,
});
const pct0 = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  maximumFractionDigits: 0,
});
/** Δ %: 1 casa abaixo de 100%; acima disso sem casas (+1.824% cabe na coluna; a casa decimal ali é ruído). */
const pctDelta = (x: number) => (Math.abs(x) >= 1 ? pct0 : pct1).format(x);

/** Sinal explícito: "+R$ 50,00" / "−R$ 80,00" (o "−" tipográfico não some em fonte monoespaçada). */
const comSinal = (n: number, f: (x: number) => string) =>
  n === 0 ? f(0) : `${n > 0 ? "+" : "−"}${f(Math.abs(n))}`;

export const DIMS_DE_TEMPO = ["ano", "trimestre", "mes"] as const;

const PLURAL: Record<string, string> = {
  cliente: "clientes",
  produto: "produtos",
  industria: "indústrias",
  rede: "redes de lojas",
  raiz_cnpj: "CNPJs-raiz",
  uf: "UFs",
  cidade: "cidades",
  grupo_produto: "grupos de produtos",
  vendedor_autoria: "vendedores",
  vendedor_carteira: "vendedores",
  pedido: "pedidos",
};
export const pluralDaDimensao = (id: string | undefined): string =>
  (id && PLURAL[id]) || "itens";

type Tom = "bom" | "ruim" | "forte" | "fraco";

/** Como cada medida principal aparece em texto: o número cheio (coluna), o curto (frase) e a unidade da frase. */
interface Formato {
  cheio: (n: number) => string;
  curto: (n: number) => string;
  /** "das vendas (R$ 1 mi)" / "das peças vendidas (1,4 mi peças)" / "dos pedidos (320 pedidos)". */
  dasVendas: string;
  /** "As vendas" / "As peças vendidas" / "Os pedidos". */
  sujeito: string;
}
const pecasTxt = (n: number) =>
  `${inteiroCurto.format(n)} ${Math.round(n) === 1 ? "peça" : "peças"}`;
const pedidosTxt = (n: number) =>
  `${inteiroCurto.format(n)} ${Math.round(n) === 1 ? "pedido" : "pedidos"}`;
const FORMATOS: Record<MedidaPrincipal, Formato> = {
  valor: {
    cheio: (n) => moeda.format(n),
    curto: (n) => moedaCurta.format(n),
    dasVendas: "das vendas",
    sujeito: "As vendas",
  },
  qtd: {
    cheio: (n) => inteiro.format(n),
    curto: pecasTxt,
    dasVendas: "das peças vendidas",
    sujeito: "As peças vendidas",
  },
  pedidos: {
    cheio: (n) => inteiro.format(n),
    curto: pedidosTxt,
    dasVendas: "dos pedidos",
    sujeito: "Os pedidos",
  },
};
const fmtDe = (medida: string): Formato =>
  FORMATOS[medida as MedidaPrincipal] ?? FORMATOS.valor;

/* ══ Curva ABC ═══════════════════════════════════════════════════════════ */
export interface ResumoAbc {
  total: number;
  nItens: number;
  nA: number;
  nB: number;
  nC: number;
  nFora: number;
  /** Fatia do total que a classe A concentra (fração). */
  fatiaA: number;
}

export function extrasAbc(
  res: ResultadoPivot,
  medida: string,
): { extras: ColunaExtra[]; resumo: ResumoAbc | null } {
  const { classes, fora } = curvaAbc(res, medida);
  if (classes.size === 0) return { extras: [], resumo: null };

  const classe = new Map<string, string>();
  const part = new Map<string, string>();
  const acum = new Map<string, string>();
  const tom = new Map<string, Tom>();
  let nA = 0;
  let nB = 0;
  let nC = 0;
  let fatiaA = 0;
  for (const [id, c] of classes) {
    classe.set(id, c.classe);
    part.set(id, pct1.format(c.participacao));
    acum.set(id, pct1.format(c.acumulado));
    tom.set(
      id,
      c.classe === "A" ? "forte" : c.classe === "C" ? "fraco" : "bom",
    );
    if (c.classe === "A") {
      nA++;
      fatiaA = Math.max(fatiaA, c.acumulado);
    } else if (c.classe === "B") nB++;
    else nC++;
  }
  for (const id of fora) {
    classe.set(id, "—");
    tom.set(id, "fraco");
  }
  const total = Number(res.celula(ID_TOTAL, ID_TOTAL)?.[medida] ?? 0);
  return {
    extras: [
      { id: "abc-classe", rotulo: "Classe", largura: 66, valores: classe, tom },
      { id: "abc-part", rotulo: "% total", largura: 72, valores: part },
      { id: "abc-acum", rotulo: "% acum.", largura: 76, valores: acum },
    ],
    resumo: {
      total,
      nItens: classes.size,
      nA,
      nB,
      nC,
      nFora: fora.length,
      fatiaA,
    },
  };
}

export function mancheteAbc(
  r: ResumoAbc,
  plural: string,
  medida: string = "valor",
  ultimaDimensao?: string,
): string {
  const pA = r.nItens === 0 ? 0 : r.nA / r.nItens;
  const f = fmtDe(medida);
  // um pedido leva vários itens: o ranking conta o pedido em cada item que ele tem. Então o % e a classe saem sobre a
  // SOMA das linhas ("presenças de item em pedidos"), e o total distinto do cubo (menor que essa soma) não vai na frase.
  const contaPorItem =
    medida === "pedidos" &&
    (ultimaDimensao === "produto" || ultimaDimensao === "grupo_produto");
  const base =
    `${r.nA.toLocaleString("pt-BR")} de ${r.nItens.toLocaleString("pt-BR")} ${plural} (${pct0.format(pA)}) ` +
    `${r.nA === 1 ? "concentra" : "concentram"} ${pct0.format(r.fatiaA)} ` +
    (contaPorItem
      ? "das presenças de item em pedidos"
      : `${f.dasVendas} (${f.curto(r.total)})`) +
    ` — é a classe A; ` +
    `${r.nC.toLocaleString("pt-BR")} ${r.nC === 1 ? "fica" : "ficam"} na classe C.`;
  return contaPorItem ? `${base} Um pedido conta em cada item que leva.` : base;
}

/* ══ Δ entre períodos ════════════════════════════════════════════════════ */
export interface ResumoDelta {
  base: string;
  alvo: string;
  totalAbs: number;
  totalPct: number | null;
  /** Folha com a maior queda/alta absoluta (rótulo + Δ), se houver. */
  maiorQueda: { rotulo: string; abs: number } | null;
  maiorAlta: { rotulo: string; abs: number } | null;
  /** A coluna-alvo é o período CORRENTE ainda incompleto (ex.: outubro até o dia 19) e não foi alinhada: o Δ engana. */
  parcial: { ate: string } | null;
}

/** Limites ISO [ini, fim] do período que a coluna representa (`ano` "2026" ou "2026-01-01", `mes` "2026-10", `trimestre`). */
export function limitesDoPeriodo(
  dim: string,
  valor: unknown,
): { ini: string; fim: string } | null {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(String(valor ?? ""));
  if (!m) return null;
  const y = Number(m[1]);
  const mes = m[2] ? Number(m[2]) : 1;
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const ini = new Date(Date.UTC(y, dim === "ano" ? 0 : mes - 1, 1));
  const meses = dim === "ano" ? 12 : dim === "trimestre" ? 3 : 1;
  const fim = new Date(
    Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + meses, 0),
  );
  return { ini: iso(ini), fim: iso(fim) };
}

export interface OpcoesDelta {
  /** Último dia do filtro de período (ISO). Se cair DENTRO da coluna-alvo, o alvo é parcial. */
  fimPeriodo?: string;
  /** O filtro "mesmo período em todos os anos" está ligado: comparar anos já é justo, sem aviso. */
  alinhado?: boolean;
}

export function extrasDelta(
  res: ResultadoPivot,
  medida: string,
  dimColuna: string | undefined,
  opcoes: OpcoesDelta = {},
): { extras: ColunaExtra[]; resumo: ResumoDelta | null } {
  if (!dimColuna || !(DIMS_DE_TEMPO as readonly string[]).includes(dimColuna))
    return { extras: [], resumo: null };
  const cols: Cabecalho[] = res.colunas.filter((c) => c.tipo === "folha");
  if (cols.length < 2) return { extras: [], resumo: null };
  const base = cols[cols.length - 2];
  const alvo = cols[cols.length - 1];
  const f = fmtDe(medida);

  const abs = new Map<string, string>();
  const pct = new Map<string, string>();
  const tom = new Map<string, Tom>();
  let maiorQueda: ResumoDelta["maiorQueda"] = null;
  let maiorAlta: ResumoDelta["maiorAlta"] = null;
  let totalAbs = 0;
  let totalPct: number | null = null;

  for (const l of res.linhas) {
    const d = calcularDelta(res, medida, l.id, base.id, alvo.id);
    if (d.abs === null) continue;
    // sem movimento (zero nas duas colunas, ou igual): "—", não "R$ 0,00" nem "+0%"
    const semMovimento = d.abs === 0;
    abs.set(l.id, semMovimento ? "—" : comSinal(d.abs, f.cheio));
    pct.set(
      l.id,
      semMovimento
        ? "—"
        : d.novo
          ? "novo"
          : d.pct === null
            ? "—"
            : comSinal(d.pct, pctDelta),
    );
    tom.set(l.id, d.abs > 0 ? "bom" : d.abs < 0 ? "ruim" : "fraco");
    if (l.tipo === "total") {
      totalAbs = d.abs;
      totalPct = d.pct;
    } else if (l.tipo === "folha") {
      if (d.abs < 0 && (!maiorQueda || d.abs < maiorQueda.abs))
        maiorQueda = { rotulo: l.rotulo, abs: d.abs };
      if (d.abs > 0 && (!maiorAlta || d.abs > maiorAlta.abs))
        maiorAlta = { rotulo: l.rotulo, abs: d.abs };
    }
  }
  return {
    extras: [
      {
        id: "delta-abs",
        rotulo: `Δ ${base.rotulo}→${alvo.rotulo}`,
        largura: 140,
        valores: abs,
        tom,
      },
      { id: "delta-pct", rotulo: "Δ %", largura: 88, valores: pct, tom },
    ],
    resumo: {
      base: base.rotulo,
      alvo: alvo.rotulo,
      totalAbs,
      totalPct,
      maiorQueda,
      maiorAlta,
      parcial: (() => {
        if (!opcoes.fimPeriodo || (opcoes.alinhado && dimColuna === "ano"))
          return null;
        const lim = limitesDoPeriodo(
          dimColuna,
          alvo.caminho[alvo.caminho.length - 1],
        );
        if (!lim || opcoes.fimPeriodo < lim.ini || opcoes.fimPeriodo >= lim.fim)
          return null;
        return {
          ate: `${opcoes.fimPeriodo.slice(8, 10)}/${opcoes.fimPeriodo.slice(5, 7)}`,
        };
      })(),
    },
  };
}

export function mancheteDelta(
  r: ResumoDelta,
  medida: string = "valor",
): string {
  const f = fmtDe(medida);
  const curto = (n: number) => comSinal(n, f.curto);
  const verbo =
    r.totalAbs > 0 ? "subiram" : r.totalAbs < 0 ? "caíram" : "ficaram iguais";
  const quanto =
    r.totalAbs === 0
      ? ""
      : r.totalPct === null
        ? ` (${curto(r.totalAbs)})`
        : ` ${pctDelta(Math.abs(r.totalPct))} (${curto(r.totalAbs)})`;
  const partes = [
    `${f.sujeito} ${verbo}${quanto} de ${r.base} para ${r.alvo}.`,
  ];
  if (r.maiorQueda)
    partes.push(
      `Maior queda: ${r.maiorQueda.rotulo} (${curto(r.maiorQueda.abs)}).`,
    );
  if (r.maiorAlta)
    partes.push(
      `Maior alta: ${r.maiorAlta.rotulo} (${curto(r.maiorAlta.abs)}).`,
    );
  if (r.parcial)
    partes.push(
      `⚠ ${r.alvo} está incompleto (só até ${r.parcial.ate}): parte da variação pode ser apenas o período que ainda não terminou.`,
    );
  return partes.join(" ");
}

/* ══ Leituras de COBERTURA e de COMPRA ÚNICA (fatos medidos, sem projeção) ══════════════════════════ */

/**
 * "X de Y produtos (Z%) foram comprados em um único pedido": só quando a medida `pedidos` (distinta) veio por linha
 * FOLHA. É o "Prod. Única Compra" do V1, que lá era uma tela inteira por causa de um filtro. `medidaValor` (valor ou
 * peças) só enfeita o fim da frase com o quanto essas compras únicas somam; em Pedidos fica de fora.
 */
export function leituraCompraUnica(
  res: ResultadoPivot,
  plural: string,
  medidaValor?: string,
): string | null {
  const folhas = res.linhas.filter((l) => l.tipo === "folha");
  const com = folhas.filter((l) => res.celula(l.id, ID_TOTAL)?.pedidos != null);
  if (com.length === 0) return null;
  const unicas = com.filter(
    (l) => Number(res.celula(l.id, ID_TOTAL)?.pedidos) === 1,
  );
  if (unicas.length === 0)
    return com.length > 1
      ? `Nenhum dos ${com.length.toLocaleString("pt-BR")} ${plural} foi comprado num único pedido.`
      : null;
  const soma = medidaValor
    ? unicas.reduce(
        (s, l) => s + Number(res.celula(l.id, ID_TOTAL)?.[medidaValor] ?? 0),
        0,
      )
    : null;
  return (
    `${unicas.length.toLocaleString("pt-BR")} de ${com.length.toLocaleString("pt-BR")} ${plural} ` +
    `(${pct0.format(unicas.length / com.length)}) ${unicas.length === 1 ? "foi comprado" : "foram comprados"} em um único pedido` +
    (soma !== null && soma > 0
      ? ` — ${fmtDe(medidaValor!).curto(soma)} no total`
      : "") +
    "."
  );
}

/**
 * Cobertura: para cada linha, em quantas colunas ela tem venda. Ex.: clientes × indústrias → "180 de 589 clientes
 * (31%) compram de uma única indústria". É oportunidade MEDIDA (o que já compram × o que não compram), não projeção.
 */
export function leituraCobertura(
  res: ResultadoPivot,
  medida: string,
  plural: string,
  pluralColunas: string,
): string | null {
  const colunas = res.colunas.filter((c) => c.tipo === "folha");
  if (colunas.length < 2) return null;
  const folhas = res.linhas.filter((l) => l.tipo === "folha");
  let comVenda = 0;
  let soUma = 0;
  let soma = 0;
  for (const l of folhas) {
    const n = colunas.filter(
      (c) => Number(res.celula(l.id, c.id)?.[medida] ?? 0) > 0,
    ).length;
    if (n === 0) continue;
    comVenda++;
    soma += n;
    if (n === 1) soUma++;
  }
  if (comVenda === 0) return null;
  return (
    `${soUma.toLocaleString("pt-BR")} de ${comVenda.toLocaleString("pt-BR")} ${plural} ` +
    `(${pct0.format(soUma / comVenda)}) compram de uma única das ${colunas.length} ${pluralColunas}; ` +
    `a média é ${(soma / comVenda).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${pluralColunas} por cliente.`
  );
}

/** A frase de abertura do modo simples, quando nenhuma leitura especial se aplica: o fato mais básico, quanto vendeu. */
export function leituraTotal(
  res: ResultadoPivot,
  medida: string,
): string | null {
  const tot = res.celula(ID_TOTAL, ID_TOTAL);
  if (!tot) return null;
  const n = Number(tot[medida]);
  if (!Number.isFinite(n)) return null;
  const ped = Number(tot.pedidos);
  const comPedidos = Number.isFinite(ped) && tot.pedidos != null;
  if (medida === "qtd")
    return (
      `No período, foram vendidas ${inteiro.format(n)} ${Math.round(n) === 1 ? "peça" : "peças"}` +
      (comPedidos ? ` em ${ped.toLocaleString("pt-BR")} pedidos` : "") +
      "."
    );
  if (medida === "pedidos")
    return `No período, foram ${inteiro.format(n)} ${Math.round(n) === 1 ? "pedido" : "pedidos"}.`;
  return (
    `No período, as vendas somaram ${n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}` +
    (comPedidos ? ` em ${ped.toLocaleString("pt-BR")} pedidos` : "") +
    "."
  );
}
