import type { AnaliseChurn } from "./churn.service";

/**
 * Contas da janela "Carteira em Risco" que saíram da tela (E2 dos Mapas, 21/11/2026): o % que a concentração
 * representa do risco da carteira inteira e o total de clientes em risco ("X de Y clientes ativos"). Portadas
 * literalmente da janela (`CarteiraRiscoWindow.tsx`); o oráculo de paridade (`__tests__/carteira.derivados.test.ts`)
 * é a cópia congelada do código antigo. A tela só exibe (lei da casa: a tela nunca calcula).
 *
 * Campos ADITIVOS na resposta de `GET /churn/carteira`: `resumo.concentracao.percentual` e `resumo.emRiscoClientes`.
 * Nada do contrato antigo muda; a IRIS e o roteiro (que leem `analisarChurn` direto) nem os veem.
 */

/** "N clientes concentram X% disso": X é o valor dos N sobre o risco da carteira INTEIRA, em inteiro. */
export function percentualDaConcentracao(
  valor: number,
  valorEmRiscoTotal: number,
): number {
  return Math.round((valor / valorEmRiscoTotal) * 100);
}

/** Quantos clientes estão em risco (os quatro estados de risco somados). */
export function totalEmRisco(
  r: Pick<
    AnaliseChurn["resumo"],
    "sangrando" | "encolhendo" | "atrasados" | "perdidos"
  >,
): number {
  return r.sangrando + r.encolhendo + r.atrasados + r.perdidos;
}

export type ResumoDaCarteira = Omit<AnaliseChurn["resumo"], "concentracao"> & {
  concentracao: {
    clientes: number;
    valor: number;
    /** % do risco da carteira inteira que esses clientes concentram. */
    percentual: number;
  } | null;
  /** Clientes em risco (sangrando + encolhendo + atrasados + perdidos). */
  emRiscoClientes: number;
};

/** A análise do serviço com os dois campos derivados acrescentados ao `resumo` (tudo o mais, intacto). */
export function comDerivadosDaCarteira(
  analise: AnaliseChurn,
): Omit<AnaliseChurn, "resumo"> & { resumo: ResumoDaCarteira } {
  const r = analise.resumo;
  return {
    ...analise,
    resumo: {
      ...r,
      concentracao: r.concentracao
        ? {
            ...r.concentracao,
            percentual: percentualDaConcentracao(
              r.concentracao.valor,
              r.valorEmRiscoTotal,
            ),
          }
        : null,
      emRiscoClientes: totalEmRisco(r),
    },
  };
}
