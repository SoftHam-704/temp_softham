/**
 * CAMPANHAS — regras puras (sem banco). Porte do V1 (`RepOne/backend/src/modules/campaigns/campaigns.controller.ts` e
 * `src/modules/campanhas/pages/CampanhasPage.tsx`), com o Rito (ver `corpus/referencia/modulo-campanhas.md`):
 *  - dias úteis = a RÉGUA ÚNICA da casa (seg–sex menos feriado nacional, D-PF-02). O V1 contava seg–sáb sem feriado;
 *  - a meta é calculada SÓ no servidor, na gravação (o V1 gravava o `simulation_data` que o navegador mandava — qualquer
 *    meta entrava — e a verba sugerida de 2% era conta do navegador);
 *  - data com ano fora de 2000–2100 é recusada em TODA porta (o caso do "ano 6" da DAMAREP, guarda que o V1 já tinha).
 */
import { ehDiaUtil } from "../../shared/diasUteis";
import { ErroDeEntrada } from "../../shared/entrada";

export const TIPOS_CAMPANHA = [
  "CRESCIMENTO",
  "MIX",
  "POSITIVACAO",
  "VOLUME",
] as const;
export type TipoCampanha = (typeof TIPOS_CAMPANHA)[number];

/** As 4 situações que a tela do V1 oferece. `PLANEJAMENTO` só aparecia numa consulta do V1, nunca na tela: não entra. */
export const STATUS_CAMPANHA = [
  "SIMULACAO",
  "ATIVA",
  "CONCLUIDA",
  "CANCELADA",
] as const;
export type StatusCampanha = (typeof STATUS_CAMPANHA)[number];

/** Janela de histórico (rótulo do V1 → dias corridos para trás). */
export const JANELAS_HISTORICO: Record<string, number> = {
  BIMESTRAL: 60,
  TRIMESTRAL: 90,
  SEMESTRAL: 180,
  ANUAL: 365,
};

/** Verba sugerida na simulação: 2% da meta em R$ (o padrão que a tela do V1 preenchia). Só SUGESTÃO; o REP digita a sua. */
export const VERBA_SUGERIDA_PCT = 2;

const ANO_MIN = 2000;
const ANO_MAX = 2100;

const isoDe = (d: Date): string => d.toISOString().slice(0, 10);

/** `AAAA-MM-DD` real com ano 2000–2100, ou null. */
export function dataSa(valor: unknown): string | null {
  if (valor === null || valor === undefined || valor === "") return null;
  const s = String(valor).slice(0, 10);
  const d = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime())) return null;
  if (isoDe(d) !== s) return null;
  const ano = d.getUTCFullYear();
  return ano < ANO_MIN || ano > ANO_MAX ? null : s;
}

/** A 1ª mensagem de problema nos pares de datas (opcionais em par), ou null. Mesma frase do V1. */
export function conferirDatas(
  pares: { rotulo: string; ini: unknown; fim: unknown }[],
): string | null {
  for (const { rotulo, ini, fim } of pares) {
    if (!ini && !fim) continue;
    const dI = dataSa(ini);
    const dF = dataSa(fim);
    if (ini && !dI)
      return `Data de início ${rotulo} inválida ("${String(ini)}"). Confira o ano — precisa estar entre ${ANO_MIN} e ${ANO_MAX}.`;
    if (fim && !dF)
      return `Data de término ${rotulo} inválida ("${String(fim)}"). Confira o ano — precisa estar entre ${ANO_MIN} e ${ANO_MAX}.`;
    if (!ini || !fim)
      return `Informe o início e o término ${rotulo} (os dois, ou nenhum).`;
    if (dI && dF && dF < dI)
      return `O término ${rotulo} (${dF}) é anterior ao início (${dI}).`;
  }
  return null;
}

/** Dias úteis de `ini` a `fim`, os DOIS inclusive, pela régua da casa. Intervalo invertido = 0. */
export function diasUteisEntre(ini: string, fim: string): number {
  let n = 0;
  const d = new Date(`${ini}T00:00:00Z`);
  const f = new Date(`${fim}T00:00:00Z`);
  while (d <= f) {
    if (ehDiaUtil(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())) n++;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return n;
}

/** A janela de histórico padrão (sem datas digitadas): de `hoje − N dias` até `hoje` (o V1 abria com 3 meses até hoje). */
export function janelaPadrao(
  tipoPeriodo: string,
  hoje: string,
): { ini: string; fim: string } {
  const dias = JANELAS_HISTORICO[tipoPeriodo] ?? JANELAS_HISTORICO.TRIMESTRAL!;
  const d = new Date(`${hoje}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return { ini: isoDe(d), fim: hoje };
}

const centavos = (v: number): number => Math.round(v * 100) / 100;

export interface Base {
  dias: number;
  valor: number;
  qtd: number;
}
export interface Projecao {
  base: Base & { mediaDiariaValor: number; mediaDiariaQtd: number };
  campanha: {
    dias: number;
    crescimentoPct: number;
    metaDiariaValor: number;
    metaDiariaQtd: number;
    metaValor: number;
    metaQtd: number;
    verbaSugerida: number;
  };
  alertas: string[];
}

/**
 * A conta da simulação (V1 `simulateCampaignHandler`): média diária da base × (1 + crescimento) × dias úteis da campanha.
 * Base sem venda NÃO volta como zero calado: vem com o alerta do V1 (o caso ADEMIR × MARVINI da DAMAREP).
 */
export function projetar(
  base: Base,
  campDias: number,
  crescimentoPct: number,
): Projecao {
  const fator = 1 + crescimentoPct / 100;
  const mdV = base.dias > 0 ? base.valor / base.dias : 0;
  const mdQ = base.dias > 0 ? base.qtd / base.dias : 0;
  const alertas: string[] = [];
  if (base.valor <= 0 && base.qtd <= 0)
    alertas.push(
      "Não há histórico de compra deste cliente com esta indústria no período escolhido. A meta fica zerada porque não existe base para projetar — confira a indústria, o cliente ou amplie a janela de histórico.",
    );
  if (base.dias <= 0)
    alertas.push("A janela de histórico não tem dias úteis. Confira as datas.");
  if (campDias <= 0)
    alertas.push(
      "A campanha não tem dias úteis entre início e término. Confira as datas.",
    );
  const metaValor = centavos(mdV * fator * campDias);
  return {
    base: {
      ...base,
      valor: centavos(base.valor),
      mediaDiariaValor: centavos(mdV),
      mediaDiariaQtd: Math.round(mdQ * 100) / 100,
    },
    campanha: {
      dias: campDias,
      crescimentoPct,
      metaDiariaValor: centavos(mdV * fator),
      metaDiariaQtd: Math.round(mdQ * fator * 100) / 100,
      metaValor,
      // unidade não se fraciona: o V1 gravava 1.704,3 unidades de meta
      metaQtd: Math.round(mdQ * fator * campDias),
      verbaSugerida: centavos((metaValor * VERBA_SUGERIDA_PCT) / 100),
    },
    alertas,
  };
}

/**
 * Ritmo da campanha (V1 `autoProgressHandler`): % atingido (teto 100) contra % do prazo corrido; ATRASADA quando já correu
 * mais de 15% do prazo e o atingido está abaixo de 75% do corrido. Sem reporte de sell-out não se julga ritmo.
 */
export function avaliarRitmo(a: {
  realizado: number;
  meta: number;
  ini: string;
  fim: string;
  hoje: string;
  semReporte: boolean;
}): { progressoPct: number; prazoPct: number; atrasada: boolean } {
  const progressoPct =
    a.meta > 0 ? Math.min(100, (a.realizado / a.meta) * 100) : 0;
  const t0 = Date.parse(`${a.ini}T00:00:00Z`);
  const t1 = Date.parse(`${a.fim}T00:00:00Z`);
  const agora = Date.parse(`${a.hoje}T00:00:00Z`);
  const total = t1 - t0;
  const prazoPct =
    total > 0 ? Math.min(100, (Math.max(0, agora - t0) / total) * 100) : 0;
  const atrasada =
    !a.semReporte && prazoPct > 15 && progressoPct < prazoPct * 0.75;
  return {
    progressoPct: Math.round(progressoPct * 10) / 10,
    prazoPct: Math.round(prazoPct * 10) / 10,
    atrasada,
  };
}

/** Percentual pt-BR (`15,00` / `15.5` / 15) → número com até 2 casas, 0–999,99. */
export function lerPercentual(bruto: unknown, rotulo: string): number {
  let s = String(bruto ?? "").trim();
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s))
    throw new ErroDeEntrada(
      `${rotulo}: informe um percentual entre 0 e 999,99.`,
    );
  return Number(s);
}

/** Dinheiro pt-BR (`1.234,56`) → número com 2 casas, >= 0. */
export function lerDinheiro(bruto: unknown, rotulo: string): number {
  if (typeof bruto === "number" && Number.isFinite(bruto) && bruto >= 0)
    return centavos(bruto);
  let s = String(bruto ?? "").trim();
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(s))
    throw new ErroDeEntrada(`${rotulo}: informe um valor em reais.`);
  return Number(s);
}

/** Inteiro >= 0 (milhar com ponto aceito). */
export function lerInteiro(bruto: unknown, rotulo: string): number {
  const s = String(bruto ?? "")
    .trim()
    .replace(/\./g, "");
  if (!/^\d{1,9}$/.test(s))
    throw new ErroDeEntrada(`${rotulo}: informe um número inteiro.`);
  return Number(s);
}

/** MIX só existe em sell-in (o sell-out é agregado, sem família — decisão D3 do V1). */
export const baseDeApuracao = (
  tipo: string,
  pedida: unknown,
): "SELL_IN" | "SELL_OUT" =>
  tipo === "MIX" ? "SELL_IN" : pedida === "SELL_OUT" ? "SELL_OUT" : "SELL_IN";

/** A meta que vale para o tipo: CRESCIMENTO mede R$; os outros medem quantidade (unidades, meses, famílias). */
export const metaDoTipo = (
  tipo: string,
  metaValor: number,
  metaQtd: number,
): number => (tipo === "CRESCIMENTO" ? metaValor : metaQtd);
