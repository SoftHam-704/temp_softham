/**
 * L2 `quem_explica`: quando o período varia contra a base, decompõe o delta pela dimensão que MAIS o concentra
 * (indústria, cliente, grupo de produto, UF) e entrega os 3 maiores contribuintes, com "% da variação" e o valor em R$.
 *
 * Decomposição NÃO é causa: o texto diz "X explica 92% da queda", nunca "caiu porque…".
 * Regras: a dimensão já filtrada pelo pedido nunca é usada; contribuinte só conta com |Δ| ≥ 1% do faturamento da
 * base; a dimensão escolhida é a de maior participação do maior contribuinte (limitada a 100%), com empate por
 * menos categorias. A base é o `comparar` do pedido (ano anterior) ou, sem ele, o período imediatamente anterior.
 */
import { brl, int, pct, signedBrl } from "../engine/format";
import { acaoRanking, ateDiaDe, evidenciaDe, rotuloDaBase, rotuloDeJanela, tabela } from "./apoio";
import { totaisDaJanela, variacaoTipica } from "./calculo";
import { idDe } from "./curadoria";
import { tomDaVariacao } from "./lente-comparacao";
import { CONTRIBUINTE_MINIMO, PEDIDOS_MINIMOS_NA_BASE } from "./pisos";
import { dinheiroDe, surpresaDaConcentracao, surpresaDaVariacao } from "./pontuacao";
import type { BaseDeComparacao, Calendario } from "./tempo";
import { textoQuemExplica, type DadosQuemExplica } from "./textos";
import type {
  Candidata,
  ContextoDeLente,
  DimDecomp,
  Foco,
  LenteDef,
  LinhaDecomp,
  LinhaMes,
} from "./tipos";

/** Ordem de desempate final (e de apresentação) das dimensões. */
export const DIMS_DECOMPONIVEIS: DimDecomp[] = ["industria", "cliente", "grupo", "uf"];
export const ROTULO_DIM: Record<DimDecomp, string> = {
  industria: "indústria",
  cliente: "cliente",
  grupo: "grupo de produto",
  uf: "UF",
};

/** Dimensões ainda livres: a que o pedido já filtrou não explica nada (seria a própria pergunta). */
export function dimsLivres(spec: ContextoDeLente["spec"]): DimDecomp[] {
  const f = spec.filtros;
  return DIMS_DECOMPONIVEIS.filter(
    (d) =>
      !(
        (d === "industria" && f.industria?.length) ||
        (d === "cliente" && f.cliente?.length) ||
        (d === "uf" && f.uf?.length)
      ),
  );
}

/** A base decomposta: o `comparar` do pedido (ano anterior) ou o período imediatamente anterior. */
export function baseDaDecomposicao(
  cal: Calendario,
  comparar: "ano_anterior" | undefined,
): BaseDeComparacao | null {
  if (comparar === "ano_anterior") return cal.bases.find((b) => b.id === "ano_anterior") ?? null;
  return cal.bases.find((b) => b.id === "anterior") ?? null;
}

export interface ApuroQuemExplica {
  dados: DadosQuemExplica;
  dim: DimDecomp;
  participacaoTop1: number;
  variacaoAbs: number;
  tipica: number | null;
  /** Soma de |Δ| dos principais e faturamento do período atual (para o "dinheiro"). */
  impacto: number;
  atualFat: number;
  baseFat: number;
}

/** PURA: totais da série + linhas de decomposição → escolha da dimensão e dos contribuintes. */
export function apurarQuemExplica(p: {
  cal: Calendario;
  serie: LinhaMes[];
  linhas: LinhaDecomp[];
  base: BaseDeComparacao;
  foco: Foco;
}): ApuroQuemExplica | null {
  const { cal, serie, linhas, base, foco } = p;
  const atual = totaisDaJanela(cal.atual, serie, cal);
  const bt = totaisDaJanela(base, serie, cal);
  if (bt.ped < PEDIDOS_MINIMOS_NA_BASE || bt.fat <= 0) return null;
  const delta = Math.round((atual.fat - bt.fat) * 100) / 100;
  const piso = CONTRIBUINTE_MINIMO * bt.fat;
  if (Math.abs(delta) < piso) return null;
  const sinal = delta < 0 ? -1 : 1;

  const candidatas = DIMS_DECOMPONIVEIS.map((dim) => {
    const rs = linhas.filter((l) => l.dim === dim);
    if (!rs.length) return null;
    const contrib = rs
      .map((l) => ({
        nome: l.l,
        delta: Math.round((l.cur - l.base) * 100) / 100,
        cur: l.cur,
        base: l.base,
      }))
      .filter((c) => Math.abs(c.delta) >= piso);
    const principais = contrib
      .filter((c) => Math.sign(c.delta) === sinal)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.nome.localeCompare(b.nome))
      .slice(0, 3)
      .map((c) => ({ ...c, parte: c.delta / delta }));
    if (!principais.length) return null;
    const contrarios = contrib
      .filter((c) => Math.sign(c.delta) === -sinal)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.nome.localeCompare(b.nome))
      .slice(0, 3);
    return {
      dim,
      principais,
      contrarios,
      ncat: rs[0]!.ncat,
      participacao: principais[0]!.parte,
    };
  }).filter((x): x is NonNullable<typeof x> => x != null);
  if (!candidatas.length) return null;

  candidatas.sort(
    (a, b) =>
      Math.min(b.participacao, 1) - Math.min(a.participacao, 1) ||
      a.ncat - b.ncat ||
      DIMS_DECOMPONIVEIS.indexOf(a.dim) - DIMS_DECOMPONIVEIS.indexOf(b.dim),
  );
  const c = candidatas[0]!;
  const usual = variacaoTipica(serie, cal.atual.ate, cal);
  const dados: DadosQuemExplica = {
    escopo: foco.rotulo,
    periodo: rotuloDeJanela(cal.atual),
    baseRotulo: rotuloDaBase(base.id, base, cal.n),
    dimRotulo: ROTULO_DIM[c.dim],
    direcao: delta < 0 ? "queda" : "alta",
    delta,
    deltaPct: delta / bt.fat,
    diasAtual: atual.dias,
    diasBase: bt.dias,
    principais: c.principais,
    contrarios: c.contrarios,
  };
  return {
    dados,
    dim: c.dim,
    participacaoTop1: c.participacao,
    variacaoAbs: Math.abs(delta / bt.fat),
    tipica: usual.tipica,
    impacto: c.principais.reduce((s, x) => s + Math.abs(x.delta), 0),
    atualFat: atual.fat,
    baseFat: bt.fat,
  };
}

async function executar(ctx: ContextoDeLente): Promise<Candidata | null> {
  const dims = dimsLivres(ctx.spec);
  const base = baseDaDecomposicao(ctx.cal, ctx.spec.comparar);
  if (!dims.length || !base) return null;
  const [serie, linhas] = await Promise.all([ctx.serie(), ctx.decomposicao()]);
  // Defesa em profundidade: a dimensão já filtrada pelo pedido nunca decompõe (mesmo que a fonte a devolva).
  const a = apurarQuemExplica({
    cal: ctx.cal,
    serie,
    linhas: linhas.filter((l) => dims.includes(l.dim)),
    base,
    foco: ctx.foco,
  });
  if (!a) return null;
  const id = idDe("quem_explica", ctx.foco.chave, ctx.cal.atual.de, ctx.cal.atual.ate);
  const t = textoQuemExplica(a.dados, id);
  if (!t) return null;
  const d = a.dados;
  const periodoTxt = d.periodo + (ateDiaDe(ctx.cal) ? ` (até ${ateDiaDe(ctx.cal)})` : "");
  const nomeDim = d.dimRotulo.charAt(0).toUpperCase() + d.dimRotulo.slice(1);
  const linha = (x: { nome: string; delta: number; cur: number; base: number }, parte?: number) => [
    x.nome,
    brl(x.cur),
    brl(x.base),
    signedBrl(x.delta),
    parte != null ? pct(parte * 100, false) : pct((x.delta / d.delta) * 100),
  ];
  const acao = acaoRanking(ctx.spec, a.dim, `Abrir ranking por ${d.dimRotulo}`);
  return {
    id,
    lente: "quem_explica",
    tom: tomDaVariacao(d.deltaPct ?? 0),
    titulo: t.titulo,
    leitura: t.leitura,
    widgets: [
      {
        ...tabela(
          `Quem explica a variação — por ${d.dimRotulo}`,
          [nomeDim, "Atual", "Base", "Variação", "% da variação"],
          [...d.principais.map((x) => linha(x, x.parte)), ...d.contrarios.map((x) => linha(x))],
          `Base: ${d.baseRotulo}. ${int(d.diasAtual)} × ${int(d.diasBase)} dias. Contribuinte só entra com variação de pelo menos 1% do faturamento da base.`,
        ),
        total: [
          "Variação líquida",
          brl(a.atualFat),
          brl(a.baseFat),
          signedBrl(d.delta),
          pct(100, false),
        ],
      },
    ],
    evidencia: evidenciaDe(
      ctx.foco,
      periodoTxt,
      `decomposição por ${d.dimRotulo} contra ${d.baseRotulo}, mesmo intervalo de dias`,
    ),
    ...(acao ? { acao } : {}),
    surpresa:
      (surpresaDaVariacao(a.variacaoAbs, a.tipica) +
        surpresaDaConcentracao(Math.min(a.participacaoTop1, 1))) /
      2,
    dinheiro: dinheiroDe(a.impacto, a.atualFat),
    comFoco: ctx.foco.industria.length > 0 || ctx.foco.cliente.length > 0,
  };
}

export const quemExplica: LenteDef = {
  id: "quem_explica",
  aplicaQuando: (spec) => spec.filtros.de != null && spec.filtros.ate != null,
  executar,
};
