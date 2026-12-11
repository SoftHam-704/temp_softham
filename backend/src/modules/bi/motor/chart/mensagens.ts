/**
 * O que dizer ao usuário para cada falha do "peça em português" — sempre com a saída: os seletores continuam funcionando.
 * Linguagem de produto: nenhum nome de provedor ou de sistema interno chega à tela.
 */
export const MENSAGEM_DE_FALHA: Record<string, string> = {
  sem_chave: "A pergunta em português ainda não está ligada. Monte o gráfico pelos seletores.",
  teto_minuto: "Muitos pedidos em pouco tempo. Espere um instante ou use os seletores.",
  teto_dia: "O limite diário de pedidos em português foi atingido. Use os seletores.",
  timeout: "A resposta demorou demais. Tente de novo ou use os seletores.",
  rede: "Não consegui falar com o serviço de perguntas agora. Use os seletores.",
  "5xx": "O serviço de perguntas está com problema agora. Use os seletores.",
  "4xx_chave":
    "O servidor não conseguiu se identificar no serviço de perguntas. Avise quem cuida do sistema. Use os seletores.",
  "4xx_limite":
    "O serviço de perguntas pediu para esperar um pouco. Tente em instantes ou use os seletores.",
  "4xx_contrato": "O pedido foi recusado. Reescreva a frase ou use os seletores.",
  ilegivel: "A resposta veio num formato que não entendi. Use os seletores.",
};
