/**
 * L3 `dependencia`: concentração e "denominador" do número. Dois fatos sobre os mesmos clientes:
 *  - a participação dos 3 e dos 5 maiores clientes no faturamento do período;
 *  - quantos clientes COMPRARAM (positivação) no mês de referência contra o melhor mês dos últimos 12, no mesmo recorte
 *    de dias (o "recorde com poucos clientes").
 * Só aparece com pelo menos 5 clientes no período e quando algo passa do limiar (top-3 ≥ 50%, top-5 ≥ 70%, ou
 * positivação ≤ 80% do melhor mês). Histórico/decomposição: não filtra clientes ativos.
 */
import { brl, int, monthLabel } from "../engine/format";
import { acaoRanking, ateDiaDe, evidenciaDe, rotuloDeJanela, tabela } from "./apoio";
import { centavos } from "./calculo";
import { idDe } from "./curadoria";
import {
  CLIENTES_MINIMOS,
  MESES_DO_USUAL,
  POSITIVACAO_NOTAVEL,
  TOP3_NOTAVEL,
  TOP5_NOTAVEL,
} from "./pisos";
import { dinheiroDe, surpresaDaDependencia } from "./pontuacao";
import type { Calendario } from "./tempo";
import { textoDependencia, type DadosDependencia, type PositivacaoTxt } from "./textos";
import type { Candidata, ContextoDeLente, Foco, LenteDef, LinhaMes, TopClientes } from "./tipos";

export interface ApuroDependencia {
  dados: DadosDependencia;
  /** clientes do mês ÷ clientes do melhor mês (null sem positivação). */
  razaoPositivacao: number | null;
  /** Linhas do mês (cortadas se parcial) para a tabela por trás. */
  meses: Array<{ ym: number; cli: number; fat: number }>;
}

/** PURA. Null abaixo do piso de clientes ou quando nada passa do limiar. */
export function apurarDependencia(p: {
  cal: Calendario;
  serie: LinhaMes[];
  top: TopClientes;
  foco: Foco;
}): ApuroDependencia | null {
  const { cal, serie, top, foco } = p;
  if (top.n < CLIENTES_MINIMOS || top.total <= 0 || top.linhas.length < 3) return null;
  const soma = (k: number) => top.linhas.slice(0, k).reduce((s, l) => s + l.v, 0);
  const top3 = soma(3);
  const parte3 = top3 / top.total;
  const parte5 = soma(5) / top.total;
  const concentrada = parte3 >= TOP3_NOTAVEL || parte5 >= TOP5_NOTAVEL;

  // Positivação: os 12 meses até o fim do período, todos cortados no mesmo dia D quando o período é parcial.
  const cortada = cal.corte != null;
  const ate = cal.atual.ate;
  const janela = serie
    .filter((l) => l.ym > ate - MESES_DO_USUAL && l.ym <= ate)
    .map((l) => ({
      ym: l.ym,
      cli: cortada ? l.cliC : l.cli,
      fat: centavos(cortada ? l.fatC : l.fat),
    }));
  const ref = janela.find((l) => l.ym === ate);
  let positivacao: PositivacaoTxt | null = null;
  let razao: number | null = null;
  if (ref && janela.length >= 2) {
    let melhor = janela[0]!;
    for (const l of janela) if (l.cli >= melhor.cli) melhor = l;
    if (melhor.cli >= CLIENTES_MINIMOS) {
      razao = ref.cli / melhor.cli;
      const maiorFat = janela.every((l) => l.ym === ref.ym || ref.fat > l.fat);
      positivacao = {
        refRotulo: monthLabel(ate),
        n: ref.cli,
        melhorRotulo: monthLabel(melhor.ym),
        melhor: melhor.cli,
        ateDia: ateDiaDe(cal),
        corte: cal.corte,
        recorde: maiorFat,
        meses: janela.length,
        baixa: ref.cli < melhor.cli && razao <= POSITIVACAO_NOTAVEL,
      };
    }
  }
  if (!concentrada && !positivacao?.baixa) return null;
  const dados: DadosDependencia = {
    escopo: foco.rotulo,
    periodo: rotuloDeJanela(cal.atual),
    nClientes: top.n,
    top3: { parte: parte3, fat: centavos(top3), nomes: top.linhas.slice(0, 3).map((l) => l.l) },
    top5Parte: parte5,
    positivacao,
    concentrada,
  };
  return { dados, razaoPositivacao: razao, meses: janela };
}

async function executar(ctx: ContextoDeLente): Promise<Candidata | null> {
  const [serie, top] = await Promise.all([ctx.serie(), ctx.topClientes()]);
  const a = apurarDependencia({ cal: ctx.cal, serie, top, foco: ctx.foco });
  if (!a) return null;
  const id = idDe("dependencia", ctx.foco.chave, ctx.cal.atual.de, ctx.cal.atual.ate);
  const t = textoDependencia(a.dados, id);
  if (!t) return null;
  const d = a.dados;
  const widgets = [];
  if (d.concentrada || !d.positivacao?.baixa) {
    let acum = 0;
    widgets.push({
      kind: "pareto" as const,
      title: `Maiores clientes — ${d.periodo}`,
      data: top.linhas.slice(0, 5).map((l) => {
        const antes = (acum / top.total) * 100;
        acum += l.v;
        return {
          name: l.l,
          value: centavos(l.v),
          cum: Math.round((acum / top.total) * 1000) / 10,
          cls: antes < 80 ? "A" : antes < 95 ? "B" : "C",
        };
      }),
      fmt: "brl" as const,
      itens: "clientes",
      total: centavos(top.total),
    });
  }
  if (d.positivacao) {
    widgets.push(
      tabela(
        "Clientes que compraram por mês",
        ["Mês", "Clientes", "Faturamento"],
        a.meses.map((m) => [monthLabel(m.ym), int(m.cli), brl(m.fat)]),
        d.positivacao.ateDia
          ? `Todos os meses cortados no dia 1 ao ${int(d.positivacao.corte ?? 0)} (dados até ${d.positivacao.ateDia}).`
          : undefined,
      ),
    );
  }
  const acao = acaoRanking(ctx.spec, "cliente", "Abrir a curva ABC dos clientes", "pareto");
  return {
    id,
    lente: "dependencia",
    tom: "alerta",
    titulo: t.titulo,
    leitura: t.leitura,
    widgets,
    evidencia: evidenciaDe(
      ctx.foco,
      d.periodo,
      d.positivacao
        ? `positivação dos últimos ${int(d.positivacao.meses)} meses, mesmo recorte de dias`
        : undefined,
    ),
    ...(acao ? { acao } : {}),
    surpresa: surpresaDaDependencia(d.top3.parte, a.razaoPositivacao),
    dinheiro: dinheiroDe(d.top3.fat, top.total),
    comFoco: ctx.foco.industria.length > 0 || ctx.foco.cliente.length > 0,
  };
}

export const dependencia: LenteDef = {
  id: "dependencia",
  aplicaQuando: (spec) => spec.filtros.de != null && spec.filtros.ate != null,
  executar,
};
