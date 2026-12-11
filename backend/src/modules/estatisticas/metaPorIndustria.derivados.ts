/**
 * Mapa por Indústria CONTRA A META — as contas (E4, 21/11/2026; D-M-03). PURO: sem banco, sem relógio.
 *
 * "Como cada indústria está contra a meta?" Nada aqui é conta nova: a meta × realizado é o `calcularMetas` da aba Metas do
 * BI e a projeção é o `projetarMeta` do BI (perfil dos 12 meses fechados; `bi/motor/rotinas/{calculos,projecao}.ts`),
 * chamados UMA vez por indústria e uma vez para o total. Mesma entrada, mesmo número da aba Metas. O que é daqui:
 *   · a MONTAGEM das linhas (mês ou ano, as 3 métricas do vendido, indústria sem meta marcada, ordenação);
 *   · o sinal de cada indústria e as frases. A tela só mostra.
 *
 * A DEFINIÇÃO DE META É A DA CASA (F5 P-3, a mesma da home e da aba Metas): só indústrias ATIVAS com meta no ano; ano = os
 * meses FECHADOS até o "dados até" (não divide jan–out pela meta dos 12 meses); mês = o mês inteiro. A meta é sempre em R$:
 * em Peças e Pedidos o vendido muda de unidade e a barra continua em valores (a tela põe o selo "Em valores").
 *
 * 🔴 PROJEÇÃO: NÃO é linear. O plano falava em "projeção linear do ritmo", mas o BI MEDIU no lab que a média diária subestima
 * (−54% no dia 5, −22% no dia 22: as vendas se concentram no fim do mês) e a aba Metas usa o PERFIL do mês (vendido até o dia
 * D ÷ mediana da fração já vendida até esse dia nos 12 meses fechados anteriores, faixa do mínimo ao máximo). Um mapa que
 * mostrasse outro número que a aba Metas contrariaria "mesmo número na tela"; por isso a conta é a do BI, com a ressalva
 * dele: antes do dia 15 não se projeta (só aritmética: falta ÷ dias úteis restantes, seg–sex, descontados os feriados
 * nacionais — a régua única `bi/motor/rotinas/diasUteis.ts`, a mesma da aba Metas e da IRIS).
 */
import { calcularMetas } from "../bi/motor/rotinas/calculos";
import { diasUteisDepoisDe } from "../bi/motor/rotinas/diasUteis";
import {
  mesesFechadosTxt,
  projetarMeta,
  type ProjecaoDaMeta,
} from "../bi/motor/rotinas/projecao";
import type { LinhaDiaria } from "../bi/motor/rotinas/projecao.serie";
import type { DadosDeMetas } from "../bi/motor/rotinas/tipos";
import { brl, pct } from "../bi/motor/engine/format";
import { mesesFechadosDoAno } from "../../shared/mesesFechados";

const MES_POR_EXTENSO = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const monthName = (m: number) => MES_POR_EXTENSO[m - 1]!;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const arred2 = (v: number) => Math.round(v * 100) / 100;
const p1 = (v: number) => pct(v, false);

/** Venda de uma indústria num mês (as 3 métricas), vinda do cubo de Vendas. */
export interface VendaDoMes {
  industriaId: number;
  mes: number;
  valores: number;
  pecas: number;
  pedidos: number;
}
/** A indústria como o cadastro a conhece. */
export interface IndustriaCadastro {
  id: number;
  /** Nome reduzido (o que circula em pedidos e na IRIS). */
  nome: string;
  ativa: boolean;
}
/** Meta de uma indústria num mês (R$), de `ind_metas`. */
export interface MetaDoMes {
  industriaId: number;
  mes: number;
  meta: number;
}

export interface EntradaMetaPorIndustria {
  ano: number;
  /** 1..12 = a meta do mês; null = o ano (meses fechados). */
  mes: number | null;
  /** Última data de venda P/F (AAAA-MM-DD) — o "dados até". */
  dadosAte: string | null;
  industrias: IndustriaCadastro[];
  metas: MetaDoMes[];
  vendas: VendaDoMes[];
  /** Faturamento por (indústria, mês, dia) do perfil + mês aberto; null = não lido (sem projeção). */
  diarias: Array<LinhaDiaria & { industriaId: number }> | null;
}

export type SinalDaMeta =
  | "bateu"
  | "no-ritmo"
  | "pode-bater"
  | "abaixo"
  | "nao-bateu"
  | "cedo"
  | "sem-meta";

export interface VendidoPorMetrica {
  valores: number;
  pecas: number;
  pedidos: number;
}
export interface ProjecaoDaLinha {
  /** `mes` = fechamento do mês aberto; `ano` = fechamento do ano. */
  tipo: "mes" | "ano";
  central: number;
  /** Faixa do perfil (só no mês). */
  min: number | null;
  max: number | null;
  /** Projeção ÷ meta do período projetado (%). */
  pctDaMeta: number | null;
}
export interface LinhaMetaIndustria {
  id: number | null;
  nome: string;
  /** Meta do período mostrado, em R$ (mês: a do mês; ano: a dos meses fechados). null = sem meta. */
  meta: number | null;
  /** O vendido no MESMO período, nas três métricas. */
  vendido: VendidoPorMetrica;
  /** % atingido (valores ÷ meta); null sem meta ou sem meta no período. */
  pct: number | null;
  /** Quanto falta para a meta do período (0 = já bateu); null sem meta. */
  falta: number | null;
  /** Só no mês aberto: falta ÷ dias úteis restantes (seg–sex, sem feriado nacional) e quantos são. */
  porDiaUtil: number | null;
  diasUteis: number | null;
  projecao: ProjecaoDaLinha | null;
  /** Só no ano: a meta do ano inteiro (12 meses). */
  metaAno: number | null;
  sinal: SinalDaMeta;
  /** Frase curta da linha, pronta (a tela só mostra). */
  leitura: string;
}
export interface TotalMeta extends Omit<LinhaMetaIndustria, "id" | "nome"> {
  /** Indústrias que entram no total (ativas com meta). */
  industrias: number;
}

export interface MetaPorIndustriaPronta {
  ano: number;
  modo: "mes" | "ano";
  mes: number | null;
  /** "Novembro de 2026" ou "Jan–Out de 2026". */
  rotuloDoPeriodo: string;
  dadosAte: string | null;
  /** Mês ainda aberto no "dados até" (1..12) e dos meses fechados do ano. */
  mesAberto: number | null;
  mesesFechados: number;
  /** O período mostrado é o mês aberto (ou o ano corrente com mês aberto): há projeção a mostrar. */
  parcial: boolean;
  frase: string;
  /** Uma explicação curta de como ler a projeção (não é promessa). */
  comoLerProjecao: string;
  total: TotalMeta | null;
  linhas: LinhaMetaIndustria[];
  /** Indústrias ATIVAS que venderam no período e não têm meta no ano (aparecem, marcadas). */
  semMeta: LinhaMetaIndustria[];
  /** Meta do ano de indústrias INATIVAS (fora do atingimento), como a aba Metas avisa. */
  inativasComMeta: { industrias: number; valor: number };
  /** Notas de honestidade (período sem meta, ano sem mês fechado…). */
  notas: string[];
}

const zeroVendido = (): VendidoPorMetrica => ({
  valores: 0,
  pecas: 0,
  pedidos: 0,
});

/** Último dia (inclusive) de um mês. */
const ultimoDiaDoMes = (ano: number, mes: number) =>
  new Date(Date.UTC(ano, mes, 0)).getUTCDate();

const dataBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function sinalDoMes(
  pctV: number | null,
  proj: ProjecaoDaMeta | null,
  meta: number | null,
  aberto: boolean,
): SinalDaMeta {
  if (meta == null || meta <= 0) return "sem-meta";
  if (pctV != null && pctV >= 100) return "bateu";
  if (!aberto) return "nao-bateu";
  const m = proj?.mes;
  if (m?.tipo === "projetada") {
    if (m.central >= meta) return "no-ritmo";
    if (m.max >= meta) return "pode-bater";
    return "abaixo";
  }
  return "cedo";
}

function leituraDoMes(
  nomeMes: string,
  l: Pick<
    LinhaMetaIndustria,
    | "meta"
    | "vendido"
    | "pct"
    | "falta"
    | "porDiaUtil"
    | "diasUteis"
    | "projecao"
  >,
  sinal: SinalDaMeta,
  /** O motivo do "sem meta" já escrito (ano, mês ou mês fechado): quem chama sabe se há meta no ano. */
  semMeta = "Sem meta cadastrada neste ano.",
): string {
  if (sinal === "sem-meta") return semMeta;
  if (sinal === "bateu")
    return `Meta de ${nomeMes} atingida (${p1(l.pct ?? 0)}).`;
  if (sinal === "nao-bateu")
    return `${cap(nomeMes)} fechou em ${p1(l.pct ?? 0)} da meta; faltaram ${brl(l.falta ?? 0)}.`;
  const dia =
    l.falta != null && l.falta > 0 && l.porDiaUtil != null && l.diasUteis
      ? ` Para bater: ${brl(l.porDiaUtil)} por dia útil (${l.diasUteis} dias úteis, seg–sex, sem feriado nacional).`
      : l.falta != null && l.falta > 0
        ? " Não restam dias úteis neste mês."
        : "";
  const p = l.projecao;
  if (p && p.tipo === "mes" && p.min != null && p.max != null)
    return `No ritmo, fecha em ${brl(p.central)} (de ${brl(p.min)} a ${brl(p.max)}), ${p1(p.pctDaMeta ?? 0)} da meta.${dia}`;
  return `Ainda cedo para projetar (antes do dia 15 o ritmo engana).${dia}`;
}

function projecaoDoMesAberto(
  proj: ProjecaoDaMeta | null,
  meta: number | null,
): ProjecaoDaLinha | null {
  const m = proj?.mes;
  if (!m || m.tipo !== "projetada") return null;
  return {
    tipo: "mes",
    central: m.central,
    min: m.min,
    max: m.max,
    pctDaMeta: meta != null && meta > 0 ? (m.central / meta) * 100 : null,
  };
}

function projecaoDoAno(proj: ProjecaoDaMeta | null): ProjecaoDaLinha | null {
  const a = proj?.ano;
  if (!a) return null;
  return {
    tipo: "ano",
    central: a.projecao,
    min: null,
    max: null,
    pctDaMeta: a.pctDaMeta,
  };
}

/** Soma das linhas diárias de várias indústrias (o total usa a MESMA série agregada que a aba Metas pede). */
function somarDiarias(ls: ReadonlyArray<LinhaDiaria>): LinhaDiaria[] {
  const m = new Map<string, LinhaDiaria>();
  for (const l of ls) {
    const k = `${l.ym}|${l.dia}`;
    const x = m.get(k);
    if (x) x.valor += l.valor;
    else m.set(k, { ym: l.ym, dia: l.dia, valor: l.valor });
  }
  return [...m.values()];
}

/** O que as contas do BI precisam de um conjunto de indústrias: metas e realizado do ano, e a série diária. */
function dadosDoBi(
  e: EntradaMetaPorIndustria,
  ids: ReadonlySet<number>,
  cad: ReadonlyMap<number, IndustriaCadastro>,
): DadosDeMetas {
  const nome = (id: number) => cad.get(id)?.nome ?? String(id);
  return {
    temMetas: true,
    metas: e.metas
      .filter((x) => ids.has(x.industriaId))
      .map((x) => ({
        industriaId: x.industriaId,
        industria: nome(x.industriaId),
        ativa: cad.get(x.industriaId)?.ativa === true,
        mes: x.mes,
        meta: x.meta,
      })),
    realizado: e.vendas
      .filter((x) => ids.has(x.industriaId))
      .map((x) => ({
        industriaId: x.industriaId,
        industria: nome(x.industriaId),
        ativa: cad.get(x.industriaId)?.ativa === true,
        mes: x.mes,
        valor: x.valores,
      })),
  };
}

export function derivadosDaMetaPorIndustria(
  e: EntradaMetaPorIndustria,
): MetaPorIndustriaPronta {
  const cad = new Map(e.industrias.map((i) => [i.id, i]));
  const ate = e.dadosAte;
  const ay = ate ? Number(ate.slice(0, 4)) : null;
  const am = ate ? Number(ate.slice(5, 7)) : null;
  const ad = ate ? Number(ate.slice(8, 10)) : null;
  /* Mesma definição de meses fechados do BI e da home (`shared/mesesFechados`). */
  const fechados = mesesFechadosDoAno(e.ano, ate);
  const mesAberto =
    ay != null && e.ano === ay && ad! < ultimoDiaDoMes(ay, am!) ? am : null;
  const modo = e.mes == null ? "ano" : "mes";

  /* ── quem é quem: ativas COM meta no ano (o alvo), ativas SEM meta (aparecem marcadas), inativas (só a nota) ── */
  const comMeta = new Set(e.metas.map((m) => m.industriaId));
  const ativasComMeta = new Set(
    [...comMeta].filter((id) => cad.get(id)?.ativa),
  );
  const inativasComMeta = [...comMeta].filter(
    (id) => cad.get(id) && !cad.get(id)!.ativa,
  );
  const valorInativas = arred2(
    e.metas
      .filter((m) => inativasComMeta.includes(m.industriaId))
      .reduce((s, m) => s + m.meta, 0),
  );

  /* período do vendido (as 3 métricas): o mês escolhido ou Jan..fechados */
  const noPeriodo = (mes: number) =>
    modo === "mes" ? mes === e.mes : mes <= fechados;
  const vendidoDe = (id: number): VendidoPorMetrica => {
    const v = zeroVendido();
    for (const x of e.vendas)
      if (x.industriaId === id && noPeriodo(x.mes)) {
        v.valores += x.valores;
        v.pecas += x.pecas;
        v.pedidos += x.pedidos;
      }
    return {
      valores: arred2(v.valores),
      pecas: Math.round(v.pecas * 1000) / 1000,
      pedidos: v.pedidos,
    };
  };

  const diariasDe = (ids: ReadonlySet<number>): LinhaDiaria[] | null =>
    e.diarias == null
      ? null
      : somarDiarias(e.diarias.filter((l) => ids.has(l.industriaId)));

  /* o mês aberto (do "dados até") é o que tem projeção; no modo mês só se for o escolhido */
  const projetaAberto = mesAberto != null && ay === e.ano;

  const montar = (
    ids: ReadonlySet<number>,
  ): {
    res: ReturnType<typeof calcularMetas>;
    proj: ProjecaoDaMeta | null;
  } => {
    const res = calcularMetas(dadosDoBi(e, ids, cad), e.ano, fechados);
    const proj =
      fechados >= 12 || (!projetaAberto && fechados < 1)
        ? null
        : projetarMeta({
            m: res,
            ano: e.ano,
            fechados,
            mesAberto: projetaAberto ? mesAberto : null,
            dia: projetaAberto ? ad! : 0,
            linhas: projetaAberto ? diariasDe(ids) : null,
          });
    return { res, proj };
  };

  const nomeMes = modo === "mes" ? monthName(e.mes!) : "";
  const diasUteis =
    projetaAberto && modo === "mes" && e.mes === mesAberto
      ? diasUteisDepoisDe(e.ano, e.mes!, ad!)
      : null;

  /** O motivo honesto do "sem meta": sem meta no ANO é diferente de ter meta no ano e não no período. */
  const motivoSemMeta = (temMetaNoAno: boolean, vendeu: boolean): string => {
    if (!temMetaNoAno)
      return vendeu
        ? "Sem meta cadastrada neste ano."
        : "Sem meta neste ano e sem vendas no período.";
    if (modo === "mes")
      return vendeu
        ? "Sem meta neste mês."
        : "Sem meta neste mês e sem vendas no período.";
    if (fechados < 1) return "Ainda não há mês fechado neste ano.";
    return vendeu
      ? "Sem meta nos meses já fechados."
      : "Sem meta nos meses já fechados e sem vendas no período.";
  };

  const linhaDe = (id: number): LinhaMetaIndustria => {
    const ind = cad.get(id)!;
    const vendido = vendidoDe(id);
    const { res, proj } = montar(new Set([id]));
    const r = res.porIndustria[0];
    let meta: number | null;
    let pctV: number | null;
    let falta: number | null;
    let metaAno: number | null = null;
    if (modo === "mes") {
      const mm = res.porMes[e.mes! - 1]?.meta ?? 0;
      meta = mm > 0 ? mm : null;
      pctV = meta != null ? (vendido.valores / meta) * 100 : null;
      falta = meta != null ? arred2(Math.max(0, meta - vendido.valores)) : null;
    } else {
      metaAno = r ? r.metaAno : null;
      meta = r && r.metaFechados > 0 ? r.metaFechados : null;
      pctV = r ? r.pct : null;
      falta = r && meta != null ? r.falta : null;
    }
    const abertoAqui = modo === "mes" && projetaAberto && e.mes === mesAberto;
    const sinal =
      modo === "mes"
        ? sinalDoMes(pctV, proj, meta, abertoAqui)
        : meta == null
          ? "sem-meta"
          : pctV != null && pctV >= 100
            ? "bateu"
            : "nao-bateu";
    const porDiaUtil =
      abertoAqui && falta != null && falta > 0 && diasUteis
        ? arred2(falta / diasUteis)
        : null;
    const projecao =
      modo === "mes"
        ? abertoAqui
          ? projecaoDoMesAberto(proj, meta)
          : null
        : projecaoDoAno(proj);
    const base = {
      meta,
      vendido,
      pct: pctV,
      falta,
      porDiaUtil,
      diasUteis: abertoAqui ? diasUteis : null,
      projecao,
    };
    const semMetaTxt = motivoSemMeta(
      (r?.metaAno ?? 0) > 0,
      vendido.valores > 0,
    );
    let leitura: string;
    if (modo === "mes")
      leitura = leituraDoMes(nomeMes, base, sinal, semMetaTxt);
    else if (sinal === "sem-meta") leitura = semMetaTxt;
    else {
      const ateTxt = mesesFechadosTxt(Math.max(1, fechados));
      leitura =
        (pctV != null && pctV >= 100
          ? `${ateTxt}: meta atingida (${p1(pctV)}).`
          : `${ateTxt}: ${p1(pctV ?? 0)} da meta; faltam ${brl(falta ?? 0)}.`) +
        (projecao && projecao.pctDaMeta != null
          ? ` No ritmo, o ano fecha em ${brl(projecao.central)} (${p1(projecao.pctDaMeta)} da meta do ano).`
          : "");
    }
    return { id, nome: ind.nome, ...base, metaAno, sinal, leitura };
  };

  const linhas = [...ativasComMeta]
    .map(linhaDe)
    .filter((l) => modo === "mes" || l.metaAno != null)
    .sort(
      (a, b) =>
        /* sem meta NO PERÍODO vai para o fim, marcada */
        Number(a.meta == null) - Number(b.meta == null) ||
        (b.metaAno ?? b.meta ?? 0) - (a.metaAno ?? a.meta ?? 0) ||
        a.nome.localeCompare(b.nome, "pt-BR"),
    );

  /* indústria ativa que vendeu no período e NÃO tem meta no ano: aparece, marcada */
  const semMeta: LinhaMetaIndustria[] = e.industrias
    .filter((i) => i.ativa && !comMeta.has(i.id))
    .map((i) => ({ i, v: vendidoDe(i.id) }))
    .filter(({ v }) => v.valores !== 0 || v.pecas !== 0 || v.pedidos !== 0)
    .map(({ i, v }) => ({
      id: i.id,
      nome: i.nome,
      meta: null,
      vendido: v,
      pct: null,
      falta: null,
      porDiaUtil: null,
      diasUteis: null,
      projecao: null,
      metaAno: null,
      sinal: "sem-meta" as const,
      leitura: "Sem meta cadastrada neste ano.",
    }))
    .sort(
      (a, b) =>
        b.vendido.valores - a.vendido.valores ||
        a.nome.localeCompare(b.nome, "pt-BR"),
    );

  /* ── o total: a MESMA conta da aba Metas (todas as ativas com meta juntas) ── */
  let total: TotalMeta | null = null;
  if (ativasComMeta.size > 0) {
    const { res, proj } = montar(ativasComMeta);
    const vendido = zeroVendido();
    for (const l of linhas) {
      vendido.valores += l.vendido.valores;
      vendido.pecas += l.vendido.pecas;
      vendido.pedidos += l.vendido.pedidos;
    }
    vendido.valores = arred2(vendido.valores);
    vendido.pecas = Math.round(vendido.pecas * 1000) / 1000;
    let meta: number | null;
    let pctV: number | null;
    let falta: number | null;
    let metaAno: number | null = null;
    if (modo === "mes") {
      const mm = res.porMes[e.mes! - 1]?.meta ?? 0;
      meta = mm > 0 ? mm : null;
      /* o realizado do total é o do `calcularMetas` (ativas com meta), não a soma de linhas arredondadas */
      const real = res.porMes[e.mes! - 1]?.realizado ?? 0;
      pctV = meta != null ? (real / meta) * 100 : null;
      falta = meta != null ? arred2(Math.max(0, meta - real)) : null;
    } else {
      metaAno = res.totais.metaAno;
      meta = res.totais.metaFechados > 0 ? res.totais.metaFechados : null;
      pctV = res.totais.pct;
      falta =
        meta != null
          ? arred2(
              Math.max(
                0,
                res.totais.metaFechados - res.totais.realizadoFechados,
              ),
            )
          : null;
    }
    const abertoAqui = modo === "mes" && projetaAberto && e.mes === mesAberto;
    const sinal =
      modo === "mes"
        ? sinalDoMes(pctV, proj, meta, abertoAqui)
        : meta == null
          ? "sem-meta"
          : pctV != null && pctV >= 100
            ? "bateu"
            : "nao-bateu";
    const projecao =
      modo === "mes"
        ? abertoAqui
          ? projecaoDoMesAberto(proj, meta)
          : null
        : projecaoDoAno(proj);
    const base = {
      meta,
      vendido,
      pct: pctV,
      falta,
      porDiaUtil:
        abertoAqui && falta != null && falta > 0 && diasUteis
          ? arred2(falta / diasUteis)
          : null,
      diasUteis: abertoAqui ? diasUteis : null,
      projecao,
    };
    total = {
      ...base,
      metaAno,
      sinal,
      leitura:
        modo === "mes"
          ? leituraDoMes(
              nomeMes,
              base,
              sinal,
              motivoSemMeta(true, vendido.valores > 0),
            )
          : "",
      industrias: ativasComMeta.size,
    };
    if (modo === "ano") {
      const ateTxt = mesesFechadosTxt(Math.max(1, fechados));
      total.leitura =
        meta == null
          ? "Ainda não há mês fechado neste ano."
          : `${ateTxt}: ${p1(pctV ?? 0)} da meta${falta ? `; faltam ${brl(falta)}` : ""}.` +
            (projecao && projecao.pctDaMeta != null
              ? ` No ritmo, o ano fecha em ${brl(projecao.central)} (${p1(projecao.pctDaMeta)} da meta do ano).`
              : "");
    }
  }

  /* ── a frase de abertura e as notas ── */
  const periodo =
    modo === "mes"
      ? `${cap(nomeMes)} de ${e.ano}`
      : fechados >= 1
        ? `${mesesFechadosTxt(fechados)} de ${e.ano}`
        : `${e.ano}`;
  /* o N é de quem TEM meta no período: indústria sem meta neste mês (ou sem mês fechado) não entra no "X de N" */
  const n = linhas.filter((l) => l.meta != null).length;
  const semMetaNoPeriodo = linhas.filter((l) => l.meta == null);
  const bateram = linhas.filter((l) => l.sinal === "bateu").length;
  const noRitmo = linhas.filter((l) => l.sinal === "no-ritmo").length;
  const notas: string[] = [];
  let frase: string;
  if (linhas.length === 0) {
    frase = `Nenhuma indústria ativa tem meta cadastrada em ${e.ano}.`;
  } else if (modo === "ano" && fechados < 1) {
    frase = `Em ${e.ano} ainda não há mês fechado: o atingimento começa quando o primeiro mês terminar.`;
    notas.push("Veja o mês aberto na opção de mês.");
  } else if (n === 0) {
    frase = `Nenhuma indústria ativa tem meta em ${periodo}.`;
  } else {
    const abertoMes = modo === "mes" && projetaAberto && e.mes === mesAberto;
    const ateTxtDia = abertoMes && ate ? ` (até ${dataBr(ate)})` : "";
    frase =
      `${periodo}${ateTxtDia}: ${bateram} de ${n} ${n === 1 ? "indústria já bateu" : "indústrias já bateram"} a meta` +
      (abertoMes && noRitmo > 0
        ? `; ${noRitmo} ${noRitmo === 1 ? "deve bater" : "devem bater"} no ritmo`
        : "") +
      (total && total.pct != null
        ? `. Juntas: ${p1(total.pct)} da meta (${brl(total.vendido.valores)} de ${brl(total.meta ?? 0)}).`
        : ".");
  }
  if (modo === "ano" && fechados >= 1 && mesAberto != null)
    notas.push(
      `${cap(monthName(mesAberto))} ainda está aberto e fica fora do atingimento; entra na projeção do ano.`,
    );
  if (inativasComMeta.length > 0)
    notas.push(
      `${inativasComMeta.length} ${inativasComMeta.length === 1 ? "indústria inativa tem" : "indústrias inativas têm"} meta cadastrada (${brl(valorInativas)} no ano) e ficam fora, como na aba Metas do BI.`,
    );
  if (semMetaNoPeriodo.length > 0 && !(modo === "ano" && fechados < 1))
    notas.push(
      `${semMetaNoPeriodo.length} ${semMetaNoPeriodo.length === 1 ? "indústria tem" : "indústrias têm"} meta no ano, mas não em ${periodo}: aparece${semMetaNoPeriodo.length === 1 ? "" : "m"} no fim, marcada${semMetaNoPeriodo.length === 1 ? "" : "s"}. O que vendem entra no total.`,
    );
  if (semMeta.length > 0)
    notas.push(
      `${semMeta.length} ${semMeta.length === 1 ? "indústria vendeu" : "indústrias venderam"} sem ter meta neste ano: aparece${semMeta.length === 1 ? "" : "m"} no fim, marcada${semMeta.length === 1 ? "" : "s"}.`,
    );

  return {
    ano: e.ano,
    modo,
    mes: e.mes,
    rotuloDoPeriodo: periodo,
    dadosAte: ate,
    mesAberto,
    mesesFechados: fechados,
    parcial:
      modo === "mes" ? projetaAberto && e.mes === mesAberto : projetaAberto,
    frase,
    comoLerProjecao:
      "A projeção é o ritmo já medido, não uma promessa: o vendido até hoje dividido pela fração do mês que costumava estar vendida nesta data nos 12 meses anteriores (a faixa vai do menor ao maior desses meses). Antes do dia 15 não se projeta: as vendas se concentram no fim do mês e a média diária engana.",
    total,
    linhas,
    semMeta,
    inativasComMeta: {
      industrias: inativasComMeta.length,
      valor: valorInativas,
    },
    notas,
  };
}
