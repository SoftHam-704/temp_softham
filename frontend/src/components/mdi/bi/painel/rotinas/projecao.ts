/**
 * PROJEÇÃO DA META — PURA (zero consulta). Dois métodos, ambos medidos no lab antes de entrar (a média diária linear
 * subestima: −54% no dia 5, −22% no dia 22, porque as vendas se concentram no fim do mês — NUNCA usar média diária):
 *
 *  (1) ANO = realizado dos meses FECHADOS + mês aberto projetado + Σ (meta dos meses restantes × atingimento acumulado dos
 *      meses fechados). A sazonalidade vem da meta mensal da indústria. Mesma população de `calcularMetas` (indústrias ativas
 *      com meta; realizado = P e F; "vendido sem meta" fica de fora).
 *  (2) MÊS ABERTO = realizado até o dia D ÷ mediana da fração já vendida até o dia D nos 12 meses fechados anteriores; a
 *      faixa de incerteza é o mínimo e o máximo dessas frações. Só projeta a partir do dia 15 e com ≥ 6 meses de perfil; antes
 *      disso só aritmética (falta para a meta, por dia útil restante — segunda a sexta, descontados os feriados nacionais:
 *      a régua única da casa, `./diasUteis`, D-PF-02).
 *
 * Projeção é ESTIMATIVA, nunca fato: o texto diz a base e o método, e o número que sai vem só destas contas.
 */
import { ymM, ymY, type Ym } from "../data/load";
import { brl, monthName, pct } from "../engine/format";
import { diasNoMes } from "../descobertas/tempo";
import type { ResultadoDeMetas } from "./calculos";
import { diasUteisDepoisDe, REGUA_CURTA } from "./diasUteis";
import type { LinhaDiaria } from "./projecao.serie";

/** Antes deste dia do mês o perfil ainda não separa o ritmo da concentração do fim do mês: só aritmética. */
export const DIA_MINIMO_DA_PROJECAO = 15;
/** Meses fechados anteriores que formam o perfil, e o mínimo deles (com dado) para projetar. */
export const MESES_DE_PERFIL = 12;
export const PERFIL_MINIMO = 6;

const arred2 = (v: number) => Math.round(v * 100) / 100;

/* ── Perfil do mês ────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Faturamento ACUMULADO ao fim de cada dia (índice 0 = dia 1) de cada mês presente nas linhas diárias. */
export function acumuladosPorMes(linhas: readonly LinhaDiaria[]): Map<Ym, number[]> {
  const out = new Map<Ym, number[]>();
  for (const l of linhas) {
    const n = diasNoMes(ymY(l.ym), ymM(l.ym));
    if (!Number.isInteger(l.dia) || l.dia < 1 || l.dia > n) continue;
    const v = out.get(l.ym) ?? Array<number>(n).fill(0);
    v[l.dia - 1] = (v[l.dia - 1] ?? 0) + l.valor;
    out.set(l.ym, v);
  }
  for (const v of out.values())
    for (let i = 1; i < v.length; i++) v[i] = (v[i] ?? 0) + (v[i - 1] ?? 0);
  return out;
}

/**
 * Fração do mês já vendida até o dia `dia`, em cada um dos 12 meses fechados antes de `aberto`. Mês sem venda no recorte
 * (antes da carga da view) ou sem venda até o dia D não entra: sem base, nunca zero inventado.
 */
export function fracoesDoPerfil(
  acum: ReadonlyMap<Ym, number[]>,
  aberto: Ym,
  dia: number,
): number[] {
  const out: number[] = [];
  for (let k = aberto - MESES_DE_PERFIL; k < aberto; k++) {
    const v = acum.get(k);
    if (!v?.length) continue;
    const total = v[v.length - 1]!;
    const ate = v[Math.min(dia, v.length) - 1]!;
    if (total > 0 && ate > 0) out.push(ate / total);
  }
  return out;
}

export function mediana(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/* ── Mês aberto ───────────────────────────────────────────────────────────────────────────────────────────────────── */

export type ProjecaoDoMes =
  | {
      tipo: "projetada";
      dia: number;
      realizado: number;
      central: number;
      min: number;
      max: number;
      /** Mediana e extremos das frações do perfil (0..1) e quantos meses o formam. */
      fracao: { mediana: number; min: number; max: number };
      nPerfil: number;
      /** Meta do mês (null/0 = sem meta: só a projeção em R$). */
      meta: number | null;
    }
  | {
      tipo: "aritmetica";
      motivo: "antes_do_dia_15" | "perfil_curto";
      dia: number;
      realizado: number;
      meta: number | null;
      /** Falta para a meta do mês (0 = atingida); null sem meta. */
      falta: number | null;
      diasUteis: number;
      /** Falta ÷ dias úteis restantes; null sem meta, meta atingida ou sem dia útil. */
      porDiaUtil: number | null;
      nPerfil: number;
    };

export function projetarMes(o: {
  ano: number;
  mes: number;
  dia: number;
  realizado: number;
  fracoes: readonly number[];
  meta: number | null;
}): ProjecaoDoMes {
  const meta = o.meta != null && o.meta > 0 ? o.meta : null;
  const n = o.fracoes.length;
  if (o.dia >= DIA_MINIMO_DA_PROJECAO && n >= PERFIL_MINIMO) {
    const mn = Math.min(...o.fracoes);
    const mx = Math.max(...o.fracoes);
    return {
      tipo: "projetada",
      dia: o.dia,
      realizado: o.realizado,
      central: arred2(o.realizado / mediana(o.fracoes)),
      // Fração maior = mês já "mais vendido" no dia D = fechamento menor; a menor fração dá o teto.
      min: arred2(o.realizado / mx),
      max: arred2(o.realizado / mn),
      fracao: { mediana: mediana(o.fracoes), min: mn, max: mx },
      nPerfil: n,
      meta,
    };
  }
  /* Dias úteis DEPOIS do "dados até" (esse dia já está consumido na venda), na régua única da casa. */
  const diasUteis = diasUteisDepoisDe(o.ano, o.mes, o.dia);
  const falta = meta == null ? null : arred2(Math.max(0, meta - o.realizado));
  return {
    tipo: "aritmetica",
    motivo: o.dia < DIA_MINIMO_DA_PROJECAO ? "antes_do_dia_15" : "perfil_curto",
    dia: o.dia,
    realizado: o.realizado,
    meta,
    falta,
    diasUteis,
    porDiaUtil: falta != null && falta > 0 && diasUteis > 0 ? arred2(falta / diasUteis) : null,
    nPerfil: n,
  };
}

/* ── Ano ──────────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ProjecaoDoAno {
  /** Projeção do ano em R$ e % da meta do ano (null sem meta). */
  projecao: number;
  pctDaMeta: number | null;
  metaAno: number;
  /** Atingimento acumulado dos meses fechados (%), o que se mantém nos meses restantes. */
  atingimento: number;
  fechados: number;
  realizadoFechados: number;
  /** Mês aberto (1..12) e o valor com que ele entra na conta; "projetado" = central do perfil do mês. */
  mesAberto: number | null;
  valorDoAberto: number;
  abertoComo: "projetado" | "meta_x_atingimento" | null;
  /** Meses restantes (depois do aberto) e Σ(meta × atingimento) deles. */
  primeiroRestante: number | null;
  metaRestante: number;
  restanteProjetado: number;
}

export function projetarAno(
  m: ResultadoDeMetas,
  o: {
    fechados: number;
    mesAberto: number | null;
    /** Central do mês aberto quando ele pôde ser projetado. */
    centralDoAberto: number | null;
    /** O que já se vendeu no mês aberto (piso do valor dele). */
    realizadoDoAberto: number;
  },
): ProjecaoDoAno | null {
  if (o.fechados < 1 || o.fechados >= 12 || m.totais.pct == null) return null;
  const ating = m.totais.pct / 100;
  const meta = (mes: number) => m.porMes[mes - 1]?.meta ?? 0;
  let valorDoAberto = 0;
  let abertoComo: ProjecaoDoAno["abertoComo"] = null;
  if (o.mesAberto != null) {
    if (o.centralDoAberto != null) {
      valorDoAberto = o.centralDoAberto;
      abertoComo = "projetado";
    } else {
      valorDoAberto = arred2(Math.max(o.realizadoDoAberto, meta(o.mesAberto) * ating));
      abertoComo = "meta_x_atingimento";
    }
  }
  const primeiro = (o.mesAberto ?? o.fechados) + 1;
  let metaRestante = 0;
  for (let mes = primeiro; mes <= 12; mes++) metaRestante += meta(mes);
  metaRestante = arred2(metaRestante);
  const restanteProjetado = arred2(metaRestante * ating);
  const projecao = arred2(m.totais.realizadoFechados + valorDoAberto + restanteProjetado);
  return {
    projecao,
    pctDaMeta: m.totais.metaAno > 0 ? (projecao / m.totais.metaAno) * 100 : null,
    metaAno: m.totais.metaAno,
    atingimento: m.totais.pct,
    fechados: o.fechados,
    realizadoFechados: m.totais.realizadoFechados,
    mesAberto: o.mesAberto,
    valorDoAberto,
    abertoComo,
    primeiroRestante: primeiro <= 12 ? primeiro : null,
    metaRestante,
    restanteProjetado,
  };
}

/**
 * Acumulado projetado mês a mês (índice 0 = Jan), para o trecho tracejado do cartão "Acumulado do ano": âncora no
 * acumulado REALIZADO do último mês fechado e, daí em diante, o mês aberto (como entrou na conta do ano) e a meta dos
 * restantes × atingimento. Antes da âncora e sem projeção, null.
 */
export function trajetoriaDoAno(m: ResultadoDeMetas, a: ProjecaoDoAno): (number | null)[] {
  const out: (number | null)[] = Array<number | null>(12).fill(null);
  let ac = a.realizadoFechados;
  out[a.fechados - 1] = arred2(ac);
  for (let mes = a.fechados + 1; mes <= 12; mes++) {
    ac +=
      mes === a.mesAberto
        ? a.valorDoAberto
        : (m.porMes[mes - 1]?.meta ?? 0) * (a.atingimento / 100);
    out[mes - 1] = arred2(ac);
  }
  return out;
}

/* ── Orquestração pura ────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ProjecaoDaMeta {
  /** O ano já terminou (ou o do filtro é passado): não há o que projetar. */
  encerrado: boolean;
  mes: ProjecaoDoMes | null;
  ano: ProjecaoDoAno | null;
  trajetoria: (number | null)[] | null;
  /** Mês aberto (1..12) quando há um. */
  mesAberto: number | null;
}

/**
 * Junta o perfil (linhas diárias; `null` = a fonte não tem a série diária), o mês aberto e o ano. `mesAberto` = o mês
 * do "dados até" quando ele ainda não terminou; `fechados` = quantos meses do ano já fecharam (calcularMetas).
 */
export function projetarMeta(o: {
  m: ResultadoDeMetas;
  ano: number;
  fechados: number;
  mesAberto: number | null;
  /** Dia do "dados até" (dia do mês aberto). */
  dia: number;
  linhas: readonly LinhaDiaria[] | null;
}): ProjecaoDaMeta {
  if (o.fechados >= 12)
    return { encerrado: true, mes: null, ano: null, trajetoria: null, mesAberto: null };
  let mes: ProjecaoDoMes | null = null;
  let realizadoDoAberto = 0;
  if (o.mesAberto != null) {
    const aberto: Ym = o.ano * 12 + o.mesAberto - 1;
    const acum = o.linhas ? acumuladosPorMes(o.linhas) : new Map<Ym, number[]>();
    // Sem a série diária (dublê/fonte sem ela), o realizado do mês é o de `calcularMetas` e não há perfil.
    realizadoDoAberto = o.linhas
      ? (acum.get(aberto)?.[o.dia - 1] ?? 0)
      : (o.m.porMes[o.mesAberto - 1]?.realizado ?? 0);
    mes = projetarMes({
      ano: o.ano,
      mes: o.mesAberto,
      dia: o.dia,
      realizado: arred2(realizadoDoAberto),
      fracoes: fracoesDoPerfil(acum, aberto, o.dia),
      meta: o.m.porMes[o.mesAberto - 1]?.meta ?? null,
    });
  }
  const ano = projetarAno(o.m, {
    fechados: o.fechados,
    mesAberto: o.mesAberto,
    centralDoAberto: mes?.tipo === "projetada" ? mes.central : null,
    realizadoDoAberto,
  });
  return {
    encerrado: false,
    mes,
    ano,
    trajetoria: ano ? trajetoriaDoAno(o.m, ano) : null,
    mesAberto: o.mesAberto,
  };
}

/* ── Texto: só o que as contas acima devolveram ───────────────────────────────────────────────────────────────────── */

const nomesDe = (a: number, b: number) =>
  a === b ? monthName(a)! : `${monthName(a)}–${monthName(b)}`;
const p1 = (v: number) => pct(v, false);

/** "Jan–Set" para os meses fechados (um só mês: "Jan"). */
export const mesesFechadosTxt = (n: number) => nomesDe(1, n);

/** As frases do cartão de projeção. os números todos saem de `p`. */
export function leituraDaProjecao(p: ProjecaoDaMeta, o: { ano: number }): string[] {
  if (p.encerrado)
    return [
      `O ano de ${o.ano} já terminou: não há o que projetar (a tabela e os gráficos mostram o realizado).`,
    ];
  const f: string[] = [];
  const a = p.ano;
  if (a) {
    const ate = mesesFechadosTxt(a.fechados);
    f.push(
      `Projeção do ano: ${brl(a.projecao)}${a.pctDaMeta != null ? `, ${p1(a.pctDaMeta)} da meta do ano (${brl(a.metaAno)})` : ""}, mantido o atingimento de ${ate} (${p1(a.atingimento)}).`,
    );
    const partes = [`realizado de ${ate} ${brl(a.realizadoFechados)}`];
    if (a.mesAberto != null)
      partes.push(
        a.abertoComo === "projetado"
          ? `${monthName(a.mesAberto)} (aberto) projetado em ${brl(a.valorDoAberto)}`
          : `${monthName(a.mesAberto)} (aberto) estimado em ${brl(a.valorDoAberto)}, o maior entre o já vendido e a meta × atingimento`,
      );
    if (a.primeiroRestante != null)
      partes.push(
        `meta de ${nomesDe(a.primeiroRestante, 12)} ${brl(a.metaRestante)} × ${p1(a.atingimento)} = ${brl(a.restanteProjetado)}`,
      );
    f.push(`Conta: ${partes.join(" + ")}.`);
  } else {
    f.push(
      `Ainda não há mês fechado em ${o.ano}: sem atingimento para projetar o ano (só o mês aberto, abaixo).`,
    );
  }
  const m = p.mes;
  if (m && p.mesAberto != null) {
    const nome = monthName(p.mesAberto);
    if (m.tipo === "projetada") {
      f.push(
        `Mês aberto (${nome}, até o dia ${m.dia}): fecharia entre ${brl(m.min)} e ${brl(m.max)} (central ${brl(m.central)})${m.meta != null ? `; meta do mês ${brl(m.meta)}, central em ${p1((m.central / m.meta) * 100)} dela` : "; o mês não tem meta, só a projeção em R$"}.`,
      );
      f.push(
        `Base: ${brl(m.realizado)} vendidos até o dia ${m.dia} ÷ a fração do mês já vendida nesse dia em ${m.nPerfil} meses fechados (mediana ${p1(m.fracao.mediana * 100)}, de ${p1(m.fracao.min * 100)} a ${p1(m.fracao.max * 100)}). A faixa vai do menor ao maior desses perfis.`,
      );
    } else {
      f.push(
        m.motivo === "antes_do_dia_15"
          ? `Mês aberto (${nome}, até o dia ${m.dia}): antes do dia ${DIA_MINIMO_DA_PROJECAO} não projeto o fechamento, porque as vendas se concentram no fim do mês e a média diária subestima.`
          : `Mês aberto (${nome}, até o dia ${m.dia}): ${m.nPerfil ? `o perfil dos meses anteriores tem só ${m.nPerfil} ${m.nPerfil === 1 ? "mês" : "meses"} com venda (mínimo ${PERFIL_MINIMO})` : "não há histórico diário dos meses anteriores para o perfil"}, então não projeto o fechamento.`,
      );
      if (m.meta == null)
        f.push(
          `${m.realizado ? `Vendido até o dia ${m.dia}: ${brl(m.realizado)}. ` : ""}O mês não tem meta.`,
        );
      else if (m.falta === 0)
        f.push(`A meta do mês (${brl(m.meta)}) já foi atingida: ${brl(m.realizado)} vendidos.`);
      else
        f.push(
          `Faltam ${brl(m.falta!)} para a meta do mês (${brl(m.meta)})${m.porDiaUtil != null ? `; ${brl(m.porDiaUtil)} por dia útil restante (${m.diasUteis} dias úteis, ${REGUA_CURTA})` : `; não restam dias úteis neste mês (${REGUA_CURTA})`}.`,
        );
    }
  }
  return f;
}
