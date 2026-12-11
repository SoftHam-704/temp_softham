import type { SeloTom } from "./finLogica";

/* ============================================================
   finRelatorio — lógica PURA do Relatório de Contas a Pagar/Receber (FIN parte B, 03/11/2026).
   Fonte: GET /financeiro/contas-{pagar,receber}/relatorio (uma linha por PARCELA). Tudo em CENTAVOS inteiros: somar
   reais em float deriva centavo (0,1 + 0,2) e o relatório existe justamente para fechar na conta.
   Ajustes sobre o V1 (RelatorioContas{Pagar,Receber}Modal): saldo em aberto sem o resíduo de desconto/juros,
   "Vencidas" como filtro (o V1 só tinha Em aberto/Quitadas), situação derivada da data (não do texto do servidor).
   ============================================================ */

export type ModoRel = "pagar" | "receber";
export type AgruparPor = "centro" | "favorecido";
export type StatusRel = "" | "ABERTO" | "QUITADO" | "VENCIDO";
/** «Ordenar por» dentro de cada grupo (V1 91624b2/6035025, 26/11/2026): vencimento ou data da baixa (pagamento/recebimento). */
export type OrdemRel = "vencimento" | "baixa";

/** Parcela do relatório, já normalizada (valores em centavos). */
export type LinhaRel = {
  parcelaId: number;
  centro: string;
  centroCodigo: string;
  favorecido: string;
  descricao: string;
  documento: string;
  numeroParcela: number;
  vencimento: string; // AAAA-MM-DD
  dataBaixa: string; // AAAA-MM-DD da quitação (data_pagamento | data_recebimento); "" se não quitada
  valor: number; // centavos
  quitado: number; // centavos já pagos/recebidos (valor_pago | valor_recebido)
  saldoAberto: number; // centavos que ainda faltam (0 se quitada)
  status: string; // ABERTO | PAGO | RECEBIDO
};

const toCents = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const txt = (v: unknown) => (v == null ? "" : String(v));

/**
 * Linha crua da rota → LinhaRel. `saldo_aberto` (aditivo do backend) é a fonte; sem ele (backend antigo) cai no
 * `saldo` do V1, mas zera parcela quitada e nunca fica negativo (juros pagos a mais não são "saldo").
 */
export function normalizarLinha(raw: Record<string, unknown>, modo: ModoRel): LinhaRel {
  const quitadoStatus = modo === "pagar" ? "PAGO" : "RECEBIDO";
  const status = txt(raw.status);
  const quitado = toCents(modo === "pagar" ? raw.pago : raw.recebido);
  const saldoAberto =
    raw.saldo_aberto != null
      ? toCents(raw.saldo_aberto)
      : status === quitadoStatus
        ? 0
        : Math.max(0, toCents(raw.saldo));
  return {
    parcelaId: Number(raw.parcela_id) || 0,
    centro: txt(raw.centro_custo) || "(Sem centro de custo)",
    centroCodigo: txt(raw.centro_codigo),
    favorecido: txt(modo === "pagar" ? raw.fornecedor : raw.cliente) || "(Sem favorecido)",
    descricao: txt(raw.conta_descricao),
    documento: txt(raw.numero_documento),
    numeroParcela: Number(raw.numero_parcela) || 0,
    vencimento: txt(raw.data_vencimento).slice(0, 10),
    dataBaixa: txt(modo === "pagar" ? raw.data_pagamento : raw.data_recebimento).slice(0, 10),
    valor: toCents(raw.valor),
    quitado,
    saldoAberto,
    status,
  };
}

/** Situação de apresentação: quitada · vencida (aberta e antes de hoje) · vence hoje · em aberto. */
export function situacaoDaLinha(l: LinhaRel, modo: ModoRel, hojeISO: string): SeloTom {
  if (l.status === (modo === "pagar" ? "PAGO" : "RECEBIDO")) return "quitado";
  if (l.vencimento && l.vencimento < hojeISO) return "vencido";
  if (l.vencimento === hojeISO) return "hoje";
  return "aberto";
}

/** Filtro de situação aplicado no cliente (o servidor só filtra ABERTO e quitado; "Vencidas" é derivada da data). */
export function filtrarPorSituacao(
  linhas: readonly LinhaRel[],
  status: StatusRel,
  modo: ModoRel,
  hojeISO: string,
): LinhaRel[] {
  if (!status) return [...linhas];
  return linhas.filter((l) => {
    const s = situacaoDaLinha(l, modo, hojeISO);
    if (status === "QUITADO") return s === "quitado";
    if (status === "VENCIDO") return s === "vencido";
    return s !== "quitado"; // ABERTO = tudo que ainda não foi quitado (inclui vencidas, como no servidor)
  });
}

/** O que a rota recebe para cada situação: ABERTO/quitado vão ao servidor; VENCIDO busca ABERTO e filtra no cliente. */
export function statusParaServidor(status: StatusRel, modo: ModoRel): string {
  if (status === "QUITADO") return modo === "pagar" ? "PAGO" : "RECEBIDO";
  if (status === "ABERTO" || status === "VENCIDO") return "ABERTO";
  return "";
}

export type Totais = { valor: number; quitado: number; saldoAberto: number; parcelas: number };
export type Grupo = { chave: string; codigo: string; linhas: LinhaRel[]; totais: Totais };

const zero = (): Totais => ({ valor: 0, quitado: 0, saldoAberto: 0, parcelas: 0 });
function somar(t: Totais, l: LinhaRel): void {
  t.valor += l.valor;
  t.quitado += l.quitado;
  t.saldoAberto += l.saldoAberto;
  t.parcelas += 1;
}

export function totalizar(linhas: readonly LinhaRel[]): Totais {
  const t = zero();
  for (const l of linhas) somar(t, l);
  return t;
}

/**
 * Agrupa por centro de custo ou por favorecido, na ordem alfabética (pt-BR) do grupo; dentro do grupo,
 * vencimento → favorecido/centro → nº da parcela (estável). Com `ordem = "baixa"`, a data da baixa vem antes de tudo
 * e as parcelas SEM data (não quitadas) vão para o fim do grupo, como no V1. Subtotais em centavos inteiros.
 */
export function agrupar(
  linhas: readonly LinhaRel[],
  por: AgruparPor,
  ordem: OrdemRel = "vencimento",
): Grupo[] {
  const mapa = new Map<string, Grupo>();
  for (const l of linhas) {
    const chave = por === "centro" ? l.centro : l.favorecido;
    let g = mapa.get(chave);
    if (!g) {
      g = { chave, codigo: por === "centro" ? l.centroCodigo : "", linhas: [], totais: zero() };
      mapa.set(chave, g);
    }
    g.linhas.push(l);
    somar(g.totais, l);
  }
  const outra = (l: LinhaRel) => (por === "centro" ? l.favorecido : l.centro);
  const cmp = (a: string, b: string) => a.localeCompare(b, "pt-BR");
  const grupos = [...mapa.values()].sort((a, b) => cmp(a.chave, b.chave));
  const porBaixa = (a: LinhaRel, b: LinhaRel) => {
    if (ordem !== "baixa" || a.dataBaixa === b.dataBaixa) return 0;
    if (!a.dataBaixa) return 1;
    if (!b.dataBaixa) return -1;
    return a.dataBaixa < b.dataBaixa ? -1 : 1;
  };
  for (const g of grupos)
    g.linhas.sort(
      (a, b) =>
        porBaixa(a, b) ||
        cmp(a.vencimento, b.vencimento) ||
        cmp(outra(a), outra(b)) ||
        a.numeroParcela - b.numeroParcela ||
        a.parcelaId - b.parcelaId,
    );
  return grupos;
}

/** Centavos → "1234,56" (CSV: vírgula decimal, sem milhar, sem R$) — abre certo no Excel pt-BR. */
export function centavosCsv(c: number): string {
  const neg = c < 0;
  const a = Math.abs(Math.round(c));
  return `${neg ? "-" : ""}${Math.floor(a / 100)},${String(a % 100).padStart(2, "0")}`;
}

/** Célula CSV: aspas duplicadas e prefixo anti-fórmula (=, +, -, @) para a planilha não executar texto do usuário. */
export function celulaCsv(v: string): string {
  const seguro = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `"${seguro.replace(/"/g, '""')}"`;
}

const SITUACAO_ROTULO: Record<SeloTom, string> = {
  aberto: "Em aberto",
  hoje: "Vence hoje",
  vencido: "Vencido",
  quitado: "Quitado",
  cancelado: "Cancelado",
};
export const rotuloSituacao = (t: SeloTom, modo: ModoRel): string =>
  t === "quitado" ? (modo === "pagar" ? "Pago" : "Recebido") : SITUACAO_ROTULO[t];

/** CSV do relatório: uma linha por parcela (sem subtotais, para virar tabela dinâmica), na ordem dos grupos da tela. */
export function csvDoRelatorio(
  grupos: readonly Grupo[],
  modo: ModoRel,
  hojeISO: string,
  fmtData: (iso: string) => string,
): { cabecalho: string; linhas: string[] } {
  const fav = modo === "pagar" ? "Fornecedor" : "Cliente";
  const q = modo === "pagar" ? "Pago" : "Recebido";
  const cabecalho = [
    "Centro de Custo",
    fav,
    "Descrição",
    "Documento",
    "Parcela",
    "Vencimento",
    modo === "pagar" ? "Pagamento" : "Recebimento",
    "Valor",
    q,
    "Saldo em aberto",
    "Situação",
  ].join(";");
  const linhas: string[] = [];
  for (const g of grupos)
    for (const l of g.linhas)
      linhas.push(
        [
          celulaCsv(l.centro),
          celulaCsv(l.favorecido),
          celulaCsv(l.descricao),
          celulaCsv(l.documento),
          String(l.numeroParcela),
          fmtData(l.vencimento),
          l.dataBaixa ? fmtData(l.dataBaixa) : "",
          centavosCsv(l.valor),
          centavosCsv(l.quitado),
          centavosCsv(l.saldoAberto),
          rotuloSituacao(situacaoDaLinha(l, modo, hojeISO), modo),
        ].join(";"),
      );
  return { cabecalho, linhas };
}
