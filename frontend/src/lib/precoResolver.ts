// ─────────────────────────────────────────────────────────────────────────────
// precoResolver.ts — resolver CANÔNICO de preço do V2 (fonte única).
//
// Espelha a matemática do resolver V1 (`backend/src/shared/utils/preco-resolver.ts`,
// validado por Hamilton 2026-05-22) e aplica a POLÍTICA DE 2 CAMADAS reconciliada
// com Hamilton em 2026-07-05 (corpus: modulo-industrias.md), com a CORREÇÃO do V2:
//
//   ① menor-preço LIGADO (por indústria, ex.: Riosulense) — PREVALECE:
//      calcula os 3 finais (bruto c/ desconto, especial c/ desconto, promo seco)
//      e vence o MENOR. Ignora canal.
//   ② menor-preço DESLIGADO (padrão) — por CANAL do cliente:
//      • VAREJO (comum):      PROMO → ESPECIAL → BRUTO   (V2 usa especial; V1 pulava)
//      • DISTRIBUIDOR (Polo): ESPECIAL → PROMO → BRUTO   (especial aceita desconto)
//
// Promo/líquido NUNCA aceita desconto. Bruto e especial aceitam a cascata.
// Regra não-negociável (herdada do V1): todo cálculo de preço unitário do V2
// passa por AQUI — nunca reimplementar a fórmula noutro arquivo.
// ─────────────────────────────────────────────────────────────────────────────

export type Canal = "varejo" | "distribuidor";
export type Camada = "menor-preco" | "varejo" | "distribuidor";

export interface PrecosProduto {
  bruto: number;
  promo: number;
  especial: number;
  /** `itab_descontoadd` — % extra da tabela, entra como +1 na cascata (nunca sobre promo). */
  descontoAdd?: number;
  /** Indústrias que cobram por peso (preço por kg). Sobrepõe a base c/ desconto. */
  precoPeso?: number;
  pesoProduto?: number;
}

export interface OpcoesResolver {
  canal: Canal;
  /** Cascata de descontos do cliente (percentuais; 5 = 5%). */
  descontos: number[];
  /** `for_usa_menor_preco` da indústria. */
  menorPreco?: boolean;
}

export interface Candidato {
  label: string;
  preco: number;
  venceu: boolean;
}

export interface PrecoResolvido {
  /** Preço unitário final, 2 casas. */
  preco: number;
  /** Preço-base (listado) escolhido, antes da cascata. */
  base: number;
  baseLabel: string;
  /** TRUE quando a base é promo (líquido absoluto, sem desconto). */
  isPromo: boolean;
  descontosAplicados: number[];
  camada: Camada;
  motivo: string;
  /** Só no menor-preço: os finais comparados. */
  candidatos?: Candidato[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function cascata(base: number, descontos: number[]): { preco: number; aplicados: number[] } {
  let preco = base;
  const aplicados: number[] = [];
  for (const d of descontos)
    if (d > 0) {
      preco *= 1 - d / 100;
      aplicados.push(d);
    }
  return { preco: round2(preco), aplicados };
}

export function resolverPreco(p: PrecosProduto, o: OpcoesResolver): PrecoResolvido {
  const bruto = Number(p.bruto) || 0;
  const promo = Number(p.promo) || 0;
  const especial = Number(p.especial) || 0;
  const descontoAdd = Number(p.descontoAdd) || 0;
  const precoPeso = Number(p.precoPeso) || 0;
  const pesoProduto = Number(p.pesoProduto) || 0;

  const descs = descontoAdd > 0 ? [...o.descontos, descontoAdd] : o.descontos;
  // Preço por peso sobrepõe a base COM desconto (bruto/especial), fiel ao V1.
  const baseDesc = (listado: number) =>
    precoPeso > 0 && pesoProduto > 0 ? precoPeso * pesoProduto : listado;

  const comDesc = (
    listado: number,
    label: string,
    camada: Camada,
    motivo: string,
  ): PrecoResolvido => {
    const c = cascata(baseDesc(listado), descs);
    return {
      preco: c.preco,
      base: listado,
      baseLabel: label,
      isPromo: false,
      descontosAplicados: c.aplicados,
      camada,
      motivo,
    };
  };
  const promoSeco = (camada: Camada, motivo: string): PrecoResolvido => ({
    preco: round2(promo),
    base: promo,
    baseLabel: "Promoção (líquido)",
    isPromo: true,
    descontosAplicados: [],
    camada,
    motivo,
  });
  const vazio = (camada: Camada): PrecoResolvido => ({
    preco: 0,
    base: 0,
    baseLabel: "—",
    isPromo: false,
    descontosAplicados: [],
    camada,
    motivo: "Nenhum preço informado.",
  });

  // ── ① Camada menor-preço (por indústria) — PREVALECE ──
  if (o.menorPreco) {
    const cand: (Candidato & { base: number; isPromo: boolean; aplicados: number[] })[] = [];
    if (bruto > 0) {
      const c = cascata(baseDesc(bruto), descs);
      cand.push({
        label: "Bruto",
        preco: c.preco,
        venceu: false,
        base: bruto,
        isPromo: false,
        aplicados: c.aplicados,
      });
    }
    if (especial > 0) {
      const c = cascata(baseDesc(especial), descs);
      cand.push({
        label: "Especial",
        preco: c.preco,
        venceu: false,
        base: especial,
        isPromo: false,
        aplicados: c.aplicados,
      });
    }
    if (promo > 0)
      cand.push({
        label: "Promoção (líquido)",
        preco: round2(promo),
        venceu: false,
        base: promo,
        isPromo: true,
        aplicados: [],
      });
    if (cand.length === 0) return vazio("menor-preco");
    const venc = cand.reduce((a, b) => (b.preco < a.preco ? b : a));
    venc.venceu = true;
    return {
      preco: venc.preco,
      base: venc.base,
      baseLabel: venc.label,
      isPromo: venc.isPromo,
      descontosAplicados: venc.aplicados,
      camada: "menor-preco",
      motivo: `Menor-preço da indústria: vence o menor final (${venc.label}).`,
      candidatos: cand.map((c) => ({ label: c.label, preco: c.preco, venceu: c.venceu })),
    };
  }

  // ── ② Camada por canal ──
  if (o.canal === "distribuidor") {
    if (especial > 0)
      return comDesc(
        especial,
        "Especial",
        "distribuidor",
        "Distribuidor prioriza o especial (aceita desconto).",
      );
    if (promo > 0)
      return promoSeco("distribuidor", "Sem especial: promoção (líquido, não desconta).");
    return comDesc(
      bruto,
      "Bruto",
      "distribuidor",
      "Sem especial nem promoção: bruto com desconto.",
    );
  }
  // varejo (cliente comum)
  if (promo > 0)
    return promoSeco("varejo", "Varejo: promoção (líquido) vence primeiro, sem desconto.");
  if (especial > 0)
    return comDesc(especial, "Especial", "varejo", "Varejo sem promoção: especial com desconto.");
  return comDesc(bruto, "Bruto", "varejo", "Varejo sem promoção nem especial: bruto com desconto.");
}
