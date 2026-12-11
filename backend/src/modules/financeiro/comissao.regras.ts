/**
 * CONTA-CORRENTE DAS REPRESENTADAS — regras PURAS (P4 da proposta `war-games/inventario-v2-100/PROPOSTA-consolidacao-e-comissao.md`
 * §2.4; decisões P4-a..d do Hamilton de 24/11/2026). Sem banco, sem relógio. O dinheiro é calculado no PostgreSQL (numeric,
 * arredondado a 2 casas POR NOTA antes de somar, K1); aqui só formato, validação de entrada e os rótulos.
 *
 * SIGILO (P4-d / K7): tudo isto é do MASTER. Nenhuma frase daqui chega à tela do REP nem à IRIS do REP (lei VENDAS).
 */
import { brlTexto } from "../orders/pedido.regras";

/** Erro do módulo, com código e status HTTP (o controller responde no formato da casa). */
export class ErroDaApuracao extends Error {
  constructor(
    readonly codigo: string,
    mensagem: string,
    readonly http: number,
  ) {
    super(mensagem);
    this.name = "ErroDaApuracao";
  }
}

const COMPETENCIA = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** `AAAA-MM` válido (400 se não). */
export function competenciaDe(valor: unknown, nome: string): string {
  const t = typeof valor === "string" ? valor.trim() : "";
  if (!COMPETENCIA.test(t)) {
    throw new ErroDaApuracao(
      "ENTRADA_INVALIDA",
      `${nome}: informe o mês como AAAA-MM.`,
      400,
    );
  }
  return t;
}

/** Mês seguinte (`2026-12` → `2027-01`), sem relógio nem fuso. */
export function mesSeguinte(competencia: string): string {
  const [a, m] = competencia.split("-").map((x) => Number.parseInt(x, 10)) as [
    number,
    number,
  ];
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
}

/** Quantos meses de `de` até `ate`, contando os dois (`de` > `ate` = 0). */
export function mesesEntre(de: string, ate: string): number {
  const [a1, m1] = de.split("-").map((x) => Number.parseInt(x, 10)) as [
    number,
    number,
  ];
  const [a2, m2] = ate.split("-").map((x) => Number.parseInt(x, 10)) as [
    number,
    number,
  ];
  return Math.max(0, (a2 - a1) * 12 + (m2 - m1) + 1);
}

/** Período máximo da conta-corrente (proteção da leitura; o ano fiscal + folga). */
export const MESES_MAXIMOS = 24;

/**
 * Período da tela: `de`/`ate` em AAAA-MM; ausentes = os 12 meses até o mês de `hojeISO`. Datas de corte para a SQL:
 * `inicio` (1º dia de `de`) e `fimExclusivo` (1º dia do mês depois de `ate`).
 */
export function periodoDe(
  query: Record<string, unknown>,
  hojeISO: string,
): { de: string; ate: string; inicio: string; fimExclusivo: string } {
  const atual = hojeISO.slice(0, 7);
  const ate =
    query["ate"] === undefined || query["ate"] === ""
      ? atual
      : competenciaDe(query["ate"], "Até");
  let de: string;
  if (query["de"] === undefined || query["de"] === "") {
    let d = ate;
    for (let i = 0; i < 11; i++) d = mesAnterior(d);
    de = d;
  } else {
    de = competenciaDe(query["de"], "De");
  }
  if (de > ate) {
    throw new ErroDaApuracao(
      "ENTRADA_INVALIDA",
      "O mês inicial é depois do mês final.",
      400,
    );
  }
  if (mesesEntre(de, ate) > MESES_MAXIMOS) {
    throw new ErroDaApuracao(
      "ENTRADA_INVALIDA",
      `Escolha no máximo ${MESES_MAXIMOS} meses.`,
      400,
    );
  }
  return {
    de,
    ate,
    inicio: `${de}-01`,
    fimExclusivo: `${mesSeguinte(ate)}-01`,
  };
}

export function mesAnterior(competencia: string): string {
  const [a, m] = competencia.split("-").map((x) => Number.parseInt(x, 10)) as [
    number,
    number,
  ];
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}

const MESES = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];
/** `2026-11` → `nov/2026`. */
export function competenciaTexto(c: string): string {
  const [a, m] = c.split("-");
  return `${MESES[Number.parseInt(m ?? "1", 10) - 1] ?? m}/${a}`;
}

/** Percentual em texto decimal (até 4 casas) → `4,5%` / `12,25%` (sem zeros à direita além de nenhum). */
export function percentualTexto(t: string | null): string {
  if (t === null || t === "") return "—";
  const [int, frac = ""] = t.split(".");
  const f = frac.replace(/0+$/, "");
  return `${int}${f ? `,${f}` : ""}%`;
}

export const dinheiro = (t: string | null | undefined): string =>
  brlTexto(t ?? "0");

/**
 * Classe de cada nota na apuração (K1/K4). `fechada` e `orfa` vêm do fechamento (K2); as três últimas formam a FILA
 * «nota sem %» (T2): marca e mostra, nunca 0 silencioso nem recálculo automático.
 */
export const ROTULO_DA_CLASSE: Record<string, string> = {
  fechada: "Fechada",
  orfa: "Fechada · nota apagada depois do fechamento",
  apurado: "Prévia (% de hoje da indústria)",
  legado_v1: "Do sistema anterior (valor gravado na nota)",
  sem_valor: "Nota sem valor válido",
  v1_sem_pct: "Nota do sistema anterior sem % (ou % fora de 0–100)",
  industria_sem_pct: "Indústria sem % cadastrado (ou fora de 0–100)",
};
export const CLASSES_DA_FILA = [
  "sem_valor",
  "v1_sem_pct",
  "industria_sem_pct",
] as const;
export const CLASSES_QUE_FECHAM = ["apurado", "legado_v1"] as const;

/** Motivo da reabertura: obrigatório (5 a 300 caracteres). */
export function motivoDaReabertura(valor: unknown): string {
  const t = typeof valor === "string" ? valor.trim() : "";
  if (t.length < 5 || t.length > 300) {
    throw new ErroDaApuracao(
      "MOTIVO_OBRIGATORIO",
      "Para reabrir, escreva o motivo (5 a 300 caracteres).",
      422,
    );
  }
  return t;
}

/** Inteiro positivo do corpo/da query (400 se não). */
export function codigoDe(valor: unknown, nome: string): number {
  const t = typeof valor === "number" ? String(valor) : String(valor ?? "");
  if (!/^\d{1,9}$/.test(t.trim()) || Number.parseInt(t, 10) <= 0) {
    throw new ErroDaApuracao(
      "ENTRADA_INVALIDA",
      `${nome}: código inválido.`,
      400,
    );
  }
  return Number.parseInt(t, 10);
}

/** A situação da linha da conta-corrente em palavras (a tela só mostra). */
export function situacaoDaLinha(l: {
  fechada: boolean;
  fechado_em: string | null;
  fechado_por: string | null;
  pendentes: number;
  na_fila: number;
  orfas: number;
}): string {
  if (!l.fechada) {
    const fila =
      l.na_fila > 0
        ? ` · ${l.na_fila} ${l.na_fila === 1 ? "nota" : "notas"} na fila sem %`
        : "";
    return `Prévia (% de hoje)${fila}`;
  }
  const quem = l.fechado_por ? ` por ${l.fechado_por}` : "";
  const extras: string[] = [];
  if (l.pendentes > 0)
    extras.push(
      `${l.pendentes} ${l.pendentes === 1 ? "nota nova pendente" : "notas novas pendentes"}`,
    );
  if (l.orfas > 0)
    extras.push(
      `${l.orfas} ${l.orfas === 1 ? "nota apagada" : "notas apagadas"} depois do fechamento`,
    );
  return `Fechada em ${l.fechado_em ?? "—"}${quem}${extras.length ? ` · ${extras.join(" · ")}` : ""}`;
}
