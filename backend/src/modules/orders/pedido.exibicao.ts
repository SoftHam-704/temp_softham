/**
 * CAMPOS DE EXIBIÇÃO do Resumo financeiro (F8c, 08/11/2026) — ADITIVOS: nada aqui entra em gravação nem altera total, IPI ou
 * regra do legado. A tela do pedido não faz conta; o que o V1 mostrava no «Resumo Financeiro» (IPI e % de desconto) vem daqui.
 *
 *   ipi          = max(0, com_ipi − líquido)            (V1: `ped_totalipi − ped_totliq`; `totalipi` guarda o total COM IPI)
 *   desconto_pct = (bruto − líquido) / bruto × 100      (2 casas; 0.00 quando o bruto não é positivo)
 *
 * Aritmética em centavos (BigInt), sem ponto flutuante. Entrada = textos decimais já gravados/calculados (`::numeric::text`).
 */

const cent = (t: string | null | undefined): bigint => {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(t ?? "0").trim());
  if (!m) return 0n;
  const dec = (m[3] ?? "").padEnd(3, "0");
  let c = BigInt(m[2]! + dec.slice(0, 2));
  if (dec.charCodeAt(2) >= 53) c += 1n; // meio para cima na 3ª casa
  return m[1] === "-" ? -c : c;
};

const texto = (c: bigint): string => {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? "-" : ""}${a / 100n}.${String(a % 100n).padStart(2, "0")}`;
};

export interface ResumoFinanceiro {
  ipi: string;
  desconto_pct: string;
}

export function resumoFinanceiro(t: {
  bruto: string | null;
  liquido: string | null;
  com_ipi: string | null;
}): ResumoFinanceiro {
  const bruto = cent(t.bruto);
  const liq = cent(t.liquido);
  const comIpi = cent(t.com_ipi);
  const ipi = comIpi > liq ? comIpi - liq : 0n;
  // pct em centésimos de ponto percentual: (bruto − liq) * 10000 / bruto, arredondado meio-afastado-de-zero (negativo = acréscimo)
  // sinal separado: meio-afastado-de-zero também no negativo (acréscimo), como o `round` do SQL
  let pct = 0n;
  if (bruto > 0n) {
    const dif = bruto - liq;
    const mod = (dif < 0n ? -dif : dif) * 20000n;
    const q = (mod + bruto) / (2n * bruto);
    pct = dif < 0n ? -q : q;
  }
  return { ipi: texto(ipi), desconto_pct: texto(pct) };
}

/** `totais` com os campos de exibição acrescentados (nada dos três originais muda). */
export function totaisComResumo<
  T extends { bruto: string; liquido: string; com_ipi: string },
>(t: T): T & ResumoFinanceiro {
  return { ...t, ...resumoFinanceiro(t) };
}
