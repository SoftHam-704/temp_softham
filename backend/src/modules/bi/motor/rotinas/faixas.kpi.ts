/**
 * A FAIXA de um KPI — PURA. Junta o contrato de `faixas.ts` ao que o KPI mostra: escopo (quando a faixa se aplica ao
 * filtro global), calibração com a série real e o texto que a casca desenha (`kpi.faixa`). Indicador SEM faixa
 * (`SEM_FAIXA`: ticket médio, nº de clientes) nunca passa por aqui: nenhuma cor de faixa é inventada para eles.
 */
import type { FaixaDoKpi } from "../engine/types";
import {
  FAIXAS,
  calibrar,
  corDaFaixa,
  detalheDaFaixa,
  textoDaFaixa,
  type FaixaSemCalibracao,
} from "./faixas";
import type { IndicadorComSerie } from "./faixas.serie";
import type { Escopo } from "./escopo";

export type EscopoDaFaixa = { aplica: true } | { aplica: false; motivo: string };

/**
 * Atingimento (R4): a meta é por indústria e por mês, então só o filtro de indústria cabe na série; cliente, vendedor, UF,
 * rede, linha e meses deixam o KPI sem faixa (e o aviso diz por quê). Ano escolhido vale: os cortes são do indicador.
 */
const MOTIVO_ATINGIMENTO =
  "Sem faixa de cor: ela só acompanha o filtro de indústria; cliente, vendedor, UF, rede, linha e meses não se aplicam (a meta é por indústria e por mês).";
/** Variação 12m × 12m: dimensões acompanham a série; período no filtro troca a janela de 12 meses e tira a faixa. */
const MOTIVO_VARIACAO =
  "Sem faixa de cor: ela mede a variação de 12 meses contra os 12 anteriores, e o período escolhido troca essa janela.";

export function escopoDaFaixa(indicador: IndicadorComSerie, esc: Escopo): EscopoDaFaixa {
  const suspensa = FAIXAS[indicador].suspensa;
  if (suspensa) return { aplica: false, motivo: suspensa.motivo };
  // % de inativos: a carteira é de janela FIXA (dias de inatividade e meses da base, em `pisos.ts`); o período do filtro não a toca e todas as dimensões acompanham a série.
  if (indicador === "pct_inativos") return { aplica: true };
  const f = esc.filtro;
  if (indicador === "atingimento_meta") {
    const fora = (["cliente", "vendedor", "uf", "rede", "linha", "meses"] as const).some(
      (k) => f[k]?.length,
    );
    return fora ? { aplica: false, motivo: MOTIVO_ATINGIMENTO } : { aplica: true };
  }
  return esc.comPeriodo ? { aplica: false, motivo: MOTIVO_VARIACAO } : { aplica: true };
}

/** O que o usuário lê na tela (1 casa decimal): a cor segue o número exibido, nunca o que ele não vê. */
const uma = (v: number) => Math.round(v * 10) / 10;

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Calibra a faixa do indicador com a série dos últimos fechamentos e colore o valor. Sem valor (sem base de comparação)
 * não há faixa: neutro por omissão, nunca verde.
 */
export function faixaDoKpi(
  indicador: IndicadorComSerie,
  valor: number | null | undefined,
  serie: readonly number[],
  base: FaixaSemCalibracao = FAIXAS[indicador],
): FaixaDoKpi | undefined {
  if (valor == null || !Number.isFinite(valor)) return undefined;
  if (base.suspensa) return undefined;
  const s = serie.map(uma);
  const faixa = calibrar(s, base);
  return {
    cor: corDaFaixa(uma(valor), faixa),
    texto: textoDaFaixa(faixa),
    provisoria: faixa.provisoria,
    detalhe: faixa.explicacao,
    // diagnóstico interno (justificativa + calibração, inclusive "inalcançável"): nunca renderizado ao usuário
    diagnostico: `${faixa.justificativa} ${cap(detalheDaFaixa(faixa, s))}.`,
  };
}
