/**
 * A regra ÚNICA de quem SAI das estatísticas de inatividade/cobertura.
 *
 * Portada do V1 (`shared/utils/cliente-ativo.ts`) no porte das tools da IRIS,
 * 2026-08-28. É regra de NEGÓCIO, não filtro técnico — por isso mora aqui e
 * não copiada dentro de cada consulta.
 *
 * Um cliente é EXCLUÍDO das análises de inatividade quando:
 *   · é FILIAL DE REDE (`cli_atuacao = 'FILIAL'`) — filial não compra; quem
 *     compra é o CD da rede. Contá-la como "parada" enche o relatório de
 *     falso churn e faz o REP ligar para quem nunca teve autonomia de compra;
 *   · está marcado para ignorar (`cli_ignora_estat`) — fora de escopo por
 *     decisão do próprio REP.
 *
 * ⚠️ NÃO usar em relatório de VENDA. Lá quem não comprou já não aparece, e
 * aplicar este filtro esconderia faturamento real de uma filial que comprou.
 * A distinção é a mesma da memória `filtro-ativos-analises`: "agir agora"
 * filtra, dinheiro histórico nunca.
 */
export function contaNasEstatisticas(alias = "c"): string {
  return `(${alias}.cli_atuacao IS DISTINCT FROM 'FILIAL' AND COALESCE(${alias}.cli_ignora_estat, false) = false)`;
}

/**
 * A MESMA regra, sobre `v_iris_clientes` — o único caminho das tools da IRIS.
 *
 * O pool da IRIS é read-only e **não alcança a tabela `clientes` crua**
 * (`permission denied for table clientes`, medido em 2026-08-28 ao portar a
 * primeira tool). Isso não é obstáculo, é a trava funcionando: as tools veem
 * o banco só pelas views, que já carregam o escopo do vendedor.
 *
 * A view expõe os dois campos com nome próprio — `atuacao` e
 * `ignora_estatistica` —, então a regra atravessa sem perder nada.
 */
export function contaNasEstatisticasView(alias = "v"): string {
  return `(${alias}.atuacao IS DISTINCT FROM 'FILIAL' AND COALESCE(${alias}.ignora_estatistica, false) = false)`;
}

/** O inverso, sobre a view — para a lista de "clientes ocultos". */
export function ocultoDasEstatisticasView(alias = "v"): string {
  return `(${alias}.atuacao = 'FILIAL' OR COALESCE(${alias}.ignora_estatistica, false) = true)`;
}

/**
 * O inverso: quem está OCULTO das estatísticas.
 *
 * Existe porque um REP pediu exatamente essa lista ("mande a relação de todos
 * os clientes ocultos das estatísticas") — a regra que esconde precisa ser
 * auditável por quem depende dela.
 */
export function ocultoDasEstatisticas(alias = "c"): string {
  return `(${alias}.cli_atuacao = 'FILIAL' OR COALESCE(${alias}.cli_ignora_estat, false) = true)`;
}
