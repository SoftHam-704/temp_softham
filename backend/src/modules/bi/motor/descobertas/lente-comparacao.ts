/**
 * L1 `comparacao_justa`: o período pedido contra o período equivalente anterior (mês contra mês anterior E contra o
 * mesmo mês do ano anterior), SEMPRE no mesmo intervalo de dias — o mês corrente até o dia D contra o dia 1..D da base.
 * Base com menos de 5 pedidos não serve (a lente se cala). Tom: queda > 10% alerta, alta > 10% celebra, senão info.
 */
import { brl, int } from "../engine/format";
import { acaoSerie, ateDiaDe, evidenciaDe, rotuloDaBase, rotuloDeJanela, tabela } from "./apoio";
import { totaisDaJanela, variacaoTipica } from "./calculo";
import { LIMIAR_DE_TOM, PEDIDOS_MINIMOS_NA_BASE } from "./pisos";
import { SURPRESA_DA_VARIACAO_DE_TOM, dinheiroDe, surpresaDaVariacao } from "./pontuacao";
import { textoComparacaoJusta, type DadosComparacao } from "./textos";
import type { Calendario } from "./tempo";
import type { Candidata, ContextoDeLente, Foco, LenteDef, LinhaMes } from "./tipos";
import { idDe } from "./curadoria";
import { textoDeFuturos } from "../chart/run";

export interface ApuroComparacao {
  dados: DadosComparacao;
  /** |variação| (fração) da base da manchete e a "régua" do usual. */
  variacaoAbs: number;
  tipica: number | null;
  /** Variação da manchete (fração, com sinal). */
  variacao: number;
}

/** PURA: dos meses lidos às contas. Null se nenhuma base passa no piso de pedidos. */
export function apurarComparacao(
  cal: Calendario,
  serie: LinhaMes[],
  foco: Foco,
): ApuroComparacao | null {
  const atual = totaisDaJanela(cal.atual, serie, cal);
  const bases = cal.bases
    .map((b) => {
      const t = totaisDaJanela(b, serie, cal);
      return { b, t };
    })
    .filter(({ t }) => t.ped >= PEDIDOS_MINIMOS_NA_BASE && t.fat > 0)
    .map(({ b, t }) => {
      const delta = Math.round((atual.fat - t.fat) * 100) / 100;
      return {
        ...t,
        rotulo: rotuloDaBase(b.id, b, cal.n),
        delta,
        pct: delta / t.fat,
      };
    });
  if (!bases.length) return null;
  let principal = 0;
  bases.forEach((b, i) => {
    if (Math.abs(b.pct ?? 0) > Math.abs(bases[principal]!.pct ?? 0)) principal = i;
  });
  const usual = variacaoTipica(serie, cal.atual.ate, cal);
  const dados: DadosComparacao = {
    escopo: foco.rotulo,
    periodo: rotuloDeJanela(cal.atual),
    atual,
    ateDia: ateDiaDe(cal),
    corte: cal.corte,
    bases,
    principal,
  };
  const p = bases[principal]!.pct ?? 0;
  return { dados, variacaoAbs: Math.abs(p), variacao: p, tipica: usual.tipica };
}

export const tomDaVariacao = (v: number): "alerta" | "info" | "celebra" =>
  v < -LIMIAR_DE_TOM ? "alerta" : v > LIMIAR_DE_TOM ? "celebra" : "info";

/** Com duas bases, a pior notícia manda: queda além do limiar em QUALQUER base é alerta (nada de esconder). */
export function tomDasBases(pcts: Array<number | null>): "alerta" | "info" | "celebra" {
  const v = pcts.filter((x): x is number => x != null);
  if (v.some((x) => x < -LIMIAR_DE_TOM)) return "alerta";
  if (v.some((x) => x > LIMIAR_DE_TOM)) return "celebra";
  return "info";
}

async function executar(ctx: ContextoDeLente): Promise<Candidata | null> {
  const serie = await ctx.serie();
  const a = apurarComparacao(ctx.cal, serie, ctx.foco);
  if (!a) return null;
  const id = idDe("comparacao_justa", ctx.foco.chave, ctx.cal.atual.de, ctx.cal.atual.ate);
  const t = textoComparacaoJusta(a.dados, id);
  if (!t) return null;
  const d = a.dados;
  const b = d.bases[d.principal]!;
  const tom = tomDasBases(d.bases.map((x) => x.pct));
  // O principal conta o pedido de data futura; esta comparação para no último dia realizado. Os dois números se explicam.
  const fut = await ctx.futuros().catch(() => null);
  const linhaFuturo = fut
    ? `o resultado principal inclui ${textoDeFuturos(fut)}${d.corte != null ? ", fora desta comparação" : ""}`
    : "";
  const nota = d.ateDia
    ? `Dados até ${d.ateDia}: o mês corrente foi comparado nos mesmos dias (dia 1 ao ${int(d.corte ?? 0)}) nos dois lados.`
    : undefined;
  return {
    id,
    lente: "comparacao_justa",
    tom,
    titulo: t.titulo,
    leitura: t.leitura,
    widgets: [
      tabela(
        `Comparação justa — ${d.periodo}`,
        ["Período", "Faturamento", "Pedidos", "Ticket médio", "Dias"],
        [
          [
            d.periodo + (d.ateDia ? ` (até ${d.ateDia})` : ""),
            brl(d.atual.fat),
            int(d.atual.ped),
            d.atual.ticket != null ? brl(d.atual.ticket) : "—",
            int(d.atual.dias),
          ],
          ...d.bases.map((x) => [
            x.rotulo,
            brl(x.fat),
            int(x.ped),
            x.ticket != null ? brl(x.ticket) : "—",
            int(x.dias),
          ]),
        ],
        nota,
      ),
    ],
    evidencia: evidenciaDe(
      ctx.foco,
      d.periodo + (d.ateDia ? ` (até ${d.ateDia})` : ""),
      `contra ${d.bases.map((x) => x.rotulo).join(" e ")}, mesmo intervalo de dias` +
        (linhaFuturo ? ` • ${linhaFuturo}` : ""),
    ),
    ...(acaoSerie(ctx.spec, ctx.cal.atual.ate)
      ? { acao: acaoSerie(ctx.spec, ctx.cal.atual.ate)! }
      : {}),
    // Variação além do limiar de tom já é notícia, mesmo num recorte que costuma oscilar: nunca vale menos que o piso.
    surpresa: Math.max(
      surpresaDaVariacao(a.variacaoAbs, a.tipica),
      tom === "info" ? 0 : SURPRESA_DA_VARIACAO_DE_TOM,
    ),
    dinheiro: dinheiroDe(Math.abs(b.delta), d.atual.fat),
    comFoco: ctx.foco.industria.length > 0 || ctx.foco.cliente.length > 0,
  };
}

export const comparacaoJusta: LenteDef = {
  id: "comparacao_justa",
  aplicaQuando: (spec) => spec.filtros.de != null && spec.filtros.ate != null,
  executar,
};
