/**
 * Funções PURAS da fila "Carteira em risco": a linha de números, a mensagem de WhatsApp e a matriz do Excel.
 *
 * A regra de risco (estado, ritmo, valor) mora no BACKEND (`churn.service.ts`) e a tela não a recalcula — aqui só se
 * APRESENTA o que veio. A mensagem é texto FIXO por estado (não é redação de IA, e o código não finge o contrário):
 * fala só de fato (dias desde o último pedido) e nunca de preço, desconto ou comissão — o REP vende PELA indústria
 * e condição comercial é política dela, não promessa do REP.
 */
import type { Matriz } from "./pivot/paraMatriz";

export interface ItemFila {
  clienteId?: number;
  nome: string;
  cidade: string | null;
  uf: string | null;
  estado: string;
  ritmoDias: number | null;
  diasParado: number | null;
  compras: number;
  quedaVolume: number | null;
  valorEmRisco: number;
  motivo: string;
  telefone?: string | null;
}

export const ROTULO_ESTADO: Record<string, string> = {
  SANGRANDO: "Sangrando",
  ENCOLHENDO: "Encolhendo",
  ATRASADO: "Atrasado",
  PERDIDO: "Perdido",
};

/** "ritmo de 7 dias · parado há 6 dias · volume −81%" — os números que a frase do motivo cita, para bater o olho. */
export function linhaDeNumeros(c: ItemFila): string {
  const partes: string[] = [];
  if (c.ritmoDias !== null)
    partes.push(`ritmo de ${c.ritmoDias} ${c.ritmoDias === 1 ? "dia" : "dias"}`);
  if (c.diasParado !== null)
    partes.push(`parado há ${c.diasParado} ${c.diasParado === 1 ? "dia" : "dias"}`);
  if (c.quedaVolume !== null && c.quedaVolume > 0)
    partes.push(`volume −${Math.round(c.quedaVolume * 100)}%`);
  return partes.join(" · ");
}

/** Texto de abertura da conversa, por estado. Só fatos; termina numa pergunta aberta. */
export function mensagemRetomada(c: ItemFila): string {
  const nome = c.nome.trim();
  const ola = nome ? `Olá, ${nome}!` : "Olá!";
  if (c.estado === "SANGRANDO" || c.estado === "ENCOLHENDO") {
    return `${ola} Percebi que seus pedidos ficaram menores nos últimos meses. Tem alguma coisa que eu possa resolver ou algum item que esteja faltando pra você?`;
  }
  const dias = c.diasParado;
  const quando =
    dias !== null ? `Faz ${dias} dias do seu último pedido.` : "Faz um tempo do seu último pedido.";
  return `${ola} ${quando} Está precisando de alguma coisa? Posso te passar as novidades das linhas que você costuma comprar.`;
}

/** A fila como `Matriz` (a mesma que o exportador do pivot desenha): rótulo = cliente; textos como colunas extras. */
export function matrizDaFila(lista: ItemFila[]): Matriz {
  const extras = ["Cidade/UF", "Situação", "Telefone", "Motivo"];
  const colunas = [
    { medida: "ritmo", rotulo: "Ritmo (dias)", formato: "inteiro" as const, total: false },
    { medida: "parado", rotulo: "Parado (dias)", formato: "inteiro" as const, total: false },
    { medida: "queda", rotulo: "Queda de volume", formato: "percentual" as const, total: false },
    { medida: "compras", rotulo: "Compras", formato: "inteiro" as const, total: false },
    { medida: "risco", rotulo: "Valor em risco", formato: "moeda" as const, total: false },
  ];
  return {
    cabecalhos: [["Cliente", ...extras, ...colunas.map((c) => c.rotulo)]],
    mesclagens: [],
    colunas,
    nExtras: extras.length,
    linhas: lista.map((c, i) => ({
      id: String(c.clienteId ?? i),
      tipo: "folha" as const,
      nivel: 1,
      rotulo: c.nome,
      extras: [
        [c.cidade, c.uf].filter(Boolean).join("/") || null,
        ROTULO_ESTADO[c.estado] ?? c.estado,
        c.telefone ?? null,
        c.motivo || null,
      ],
      valores: [c.ritmoDias, c.diasParado, c.quedaVolume, c.compras, c.valorEmRisco],
    })),
  };
}

/* ══ Ajuda para LER a fila (tooltips) — português do dia a dia; o que cada palavra da tela quer dizer ═══════════ */

export const AJUDA_ESTADO: Record<string, string> = {
  SANGRANDO:
    "Ainda compra, mas o valor caiu pela metade ou mais. Não está parado há muito tempo: é o cliente que ainda atende o telefone.",
  ENCOLHENDO: "Continua comprando, mas de 20% a 50% a menos do que no semestre anterior.",
  ATRASADO:
    "Está demorando mais do que o normal dele para comprar (de 1,5 a 3 vezes o intervalo habitual, e há no máximo 180 dias). Ainda dá para chegar antes de perder o cliente.",
  PERDIDO:
    "Está parado há 3 vezes o intervalo habitual dele, ou há mais de 180 dias (cliente inativo). Provavelmente parou de comprar.",
};

/** Os estados que NÃO são risco, com o nome que o representante entende (roteiro de visita, F2 de 04/12/2026). */
const ROTULO_FORA_DO_RISCO: Record<string, string> = {
  SAUDAVEL: "Em dia",
  SEM_RITMO: "Poucas compras",
  NUNCA_COMPROU: "Nunca comprou",
};
const AJUDA_FORA_DO_RISCO: Record<string, string> = {
  SAUDAVEL: "Comprando no ritmo e no volume de sempre.",
  SEM_RITMO:
    "Menos de 3 compras no histórico: não dá para dizer qual é o ritmo dele, então não se afirma que está em risco.",
  NUNCA_COMPROU: "Cadastrado e nunca comprou. É prospecção, não perda.",
};

/** Nome de QUALQUER estado do churn (em risco ou não). */
export function rotuloSituacao(estado: string): string {
  return ROTULO_ESTADO[estado] ?? ROTULO_FORA_DO_RISCO[estado] ?? estado;
}

/** A explicação de qualquer estado, para o tooltip. */
export function ajudaSituacao(estado: string): string {
  return AJUDA_ESTADO[estado] ?? AJUDA_FORA_DO_RISCO[estado] ?? "";
}

export const AJUDA_TOPO = {
  valor:
    "Soma do que esses clientes deixaram de comprar neste semestre, comparado ao semestre anterior. É dinheiro já medido, não é projeção.",
  concentracao:
    "Ligando para estes clientes, do maior para o menor, você cobre essa parte do dinheiro em risco. É por onde começar.",
  invisiveis:
    "Clientes que continuam comprando no ritmo de sempre, mas o valor das compras caiu muito. Nenhum alerta de “cliente parado” pega esses.",
  redes:
    "Lojas do mesmo dono paradas ao mesmo tempo. Um telefonema para a rede pode resolver várias lojas de uma vez.",
  linhaDeNumeros:
    "Ritmo é o intervalo habitual entre as compras dele. Parado há é o tempo desde a última compra. Volume compara os últimos 180 dias com os 180 dias anteriores.",
  pecasEPedidos:
    "As peças (soma das quantidades) e os pedidos que ele fez nos últimos 180 dias, e entre parênteses nos 180 dias anteriores. Ficam fixos aqui: a fila é ordenada por dinheiro em risco, não pelo seletor Métricas.",
  valorDaLinha:
    "Quanto este cliente deixou de comprar neste semestre, comparado ao semestre anterior.",
  whatsapp:
    "Abre o WhatsApp com uma mensagem pronta. Nada é enviado sozinho: você lê, ajusta e envia.",
  excel: "Leva para o Excel a lista que está na tela, com telefone e motivo.",
};
