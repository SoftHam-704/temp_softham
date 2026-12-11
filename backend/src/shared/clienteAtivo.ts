/**
 * Regra ÚNICA de exclusão de cliente dos relatórios de inatividade/estatística —
 * espelha RepOne/backend/src/shared/utils/cliente-ativo.ts VERBATIM. Extraído de
 * `crm.controller.ts` pro `shared/` quando o BI (Portal Home) virou a 2ª ocorrência
 * da mesma função (regra da casa: não duplicar — mesmo precedente de `scope.ts`).
 */
export function excluiInativoSQL(alias = "c"): string {
  return `(${alias}.cli_atuacao IS DISTINCT FROM 'FILIAL' AND COALESCE(${alias}.cli_ignora_estat, false) = false)`;
}

/**
 * Cliente ATIVO de verdade (Hamilton, 2026-07-07) — regra DIFERENTE de
 * `excluiInativoSQL` acima (aquela recorta FILIAL+ignora_estat, universo de
 * estatística; esta é o status ativo/inativo do cadastro). Campo `cli_tipopes`
 * ('A'=ativo, 'I'=inativo) — nome herdado do Firebird, confiar. Usar em sinais de
 * "estado atual / com quem agir AGORA" (balde vermelho); NUNCA em agregado de
 * histórico/dinheiro — venda que aconteceu é fato imutável (balde verde).
 */
export function clienteAtivoSQL(alias = "c"): string {
  return `${alias}.cli_tipopes = 'A'`;
}

/**
 * Cliente ENDEREÇÁVEL — o que o REP consegue visitar, ligar ou cobrar.
 *
 * ── O caso (medido em produção, 14/09/2026) ──────────────────────────────
 * A lista "clientes que compraram em 2025 e sumiram em 2026" trouxe, entre 30
 * linhas, uma que NÃO é cliente:
 *
 *     cliente: "INATIVOS" · cnpj: "01" · uf: "" · valor: R$ 41.586,69
 *
 * É um agrupador do legado ("CLIENTES INATIVOS COM PEDIDOS", como o comentário
 * do churn já registrava). Ele ocupa uma das 30 posições, entra no valor
 * perdido, e o REP não pode agir sobre ele — não há para quem ligar.
 *
 * ── O critério é o do churn, não um novo ─────────────────────────────────
 * `churn.service.ts` já tinha tropeçado nisto e cravou a régua: só vale CNPJ
 * COMPLETO, 14 dígitos. Lá era para não colar clientes distintos sob a raiz
 * '01'; aqui é para não listar como cliente quem não é. **Mesmo teste, dois
 * usos** — e é por isso que ele sobe para o `shared/` agora, em vez de virar
 * a segunda cópia: é o precedente desta casa (ver o cabeçalho do arquivo).
 *
 * ── O que ele NÃO é ──────────────────────────────────────────────────────
 * Não é validação de CNPJ (dígito verificador) — cadastro legado tem CNPJ
 * inválido de verdade, e recusar por isso esconderia cliente real. O teste é
 * de COMPRIMENTO: quem tem 14 dígitos é endereçável; `01` não é ninguém.
 *
 * ⚠️ Vale em lista de "agir agora" (quem sumiu, quem nunca comprou, roteiro).
 * NUNCA em agregado de dinheiro: a venda daquele agrupador aconteceu e o
 * faturamento do período continua sendo o que foi — a mesma régua dos dois
 * baldes que governa `clienteAtivoSQL`.
 */
export function clienteEnderecavelSQL(coluna = "cnpj"): string {
  return `length(regexp_replace(COALESCE(${coluna}, ''), '[^0-9]', '', 'g')) = 14`;
}

/**
 * Indústria (fornecedor) ATIVA de verdade (Hamilton, 2026-07-07). Campo
 * `for_tipo2`: 'I' = inativada (o "Inativar" da ficha grava isso); ativo é 'A' OU
 * NULL (cadastro legado nem sempre preenche o default) — por isso `IS DISTINCT
 * FROM 'I'`, nunca `= 'A'`. Mesma régua do cliente: só entra em sinais sobre
 * marca/indústria específica no balde vermelho (ex.: o bug AUTOIMPACT — marca
 * aposentada de propósito não pode soar como "cliente largou a marca").
 */
export function industriaAtivaSQL(alias = "f"): string {
  return `${alias}.for_tipo2 IS DISTINCT FROM 'I'`;
}
