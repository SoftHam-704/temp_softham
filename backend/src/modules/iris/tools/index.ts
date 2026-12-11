/**
 * Barrel das tools da IRIS-de-chat (F4 nomeadas + `registrar_lacuna`; F3
 * `consultar_dados_livre` permanece exportada, porém dormente). Não constrói o loop de chat (isso é F5) —
 * só organiza num só lugar as definições Anthropic-tool e os handlers, pra
 * quem for montar o loop não precisar caçar 7 imports espalhados.
 */
export {
  CONSULTAR_DADOS_LIVRE_TOOL,
  consultarDadosLivre,
} from "./consultar-dados-livre";
export { MINHA_CARTEIRA_TOOL, minhaCarteira } from "./minha-carteira";
export { MEUS_PEDIDOS_TOOL, meusPedidos } from "./meus-pedidos";
export { MINHAS_VENDAS_TOOL, minhasVendas } from "./minhas-vendas";
export { PANORAMA_VENDAS_TOOL, panoramaVendas } from "./panorama-vendas";
export {
  CLIENTES_NUNCA_COMPRARAM_TOOL,
  clientesNuncaCompraram,
} from "./clientes-nunca-compraram";
export {
  CLIENTES_QUE_SUMIRAM_TOOL,
  clientesQueSumiram,
} from "./clientes-que-sumiram";
export {
  CLIENTES_OCULTOS_TOOL,
  clientesOcultosEstatisticas,
} from "./clientes-ocultos-estatisticas";
export { ITENS_INEDITOS_TOOL, itensIneditos } from "./itens-ineditos";
export {
  CONSULTAR_VENDAS_PERIODO_TOOL,
  consultarVendasPeriodo,
} from "./consultar-vendas-periodo";
export { COMPARAR_ANOS_TOOL, compararAnos } from "./comparar-anos";
export {
  CONSULTAR_VENDAS_CRUZADO_TOOL,
  consultarVendasCruzado,
} from "./consultar-vendas-cruzado";
export { CURVA_ABC_TOOL, curvaAbc } from "./curva-abc";
export { CURVA_ABC_CRUZADA_TOOL, curvaAbcCruzada } from "./curva-abc-cruzada";
export { RANKING_CLIENTES_TOOL, rankingClientes } from "./ranking-clientes";
export {
  CONSULTAR_ITENS_PERIODO_TOOL,
  consultarItensPeriodo,
} from "./consultar-itens-periodo";
export { CONSULTAR_PEDIDOS_TOOL, consultarPedidos } from "./consultar-pedidos";
export {
  CONSULTAR_PEDIDOS_POR_ITEM_TOOL,
  consultarPedidosPorItem,
} from "./consultar-pedidos-por-item";
export {
  AGRUPAR_CLIENTES_REDE_TOOL,
  agruparClientesRede,
} from "./agrupar-clientes-rede";
export { ULTIMO_PRECO_TOOL, ultimoPreco } from "./ultimo-preco";
/* `minha_meta` APOSENTADA em 2026-08-29 (Hamilton: "a meta é sempre a da
   INDÚSTRIA"). Lia `vend_metas`, tabela vazia por desenho — não existe meta
   pessoal no RepOne. O arquivo fica no repo como registro do achado; o que
   a IRIS enxerga é só a de baixo. */
export { META_DA_INDUSTRIA_TOOL, metaDaIndustria } from "./meta-da-industria";
export { CATALOGO_TOOL, catalogo } from "./catalogo";
export { REGISTRAR_LACUNA_TOOL, registrarLacuna } from "./registrar-lacuna";
export { CLIENTES_EM_RISCO_TOOL, clientesEmRisco } from "./clientes-em-risco";
/* F5 do Fechamento do mês (25/11/2026): leitura do MESMO retorno de `GET /fechamento` — sem interruptor de pedido V2. */
export { FECHAMENTO_DO_MES_TOOL, fechamentoDoMes } from "./fechamento-do-mes";
/* Check-list dos cadastros (04/12/2026): o que falta preencher, em agregado — o mesmo da janela de Utilitários. */
export {
  PRONTIDAO_DOS_CADASTROS_TOOL,
  prontidaoDosCadastros,
} from "./prontidao-dos-cadastros";
export { REMOVER_ITENS_TOOL, removerItens } from "./remover-itens";
export { MESCLAR_ITENS_TOOL, mesclarItens } from "./mesclar-itens";
export {
  ATUALIZAR_DESCONTOS_TOOL,
  atualizarDescontos,
} from "./atualizar-descontos";
export {
  CADASTRAR_CADASTRO_TOOL,
  cadastrarCadastro,
} from "./cadastrar-cadastro";
export {
  INATIVAR_SEM_MOVIMENTO_TOOL,
  inativarSemMovimento,
} from "./inativar-sem-movimento";
/* F11 (Pedidos V2): 4 leituras + 1 GATED que só cria RASCUNHO. Atrás do interruptor `IRIS_TOOLS_PEDIDO_V2` (desligado). */
export {
  PEDIDOS_A_TRANSMITIR_TOOL,
  pedidosATransmitir,
} from "./pedidos-a-transmitir";
export {
  HISTORICO_DE_ENVIOS_TOOL,
  historicoDeEnvios,
} from "./historico-de-envios";
export {
  ENVIOS_PENDENTES_DE_DECISAO_TOOL,
  enviosPendentesDeDecisao,
} from "./envios-pendentes-de-decisao";
export {
  EXPLICAR_PRECO_ITEM_TOOL,
  explicarPrecoItem,
} from "./explicar-preco-item";
export {
  PREPARAR_RASCUNHO_PEDIDO_TOOL,
  prepararRascunhoPedido,
} from "./preparar-rascunho-pedido";
export { toolsDePedidoV2Ligadas } from "./_pedido-v2";
export { podeConfirmar, marcarPrevia } from "./leiDaEscrita";
export type { ToolContext } from "./ctx";
