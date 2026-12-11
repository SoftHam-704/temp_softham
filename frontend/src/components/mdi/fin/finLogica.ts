/* ============================================================
   finLogica — lógica PURA da identidade do Financeiro (testada em finLogica.test.ts).
   Nada de React, nada de DOM: partir título, calcular pontos de textura, resumir o
   período, escolher o tom de um sinal de dinheiro e medir contraste (AA).
   ============================================================ */

/* ————————————————— título: "Em aberto por *centro de custo*" ————————————————— */
export type ParteTitulo = { texto: string; forte: boolean };

/** Parte um título em trechos; o que está entre asteriscos é a PALAVRA-CHAVE (negrito). */
export function partirTitulo(bruto: string): ParteTitulo[] {
  const partes: ParteTitulo[] = [];
  const re = /\*([^*]+)\*/g;
  let ultimo = 0;
  for (let m = re.exec(bruto); m; m = re.exec(bruto)) {
    if (m.index > ultimo) partes.push({ texto: bruto.slice(ultimo, m.index), forte: false });
    partes.push({ texto: m[1], forte: true });
    ultimo = m.index + m[0].length;
  }
  if (ultimo < bruto.length) partes.push({ texto: bruto.slice(ultimo), forte: false });
  return partes;
}

/* ————————————————— período do dashboard ————————————————— */
const MESES_ABREV = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];
export { MESES_ABREV };

/** "2026 · ano todo" / "2026 · Mar" / "2026 · Mar, Abr" / "2026 · 4 meses". */
export function resumoPeriodo(ano: number, meses: number[]): string {
  if (meses.length === 0) return `${ano} · ano todo`;
  if (meses.length <= 3) return `${ano} · ${meses.map((m) => MESES_ABREV[m - 1]).join(", ")}`;
  return `${ano} · ${meses.length} meses`;
}

/** Liga/desliga um mês mantendo a lista ordenada (idêntico ao comportamento do V1). */
export function alternarMes(atual: number[], mes: number): number[] {
  return atual.includes(mes)
    ? atual.filter((x) => x !== mes)
    : [...atual, mes].sort((a, b) => a - b);
}

/* ————————————————— sinais de dinheiro ————————————————— */
export type Sinal = "ok" | "aviso" | "risco" | "neutro";

/** Contas a receber/pagar: o que está VENCIDO é risco; vence HOJE é aviso; o resto é neutro. */
export function sinalDeVencimento(rotulo: "vencido" | "hoje" | "prox", valor: number): Sinal {
  if (!(valor > 0)) return "neutro";
  if (rotulo === "vencido") return "risco";
  if (rotulo === "hoje") return "aviso";
  return "neutro";
}

/** Saldo previsto: positivo = ok (teal), negativo = risco. Zero é neutro. */
export function sinalDeSaldo(saldo: number): Sinal {
  if (saldo > 0) return "ok";
  if (saldo < 0) return "risco";
  return "neutro";
}

/* ————————————————— centros de custo (roscas) ————————————————— */
export type CentroEntrada = { centro: string; receitas: number; despesas: number };
export type CentroCalculado = {
  centro: string;
  rec: number;
  desp: number;
  net: number;
  abs: number;
  pct: number;
};

export function calcularCentros(entrada: CentroEntrada[]) {
  const itens = entrada.map((c) => {
    const rec = Number(c.receitas) || 0;
    const desp = Number(c.despesas) || 0;
    const net = rec - desp;
    return { centro: c.centro, rec, desp, net, abs: Math.abs(net) };
  });
  const somaAbs = itens.reduce((s, i) => s + i.abs, 0) || 1;
  const completos: CentroCalculado[] = itens.map((i) => ({ ...i, pct: i.abs / somaAbs }));
  return {
    itens: completos,
    somaAbs,
    totRec: itens.reduce((s, i) => s + i.rec, 0),
    totDesp: itens.reduce((s, i) => s + i.desp, 0),
  };
}

/* ————————————————— texturas (SVG estático) ————————————————— */
export type PontoGlobo = { x: number; y: number; r: number; o: number };

/** Globo de pontos: esfera de Fibonacci, inclinada, só o hemisfério visível; x,y em [-1,1]. */
export function pontosDoGlobo(n = 360, inclinacaoGraus = 23, giroGraus = 20): PontoGlobo[] {
  const phi = Math.PI * (3 - Math.sqrt(5));
  const inc = (inclinacaoGraus * Math.PI) / 180;
  const giro = (giroGraus * Math.PI) / 180;
  const saida: PontoGlobo[] = [];
  for (let i = 0; i < n; i++) {
    const y0 = 1 - (i / (n - 1)) * 2;
    const raio = Math.sqrt(Math.max(0, 1 - y0 * y0));
    const th = phi * i + giro;
    const x0 = Math.cos(th) * raio;
    const z0 = Math.sin(th) * raio;
    const y1 = y0 * Math.cos(inc) - z0 * Math.sin(inc);
    const z1 = y0 * Math.sin(inc) + z0 * Math.cos(inc);
    if (z1 <= 0.02) continue;
    saida.push({ x: x0, y: y1, r: 0.012 + 0.016 * z1, o: 0.25 + 0.75 * z1 });
  }
  return saida;
}

export type PontoMeioTom = { cx: number; cy: number; r: number };

/** Meio-tom (halftone): grade de pontos cujo raio cresce de cima (0) para baixo (rMax) e some nas bordas laterais. */
export function pontosMeioTom(colunas: number, linhas: number, passo: number, rMax: number) {
  const saida: PontoMeioTom[] = [];
  for (let j = 0; j < linhas; j++) {
    for (let i = 0; i < colunas; i++) {
      const t = linhas === 1 ? 1 : j / (linhas - 1);
      const lateral = Math.sin((Math.PI * (i + 0.5)) / colunas);
      const r = rMax * t ** 1.25 * (0.35 + 0.65 * lateral);
      if (r < 0.25) continue;
      saida.push({ cx: (i + 0.5) * passo + (j % 2 ? passo / 2 : 0), cy: (j + 0.5) * passo, r });
    }
  }
  return saida;
}

/* ————————————————— contraste WCAG (para teste e para a conferência) ————————————————— */
export function hexParaRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const v = h.length === 3 ? h.replace(/./g, (c) => c + c) : h;
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}
export function luminancia([r, g, b]: [number, number, number]): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function razaoContraste(a: string, b: string): number {
  const [l1, l2] = [luminancia(hexParaRgb(a)), luminancia(hexParaRgb(b))].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/* ————————————————— Contas a Pagar/Receber e Livro Caixa (fase 3) ————————————————— */

export type SeloTom = "aberto" | "hoje" | "vencido" | "quitado" | "cancelado";

/** Tom do selo de situação de uma conta/parcela. VENCIDO vem do servidor; "vence hoje" é só apresentação (ABERTO com
 *  vencimento == hoje) e nunca muda o status gravado. `quitado` = PAGO (pagar) ou RECEBIDO (receber). */
export function tomDoSelo(
  status: string,
  quitado: string,
  vencimento?: string,
  hojeISO?: string,
): SeloTom {
  if (status === quitado) return "quitado";
  if (status === "VENCIDO") return "vencido";
  if (status === "CANCELADO") return "cancelado";
  if (status === "ABERTO" && vencimento && hojeISO && vencimento.slice(0, 10) === hojeISO)
    return "hoje";
  return "aberto";
}

/** Livro Caixa: saldo acumulado linha a linha, NA ORDEM RECEBIDA (a ordem do servidor é a do extrato; por isso a grade
 *  do Livro não ordena). Crédito (C) soma, qualquer outro tipo (D) subtrai; mesma aritmética do código original. */
export function acumularSaldo<T extends { tipo: string; valor: number | string }>(
  saldoAnterior: number,
  lancamentos: readonly T[],
): (T & { saldo: number })[] {
  let run = saldoAnterior;
  return lancamentos.map((l) => {
    run += l.tipo === "C" ? Number(l.valor) : -Number(l.valor);
    return { ...l, saldo: run };
  });
}

/** Fluxo de Caixa: totais do rodapé da grade. Entradas/saídas somam as linhas; o saldo do período é a diferença; o
 *  saldo final é o ACUMULADO da última linha (na ordem do servidor), 0 sem linhas. Mesma aritmética de antes. */
export function totaisFluxo(
  rows: readonly {
    entradas: number | string;
    saidas: number | string;
    saldo_acumulado: number | string;
  }[],
) {
  const entradas = rows.reduce((s, r) => s + Number(r.entradas), 0);
  const saidas = rows.reduce((s, r) => s + Number(r.saidas), 0);
  const saldoFinal = rows.length ? Number(rows[rows.length - 1].saldo_acumulado) : 0;
  return { entradas, saidas, saldoPeriodo: entradas - saidas, saldoFinal };
}

/** Data local (não UTC) em ISO `AAAA-MM-DD`: "vence hoje" não pode virar amanhã depois das 21h no Brasil. */
export function hojeLocalISO(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ————————————————— armadilha de foco (gavetas e modais) ————————————————— */
/** Seletor dos elementos que recebem foco por Tab dentro de uma gaveta. */
export const SELETOR_FOCAVEL =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Tab / Shift+Tab presos dentro do painel. `total` = quantos focáveis há no painel; `atual` = índice do que tem o foco
 * (-1 = o foco está no próprio painel ou fora da lista); `voltar` = Shift+Tab. Devolve o índice que deve receber o
 * foco, ou `null` para deixar o navegador seguir (meio da lista). Só intercepta nas BORDAS (último → primeiro,
 * primeiro → último) e quando o foco não está na lista: o resto é a ordem natural do navegador.
 */
export function proximoFoco(total: number, atual: number, voltar: boolean): number | null {
  if (total <= 0) return null;
  if (atual < 0) return voltar ? total - 1 : 0;
  if (!voltar && atual === total - 1) return 0;
  if (voltar && atual === 0) return total - 1;
  return null;
}

/* ————————————————— documento em papel (impressão/PDF) ————————————————— */
const dois = (n: number) => String(n).padStart(2, "0");

/** "Emitido em 03/11/2026 às 06:28" (data e hora LOCAIS de quem imprime). */
export function rotuloEmissao(d: Date): string {
  return `Emitido em ${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} às ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

/** "03/11/2026 a 17/11/2026" a partir de duas datas ISO (YYYY-MM-DD); ausente vira "—". */
export function rotuloIntervalo(deISO: string, ateISO: string): string {
  const f = (iso: string) => {
    const p = String(iso || "")
      .slice(0, 10)
      .split("-");
    return p.length === 3 && p[0] ? `${p[2]}/${p[1]}/${p[0]}` : "—";
  };
  return `${f(deISO)} a ${f(ateISO)}`;
}

/** Valor curto para o eixo do gráfico: "R$ 14 mil", "-R$ 2,5 mil", "R$ 0". */
export function brlCurto(v: number): string {
  const n = Number(v) || 0;
  return n.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    maximumFractionDigits: 1,
  });
}

/* ————————————————— SALDO EM ABERTO (FIN itens 1-2, 03/11/2026) —————————————————
   O critério vive no SERVIDOR (backend/src/modules/financeiro/saldo-aberto.ts) e chega nos campos ADITIVOS
   `saldo_aberto` (conta), `aberto.*` (Dashboard) e `receitas_aberto|despesas_aberto` (centros). O cliente só LÊ esses
   campos e, se o servidor for antigo e não os mandar, cai no cálculo antigo (valor − pago) em vez de quebrar. */

/** Frase de produto do KPI (ⓘ/tooltip). */
export const DICA_SALDO_EM_ABERTO =
  "Saldo em aberto = o que ainda falta receber/pagar, já descontados abatimentos; juros pagos não entram.";

const num = (v: unknown) => Number(v) || 0;

/** Saldo em aberto de UMA conta da lista: o campo do servidor; sem ele (servidor antigo), EXATAMENTE a conta de antes
 *  (valor_total − pago), para a tela não mudar de comportamento por trás do servidor. */
export function saldoAbertoDaConta(row: Record<string, unknown>, campoAcumulado: string): number {
  if (row.saldo_aberto != null && row.saldo_aberto !== "") return num(row.saldo_aberto);
  return num(row.valor_total) - num(row[campoAcumulado]);
}

/** Vencido de UMA conta da lista (a parte do saldo cujas parcelas já venceram): campo do servidor, ou 0. */
export function saldoVencidoDaConta(row: Record<string, unknown>): number {
  return num(row.saldo_vencido);
}

/** Soma de saldos em CENTAVOS inteiros (nunca soma de float em reais). */
export function somaSaldoAberto(rows: Record<string, unknown>[], campoAcumulado: string): number {
  return (
    rows.reduce((a, r) => a + Math.round(saldoAbertoDaConta(r, campoAcumulado) * 100), 0) / 100
  );
}

/* ————————————————— CARTÕES DA LISTA DE CONTAS (25/11/2026) —————————————————
   Bug herdado do V1: no filtro por VENCIMENTO os cartões somavam valor_total/valor_pago da CONTA INTEIRA de toda
   conta com uma parcela no período (conta de 3 parcelas com jan e fev pagas, filtro em dezembro → "Pago" mostrava
   jan + fev). Agora o servidor manda, por conta, os valores SÓ das parcelas do período e a tela só soma. */

/** Base do período da lista: data de VENCIMENTO da parcela ou data da BAIXA (pagamento/recebimento). */
export type BaseDoPeriodo = "vencimento" | "baixa";

/** Nomes dos campos do servidor (pagar × receber). */
export type CamposDoPeriodo = {
  /** acumulado da conta inteira: valor_pago | valor_recebido */
  acumConta: string;
  /** já quitado das parcelas que VENCEM no período: pago_periodo_venc | recebido_periodo_venc */
  quitadoVenc: string;
  /** baixas com DATA no período (estornos descontados): pago_periodo | recebido_periodo */
  quitadoBaixa: string;
};

/** Valor de um campo do servidor; ausente (servidor antigo) → o valor de reserva. */
const campoOu = (row: Record<string, unknown>, campo: string, reserva: number) =>
  row[campo] != null && row[campo] !== "" ? num(row[campo]) : reserva;

/** Os 3 cartões (Total · Pago/Recebido · Saldo em aberto), somados em CENTAVOS inteiros.
 *  - vencimento: total_periodo, *_periodo_venc e venc_periodo_aberto (só as parcelas do período);
 *  - baixa: valor da conta inteira (rótulo "Valor das contas"), pago_periodo/recebido_periodo (o que foi baixado no
 *    período) e o saldo em aberto da conta inteira.
 *  Sem o campo novo (servidor antigo), cai no valor da conta, como antes — a tela não quebra. */
export function totaisDaLista(
  rows: Record<string, unknown>[],
  base: BaseDoPeriodo,
  c: CamposDoPeriodo,
): { total: number; quitado: number; saldo: number } {
  let total = 0;
  let quitado = 0;
  let saldo = 0;
  for (const r of rows) {
    const saldoConta = saldoAbertoDaConta(r, c.acumConta);
    if (base === "vencimento") {
      total += Math.round(campoOu(r, "total_periodo", num(r.valor_total)) * 100);
      quitado += Math.round(campoOu(r, c.quitadoVenc, num(r[c.acumConta])) * 100);
      saldo += Math.round(campoOu(r, "venc_periodo_aberto", saldoConta) * 100);
    } else {
      total += Math.round(num(r.valor_total) * 100);
      quitado += Math.round(campoOu(r, c.quitadoBaixa, num(r[c.acumConta])) * 100);
      saldo += Math.round(saldoConta * 100);
    }
  }
  return { total: total / 100, quitado: quitado / 100, saldo: saldo / 100 };
}

export type JanelaBruta = {
  vencido?: number | string;
  hoje?: number | string;
  prox_7_dias?: number | string;
  total_aberto?: number | string;
  aberto?: {
    vencido?: number | string;
    hoje?: number | string;
    prox_7_dias?: number | string;
    total?: number | string;
  };
};

/** Janelas do Dashboard (vencido / hoje / próx. 7 dias / total) pelo critério correto; fallback nos campos antigos. */
export function janelaAberta(j?: JanelaBruta) {
  const a = j?.aberto;
  return {
    vencido: num(a ? a.vencido : j?.vencido),
    hoje: num(a ? a.hoje : j?.hoje),
    prox_7_dias: num(a ? a.prox_7_dias : j?.prox_7_dias),
    total_aberto: num(a ? a.total : j?.total_aberto),
  };
}

/** Saldo previsto = receber − pagar em aberto (mesmo critério); fallback no campo antigo. */
export function saldoPrevistoAberto(d?: {
  saldo_previsto?: number | string;
  saldo_previsto_aberto?: number | string;
}): number {
  return num(d?.saldo_previsto_aberto ?? d?.saldo_previsto);
}

/** Centros do Dashboard no critério correto (receitas_aberto/despesas_aberto); zerados saem da lista. */
export function centrosAbertos(
  por: {
    centro: string;
    receitas?: number | string;
    despesas?: number | string;
    receitas_aberto?: number | string;
    despesas_aberto?: number | string;
  }[],
): CentroEntrada[] {
  return por
    .map((c) => ({
      centro: c.centro,
      receitas: num(c.receitas_aberto ?? c.receitas),
      despesas: num(c.despesas_aberto ?? c.despesas),
    }))
    .filter((c) => c.receitas > 0 || c.despesas > 0);
}

/** Mensagem do servidor para a gaveta: `error` ou `message` do corpo de uma resposta 4xx/5xx; sem resposta, o padrão. */
export function mensagemDoErro(e: unknown, padrao: string): string {
  const resp = (e as { response?: { data?: { error?: unknown; message?: unknown } } } | null)
    ?.response;
  const m = resp?.data?.error || resp?.data?.message;
  return typeof m === "string" && m.trim() ? m : padrao;
}
