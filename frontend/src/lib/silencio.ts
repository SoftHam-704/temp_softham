/* ============================================================
   SILÊNCIO — quantos dias o cliente está sem comprar, e em que faixa
   da RÉGUA ÚNICA da casa cai (a mesma do BI e da home, F-68):
     · mais de 180 dias  = INATIVO
     · 90 dias ou mais   = ATENÇÃO (cliente ainda ativo, esfriando)
     · abaixo de 90      = recente
   Função pura: sem rede, sem "agora" escondido (o hoje entra por parâmetro).
   O dado de entrada é a data da última compra (pedidos P ou F) que o backend
   entrega em `GET /clients` (`ultima_compra`, texto AAAA-MM-DD calculado no SQL,
   sem fuso) e em `GET /clients/:id/historico` — esta lib não calcula venda.
   ============================================================ */

export const LIMITE_ATENCAO_DIAS = 90;
export const LIMITE_INATIVO_DIAS = 180;

export type FaixaSilencio = "recente" | "atencao" | "inativo" | "nunca";

/**
 * Data (AAAA-MM-DD) a partir do que a API devolve. O servidor serializa `date` do
 * Postgres como ISO com hora ("2026-10-29T04:00:00.000Z": meia-noite local do servidor,
 * UTC-4); o dia certo é o do prefixo. Qualquer coisa que não seja data válida → null.
 */
export function dataISO(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (!m) return null;
  const [, y, mo, d] = m;
  const t = Date.UTC(Number(y), Number(mo) - 1, Number(d));
  const chk = new Date(t);
  if (
    chk.getUTCFullYear() !== Number(y) ||
    chk.getUTCMonth() !== Number(mo) - 1 ||
    chk.getUTCDate() !== Number(d)
  )
    return null;
  return `${y}-${mo}-${d}`;
}

/** Dias corridos entre a data (AAAA-MM-DD) e o dia de `hoje` (calendário local, sem horário de verão no meio). */
export function diasDesde(iso: string, hoje: Date = new Date()): number {
  const [y, m, d] = iso.split("-").map(Number);
  const dataUTC = Date.UTC(y, m - 1, d);
  const hojeUTC = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.max(0, Math.round((hojeUTC - dataUTC) / 86400000));
}

/** Faixa da régua. `null` = o cliente nunca comprou (não é inatividade: é aquisição). */
export function faixaDoSilencio(dias: number | null): FaixaSilencio {
  if (dias == null) return "nunca";
  if (dias > LIMITE_INATIVO_DIAS) return "inativo";
  if (dias >= LIMITE_ATENCAO_DIAS) return "atencao";
  return "recente";
}

/** "hoje" · "1 dia" · "134 dias" · "1 ano e 2 meses" (a partir de 365). */
export function textoSilencio(dias: number | null): string {
  if (dias == null) return "nunca comprou";
  if (dias === 0) return "hoje";
  if (dias === 1) return "1 dia";
  if (dias < 365) return `${dias} dias`;
  const anos = Math.floor(dias / 365);
  const meses = Math.floor((dias - anos * 365) / 30);
  const a = anos === 1 ? "1 ano" : `${anos} anos`;
  if (meses === 0) return a;
  return `${a} e ${meses === 1 ? "1 mês" : `${meses} meses`}`;
}

/** Rótulo curto de cada faixa (o texto que o REP lê ao lado do número). */
export const ROTULO_FAIXA: Record<FaixaSilencio, string> = {
  recente: "Comprando",
  atencao: "Atenção · 90 dias ou mais",
  inativo: "Inativo · mais de 180 dias",
  nunca: "Nunca comprou",
};

/** AAAA-MM-DD → DD/MM/AAAA (sem passar por `Date`: não escorrega de dia por fuso). */
export function fmtDataBR(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** Sinais do tema: teal = ok/ativo, âmbar = alerta, vermelho = risco. */
export const TOM_SILENCIO: Record<FaixaSilencio, { texto: string; ponto: string; faixa: string }> =
  {
    recente: { texto: "text-iris", ponto: "bg-iris", faixa: "border-iris/35 bg-iris/10" },
    atencao: {
      texto: "text-attention",
      ponto: "bg-attention",
      faixa: "border-attention/40 bg-attention/10",
    },
    inativo: { texto: "text-risk", ponto: "bg-risk", faixa: "border-risk/40 bg-risk/10" },
    nunca: {
      texto: "text-foreground/75",
      ponto: "bg-foreground/40",
      faixa: "border-white/15 bg-white/[0.04]",
    },
  };

/**
 * Valor de ORDENAÇÃO da coluna Silêncio: dias desde a última compra. Critério explícito (Hamilton, F6-dbgrid):
 * quem NUNCA comprou (`null`) é o mais silencioso de todos e quem a rota não trouxe (`undefined`) vem junto —
 * ambos valem +Infinity, então no "mais silenciosos primeiro" abrem a lista e, entre si, empatam (ordem original).
 */
export function valorOrdemSilencio(
  iso: string | null | undefined,
  hoje: Date = new Date(),
): number {
  return iso ? diasDesde(iso, hoje) : Number.POSITIVE_INFINITY;
}
