/**
 * Traduz o segmento FALADO ("linha pesada", "4x4", "trator") para a coluna da
 * view de produtos.
 *
 * ── Trazido do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/shared/utils/segmento-produto.ts`, que nasceu em
 * 2026-07-01 para não duplicar o mapeamento entre a IRIS e os relatórios.
 *
 * ── Por que um mapa, e não o texto do usuário na SQL ──────────────────────
 * O nome da coluna sai SEMPRE deste whitelist — nunca de interpolação da
 * entrada. É o que impede `segmento: "leve; DROP TABLE"` de virar SQL. Quem
 * não bater com nenhuma chave recebe `null`, e a tool decide o que fazer com
 * isso (ignorar o filtro ou recusar), em vez de montar query com lixo.
 *
 * ── O vocabulário é o do REP, não o do banco ──────────────────────────────
 * "4x4", "fora de estrada" e "offroad" são a mesma linha; "trator" e "obras"
 * são a linha amarela. O REP fala como fala — quem tem que se adaptar é o
 * código. Acentuação e caixa também não contam.
 *
 * ⚠️ As colunas aqui são as da VIEW `v_iris_produtos` (`linha_leve`,
 * `linha_pesada`…), não as da tabela crua do V1 (`pro_linhaleve`). O pool da
 * IRIS não alcança a tabela.
 */

/** Whitelist: chave canônica → coluna boolean em `v_iris_produtos`. */
const COLUNA_POR_SEGMENTO: Record<string, string> = {
  leve: "linha_leve",
  pesada: "linha_pesada",
  agricola: "linha_agricola",
  utilitarios: "linha_utilitarios",
  offroad: "linha_offroad",
  motocicletas: "linha_motocicletas",
};

/** Os segmentos que a view expõe hoje — para descrever a tool ao modelo. */
export const SEGMENTOS_VALIDOS = Object.keys(COLUNA_POR_SEGMENTO);

/**
 * Normaliza o jeito que o REP fala e devolve a coluna, ou `null` se não
 * reconhecer.
 *
 * ⚠️ A linha AMARELA (trator/obras) existe no V1 (`pro_linhaamarela`) mas NÃO
 * na `v_iris_produtos`. Devolver `null` aqui é deliberado: melhor a tool dizer
 * que não sabe filtrar do que filtrar por outra coisa e o REP tomar a lista
 * errada por certa.
 */
export function segmentoParaColuna(
  segmentoRaw: string | null | undefined,
): string | null {
  if (!segmentoRaw) return null;
  const seg = String(segmentoRaw)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();

  const chave = seg.includes("pesad")
    ? "pesada"
    : seg.includes("leve")
      ? "leve"
      : seg.includes("agric")
        ? "agricola"
        : seg.includes("utilit") ||
            seg.includes("pickup") ||
            seg.includes("suv") ||
            seg.includes("camionete")
          ? "utilitarios"
          : seg.includes("moto")
            ? "motocicletas"
            : seg.includes("offroad") ||
                seg.includes("off road") ||
                seg.includes("4x4") ||
                seg.includes("fora de estrada")
              ? "offroad"
              : null;

  return chave ? (COLUNA_POR_SEGMENTO[chave] ?? null) : null;
}
