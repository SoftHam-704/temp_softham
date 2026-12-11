/* Textos das dicas (ⓘ e balões) do Radar de Vendas — português simples, na língua do REP.
   Regras: nenhum nome técnico (tabela, tenant, SQL, IA por trás, versão antiga), nenhuma palavra proibida da casa
   ("comissão") e só afirma o que a fila mede. O teste `radarDicas.test.ts` trava isso. */

export const DICAS = {
  kpiClientes:
    "Clientes que ainda compram de você (fizeram pedido nos últimos 90 dias, em qualquer indústria), mas deixaram de pedir uma marca há mais de 120 dias. Só clientes e indústrias ativos. Quem já passou de 90 dias sem comprar nada aparece em Atenção, na tela inicial.",
  kpiEmJogo:
    "Para cada marca largada: o valor médio de um pedido do cliente nessa marca × quantos pedidos ele deixou de fazer (no máximo 3). É uma régua para decidir por onde começar, não uma previsão de venda.",
  kpiMarcas:
    "Cada marca largada por um cliente conta uma vez: o mesmo cliente pode ter mais de uma. Só clientes e indústrias ativos.",
  placar:
    "Das marcas que já estavam paradas no dia 1º deste mês, quantas o cliente voltou a comprar de lá para cá e quanto essas compras somaram (pedidos e faturados, valor dos itens). Marcas que pararam depois do dia 1º não entram.",
  prioridade:
    "A posição do cliente nesta marca na fila: 1º é o mais urgente. Pesa o tempo parado e o valor que ele comprava. Ao filtrar a lista, a posição continua sendo a da fila inteira.",
  emJogo:
    "Quanto vale reconquistar esta marca: o valor médio de um pedido dele nela × quantos pedidos deixou de fazer (no máximo 3). Serve para ordenar a fila, não é previsão de venda.",
  jaRendeu:
    "Quanto este cliente já comprou desta marca em toda a história (pedidos e faturados, valor dos itens).",
  marca:
    "A indústria que ele largou, com o código dela. O número abaixo diz quantas OUTRAS marcas ativas ele ainda compra em dia.",
  outrasMarcas:
    "Quantas outras marcas ativas ele comprou nos últimos 120 dias. Se ainda compra outras, é venda cruzada: ele não sumiu, só deixou esta de lado.",
  ritmo:
    "Ritmo é de quanto em quanto tempo o cliente costumava pedir esta marca. A risca na barra é o 1× do ritmo; a barra enche até 3×. Passou da risca: ele já deveria ter pedido. Quem comprou só uma vez não tem ritmo.",
  corDoPonto: "Vermelho: parado há 240 dias ou mais. Âmbar: parado de 120 a 239 dias.",
  planoDeAtaque:
    "Atalhos para a fila: a marca em que mais dinheiro está parado entre vários clientes, e os clientes que compraram só uma vez e sumiram.",
  atalhoMarca:
    "Mostra só os clientes que largaram esta marca: a que concentra mais dinheiro parado entre vários clientes. Clique de novo para voltar à fila toda.",
  atalhoUnica:
    "Mostra só os clientes que compraram esta marca uma única vez e sumiram. Clique de novo para voltar à fila toda.",
  agruparCidade:
    "Ordena a fila por cidade e separa os grupos com uma linha, para você planejar a viagem. Clicar em outro cabeçalho reordena a lista.",
  ligar: "Liga para o telefone de ligação do cadastro do cliente.",
  ligarSem: "Este cliente não tem telefone de ligação cadastrado.",
  whatsapp:
    "Abre o WhatsApp do cliente com uma mensagem pronta, que você pode editar antes de enviar.",
  whatsappSem:
    "Este cliente não tem número de WhatsApp cadastrado (campo WhatsApp da ficha do cliente).",
  vouReconquistar:
    "Abre o registro de visita deste cliente: como foi, o motivo se ele não comprou e quando voltar a falar com ele. O retorno marcado vira uma promessa na sua agenda.",
  ultimaConversa:
    "Visitas e promessas registradas no RepOne. Ligações e mensagens de WhatsApp feitas fora dele não aparecem aqui.",
  produtos:
    "Os produtos que ele mais comprou desta marca, pelo valor. O código é o do catálogo da indústria.",
  outrasMarcasPainel:
    "As outras marcas que ele já comprou, com a data do último pedido de cada uma. Em dia: pediu nos últimos 120 dias.",
  ritmoPainel:
    "Quanto tempo ele deixa passar entre um pedido e outro desta marca (média), comparado com o tempo que já passou sem pedir.",
} as const;

/** Rótulo curto de cada coluna (o que o REP lê no cabeçalho). */
export const ROTULOS = {
  prioridade: "Prioridade",
  cliente: "Cliente",
  marca: "Marca parada",
  emJogo: "R$ em jogo",
  parado: "Parado há",
  acoes: "Ação",
} as const;
