/**
 * Janelas das rotinas — PURO. O período padrão é "os últimos 12 meses até o último dia realizado" (o "dados até"),
 * comparado com os mesmos dias um ano antes: NUNCA mês parcial contra cheio.
 *
 *  - `de..ate` (meses): os 12 meses-calendário que terminam no mês do "dados até". É o recorte do gráfico livre (o do
 *    motor): o pedido com data posterior a hoje CONTA no mês em que cai e é avisado.
 *  - `atual` × `anterior` (datas): o REALIZADO — do dia 1 do 1º mês até o "dados até", contra o mesmo intervalo de datas
 *    um ano antes. É a base de toda variação: mesmo nº de dias nos dois lados.
 *  - `s28`: os 28 dias até o "dados até" contra os mesmos 28 dias do ano anterior.
 */
import { ymM, ymY, type Ym } from "../data/load";
import { monthLabel } from "../engine/format";
import { diasNoMes, ymDe, type Dia } from "../descobertas/tempo";
import type { JanelaDeDatas } from "./tipos";

export const MESES_DA_ROTINA = 12;
export const DIAS_DO_CURTO_PRAZO = 28;

const p2 = (n: number) => String(n).padStart(2, "0");
export const isoDe = (d: Dia) => `${d.y}-${p2(d.m)}-${p2(d.d)}`;
export const brData = (d: Dia) => `${p2(d.d)}/${p2(d.m)}/${d.y}`;
const ordinal = (d: Dia) => Date.UTC(d.y, d.m - 1, d.d) / 86_400_000;
const deOrdinal = (o: number): Dia => {
  const t = new Date(o * 86_400_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
export const somaDias = (d: Dia, n: number): Dia => deOrdinal(ordinal(d) + n);
/** Mesmo dia/mês um ano antes (29/02 vira 28/02). */
export const umAnoAntes = (d: Dia): Dia => ({
  y: d.y - 1,
  m: d.m,
  d: Math.min(d.d, diasNoMes(d.y - 1, d.m)),
});
/** Dias corridos entre duas datas, contando as duas pontas. */
export const diasEntre = (a: Dia, b: Dia) => ordinal(b) - ordinal(a) + 1;
const primeiroDoMes = (v: Ym): Dia => ({ y: ymY(v), m: ymM(v), d: 1 });

export interface Janelas {
  ultimoDia: Dia;
  hoje: Dia | null;
  /** Meses do período (12) e se o último ainda não terminou. */
  de: Ym;
  ate: Ym;
  parcial: boolean;
  /** Dia de corte do último mês (o dia do "dados até") quando parcial; senão null. */
  corte: number | null;
  /** Janela de meses em datas: do dia 1 do 1º mês até o dia 1 do mês seguinte (exclusivo). */
  meses: { de: string; ateExclusivo: string };
  /** Realizado atual e anterior (mesmos dias, um ano antes). */
  atual: JanelaDeDatas;
  anterior: JanelaDeDatas;
  s28: { atual: JanelaDeDatas; anterior: JanelaDeDatas };
  /** Dias de cada lado (iguais, exceto quando o 29/02 cai só de um lado). */
  dias: { atual: number; anterior: number };
  /** Ano do "dados até" e quantos meses dele estão FECHADOS (para a meta). */
  ano: number;
  mesesFechados: number;
  /** Textos prontos. */
  rotulos: {
    periodo: string;
    /** "Nov/2025 a 20/10/2026" */
    realizado: string;
    anterior: string;
    s28: string;
    s28Anterior: string;
    dadosAte: string;
  };
}

export function janelasDe(ultimoDia: Dia, hoje: Dia | null = null): Janelas {
  const ate = ymDe(ultimoDia);
  const de = ate - (MESES_DA_ROTINA - 1);
  const parcial = ultimoDia.d < diasNoMes(ultimoDia.y, ultimoDia.m);
  const ini = primeiroDoMes(de);
  const seguinte = primeiroDoMes(ate + 1);
  const iniAnt = umAnoAntes(ini);
  const fimAnt = umAnoAntes(ultimoDia);
  const s28De = somaDias(ultimoDia, -(DIAS_DO_CURTO_PRAZO - 1));
  const s28AntFim = umAnoAntes(ultimoDia);
  const s28AntDe = somaDias(s28AntFim, -(DIAS_DO_CURTO_PRAZO - 1));
  const mesesFechados = ultimoDia.m - 1 + (parcial ? 0 : 1);
  return {
    ultimoDia,
    hoje,
    de,
    ate,
    parcial,
    corte: parcial ? ultimoDia.d : null,
    meses: { de: isoDe(ini), ateExclusivo: isoDe(seguinte) },
    atual: { de: isoDe(ini), ate: isoDe(ultimoDia) },
    anterior: { de: isoDe(iniAnt), ate: isoDe(fimAnt) },
    s28: {
      atual: { de: isoDe(s28De), ate: isoDe(ultimoDia) },
      anterior: { de: isoDe(s28AntDe), ate: isoDe(s28AntFim) },
    },
    dias: { atual: diasEntre(ini, ultimoDia), anterior: diasEntre(iniAnt, fimAnt) },
    ano: ultimoDia.y,
    mesesFechados,
    rotulos: {
      periodo: `${monthLabel(de)} a ${monthLabel(ate)}`,
      realizado: `${monthLabel(de)} a ${brData(ultimoDia)}`,
      anterior: `${monthLabel(de - 12)} a ${brData(fimAnt)}`,
      s28: `${brData(s28De)} a ${brData(ultimoDia)}`,
      s28Anterior: `${brData(s28AntDe)} a ${brData(s28AntFim)}`,
      dadosAte: brData(ultimoDia),
    },
  };
}

/** Variação percentual de `atual` sobre `base`; null sem base (zero ou ausente): nunca inventa um percentual. */
export function variacaoPct(atual: number, base: number | null | undefined): number | null {
  if (base == null || !Number.isFinite(base) || base === 0 || !Number.isFinite(atual)) return null;
  return ((atual - base) / base) * 100;
}

/* ── Recorte do filtro global ─────────────────────────────────────────────────────────────────────────────────────── */

export interface Faixa {
  /** ISO, inclusivo. */
  de: string;
  /** ISO, exclusivo. */
  ateExclusivo: string;
}
export interface RecorteGlobal {
  /** Faixas contíguas do período principal, já cortadas no "dados até". */
  principal: Faixa[];
  /** Mesmas faixas deslocadas (anoPrincipal − anoBase) × 12 meses; vazio quando não há base. */
  base: Faixa[];
  anoPrincipal: number | null;
  anoBase: number | null;
  /** Envoltória do principal em meses (para `Filtros.de/ate`); null quando nada sobrou antes do "dados até". */
  envoltoria: { de: Ym; ate: Ym } | null;
  /** Meses a aplicar como residual — só quando a seleção tem buracos dentro da envoltória. */
  mesesResiduais?: number[];
  /** Nenhuma faixa ficou antes do "dados até". */
  vazio: boolean;
  /** Padrão "últimos 12 meses até dd/mm" (sem anos no filtro). */
  padrao: boolean;
}

const maisUmDia = (d: Dia) => somaDias(d, 1);

/**
 * Recorte do filtro global — PURO. Regras (as do V1): 2 anos = principal é o MAIOR e a base o menor; 1 ano = base é o
 * ano anterior; sem anos = últimos 12 meses até o "dados até" (base = 12 meses antes). Os meses escolhidos viram
 * faixas contíguas; a última é cortada no "dados até" e a base corta no MESMO dia um ano antes (`umAnoAntes`, 29/02 →
 * 28/02): nunca mês parcial contra cheio. Faixa inteira depois do "dados até" cai fora (e a base dela também).
 */
export function recorteDe(g: { anos?: number[]; meses?: number[] }, ultimoDia: Dia): RecorteGlobal {
  const anos = [...new Set(g.anos ?? [])].sort((a, b) => a - b);
  if (anos.length > 2) throw new Error("anos: no máximo 2");
  const meses = g.meses?.length ? new Set(g.meses) : null;
  const padrao = anos.length === 0;
  const anoPrincipal = padrao ? null : anos[anos.length - 1]!;
  const anoBase = padrao ? null : anos.length === 2 ? anos[0]! : anoPrincipal! - 1;
  const fimJanela = ymDe(ultimoDia);
  const todos: Ym[] = padrao
    ? Array.from({ length: MESES_DA_ROTINA }, (_, i) => fimJanela - (MESES_DA_ROTINA - 1) + i)
    : Array.from({ length: 12 }, (_, i) => anoPrincipal! * 12 + i);
  const escolhidos = todos.filter((v) => !meses || meses.has(ymM(v)));
  // Corridas contíguas de meses.
  const corridas: Array<[Ym, Ym]> = [];
  for (const v of escolhidos) {
    const ult = corridas[corridas.length - 1];
    if (ult && ult[1] === v - 1) ult[1] = v;
    else corridas.push([v, v]);
  }
  const deslocamento = padrao ? 12 : (anoPrincipal! - anoBase!) * 12;
  const anosDeSalto = deslocamento / 12;
  const recuar = (d: Dia) => {
    let r = d;
    for (let i = 0; i < anosDeSalto; i++) r = umAnoAntes(r);
    return r;
  };
  const limite = maisUmDia(ultimoDia);
  const principal: Faixa[] = [];
  const base: Faixa[] = [];
  for (const [a, b] of corridas) {
    const ini = primeiroDoMes(a);
    if (ordinal(ini) > ordinal(ultimoDia)) continue;
    const fim = primeiroDoMes(b + 1);
    const corta = ordinal(fim) > ordinal(limite);
    principal.push({ de: isoDe(ini), ateExclusivo: isoDe(corta ? limite : fim) });
    base.push({
      de: isoDe(primeiroDoMes(a - deslocamento)),
      ateExclusivo: isoDe(
        corta ? maisUmDia(recuar(ultimoDia)) : primeiroDoMes(b + 1 - deslocamento),
      ),
    });
  }
  const vazio = principal.length === 0;
  const dentro = corridas.filter(([a]) => ordinal(primeiroDoMes(a)) <= ordinal(ultimoDia));
  const envoltoria = vazio
    ? null
    : { de: dentro[0]![0], ate: Math.min(dentro[dentro.length - 1]![1], fimJanela) };
  const out: RecorteGlobal = {
    principal,
    base,
    anoPrincipal,
    anoBase,
    envoltoria,
    vazio,
    padrao,
  };
  if (meses && principal.length > 1) out.mesesResiduais = [...meses].sort((a, b) => a - b);
  return out;
}
