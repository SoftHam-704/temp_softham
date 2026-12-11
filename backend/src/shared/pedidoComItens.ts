/**
 * PEDIDO SEM ITENS NÃO CONTA PARA NADA (Hamilton, decisão (a), 2026-11-06).
 *
 * Desde a F7 o REP pode gravar um pedido P/F com `itens: []` (rev. 4: grava com aviso), e o legado já tem 97 assim no
 * lab. Um pedido sem uma linha em `itens_ped` não é venda nem atividade: não pode mover `ultima_compra`, a régua de
 * 90/180 dias, o churn, a proposta de inativação, contagem, ticket médio ou "hoje" da base. O BI já se protegia
 * (`bi.controller.ts`, `EXISTS … itens_ped`); este é o MESMO predicado, num lugar só, para os demais leitores que
 * contam/agregam pelo CABEÇALHO `pedidos` (achado I-2 do parecer do revisor da F7 rev. 4).
 *
 * O que NÃO usa isto: a LISTAGEM do REP. A grade de pedidos (`GET /orders`) continua mostrando o pedido vazio (o REP
 * precisa enxergá-lo para completar ou excluir) — só a MÉTRICA e a ATIVIDADE o ignoram. A IRIS NÃO tem listagem própria:
 * `v_iris_pedidos` (e `meus_pedidos`, `consultar_pedidos`) só traz P/F COM itens, por decisão do Hamilton (06/11/2026).
 *
 * `ite_pedido` NÃO é único (o mesmo número existe em indústrias diferentes): a amarra é sempre pelos DOIS campos.
 * Índice que serve: `itens_ped(ite_pedido, ite_industria)`.
 */

/** `alias` é identificador de SQL escrito no código (`p`, `pedidos`…), nunca entrada de usuário — validado mesmo assim. */
export function pedidoTemItensSQL(alias = "p"): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(alias)) {
    throw new Error(`alias de pedido inválido: ${alias}`);
  }
  return `EXISTS (SELECT 1 FROM itens_ped i_ci WHERE i_ci.ite_pedido = ${alias}.ped_pedido AND i_ci.ite_industria = ${alias}.ped_industria)`;
}

/**
 * 🔴 VENDA COM DATA FUTURA NÃO CONTA (Hamilton, D-PF-05, 25/11/2026). Predicado do teto: `<alias>.ped_data <= CURRENT_DATE`.
 *
 * Medido na F0 do Fechamento (`war-games/plano-fechamento/outputs/F0-medicoes.md`, item 1): UM pedido P digitado com data
 * de 17/12/2026 virou o "hoje" do churn para todos e adiantou a Carteira em Risco em 23 dias (113 de 585 ativos mudavam de
 * classe; R$ em risco 2.440.247 em vez de 1.334.248). O pedido continua no banco e na listagem; só sai das CONTAS (o "hoje"
 * e as linhas que o churn/roteiro somam). `ped_data` é `date`, então `<= CURRENT_DATE` inclui o dia de hoje inteiro.
 */
export function vendaAteHojeSQL(alias = "p"): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(alias)) {
    throw new Error(`alias de pedido inválido: ${alias}`);
  }
  return `${alias}.ped_data <= CURRENT_DATE`;
}

/**
 * Escalar: a data do pedido mais recente — COM itens e NÃO futura — dentre os que satisfazem `onde` (SQL escrito no
 * código, com colunas qualificadas por `p.`). É o "hoje da base" de churn/BI/painel/roteiro/estatísticas.
 *
 * O teto (`vendaAteHojeSQL`) mora AQUI, não em cada chamador (D-PF-05): antes, o BI, a meta e o panorama passavam
 * `ped_data <= CURRENT_DATE` no `onde` e o churn, o roteiro e a grade de pedidos não — e eram esses três que pulavam para
 * 17/12. Escolha registrada (coordenação, 25/11/2026): "hoje" = o último dia com venda que NÃO está no futuro, ou seja
 * `LEAST(CURRENT_DATE, max(ped_data) FILTER (WHERE ped_data <= CURRENT_DATE))` — e não `CURRENT_DATE` puro: entre um
 * sync e outro a base atrasa, e o relógio puro deixaria todo cliente um dia mais parado a cada dia sem sync (medido: 14
 * clientes mudam de classe por um único dia). Com o filtro no WHERE o `LEAST` é redundante; a única diferença é a base
 * SEM venda nenhuma, que continua devolvendo NULL (contrato de sempre), não a data do relógio.
 *
 * Por que não `MAX(ped_data)`: com o EXISTS ao lado o planner lê TODOS os candidatos (medido no lab, 7 mil pedidos:
 * 67 ms contra 0,08 ms sem o filtro). `ORDER BY ped_data DESC LIMIT 1` anda o índice de `ped_data` de trás para a frente
 * e para no primeiro que tem item (0,1 ms). `IS NOT NULL` porque DESC põe NULL primeiro e MAX os ignorava. Sem linha
 * nenhuma o subselect devolve NULL — igual ao MAX de antes.
 */
export function ultimaDataDeVendaSQL(onde: string): string {
  return `(SELECT p.ped_data FROM pedidos p WHERE ${onde} AND p.ped_data IS NOT NULL AND ${vendaAteHojeSQL("p")} AND ${pedidoTemItensSQL("p")} ORDER BY p.ped_data DESC LIMIT 1)`;
}
