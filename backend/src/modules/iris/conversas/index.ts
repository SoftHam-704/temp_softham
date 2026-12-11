/**
 * Porta de acesso às conversas guardadas da IRIS (F6a) + a ligação no chat e nas rotas (F6b).
 *
 * F6a: as sete funções que leem/escrevem `iris_conversa`/`iris_turno` e a única regra de visibilidade.
 * F6b: o interruptor (`IRIS_CONVERSAS`, desligado), o `Quem` (uma função para chat e rotas), a ligação do chat, as três
 * rotas e a manutenção agendada. Com o interruptor desligado, nada disto roda — nem consulta, nem evento, nem coluna.
 */
export {
  concluirTurno,
  esconderConversa,
  historicoParaModelo,
  lerConversa,
  listarConversas,
  recuperarInterrompidos,
  reservarTurno,
} from "./servico";

export {
  tituloVisivel,
  turnoVisivel,
  type TurnoParaVisibilidade,
  type UsoDaVisibilidade,
} from "./visibilidade";

export {
  caminhoDeConversasAtivo,
  conversasLigado,
  rotaDeConversasAtiva,
} from "./interruptor";

export { montarQuem } from "./quem";

export {
  abrirTurno,
  comRegistro,
  concluirDoChat,
  eventosDaReproducao,
  mensagensDoHistorico,
  type Abertura,
  type ColetorComRegistro,
  type Recusa,
} from "./noChat";

export { criarRotasDeConversas, type DependenciasDaRota } from "./rota";

export {
  _zerarManutencaoParaTeste,
  configManutencao,
  executarManutencao,
  iniciarManutencaoDasConversas,
  pararManutencaoDasConversas,
  type ResultadoManutencao,
} from "./processo";

export type {
  CodigoDeErro,
  ConclusaoDoTurno,
  ConversaDaLista,
  ConversaLida,
  Desfecho,
  Escopo,
  EstadoDoTurno,
  PedidoDeReserva,
  PoolDeConversas,
  PreviaDoTurno,
  Quem,
  Resposta,
  ResultadoDaReserva,
  TurnoDoHistorico,
  TurnoGuardado,
} from "./tipos";
