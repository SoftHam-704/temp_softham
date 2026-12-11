/**
 * Modo simples do "Vendas em pivot": os cartões (perguntas em português do dia a dia) e o período em palavras.
 * Puro e testável. Cada cartão aponta para uma pergunta pronta do `catalogoVendas` (`presetId`) ou para outra janela
 * (`janela`) — o modo simples não tem motor próprio: só uma porta de entrada mais curta para o mesmo motor.
 */

export interface CartaoModoSimples {
  id: string;
  titulo: string;
  dica: string;
  /** Pergunta pronta do pivot (id em `PRESETS`). */
  presetId?: string;
  /** Em vez de uma pergunta do pivot, abre esta janela do MDI. */
  janela?: "carteira" | "portfolio-cliente";
  /** O período é fixo (a pergunta compara anos): não mostra os botões de período. */
  periodoFixo?: boolean;
}

export const CARTOES_SIMPLES: CartaoModoSimples[] = [
  {
    id: "vendi",
    titulo: "Quanto eu vendi?",
    dica: "Por indústria, mês a mês",
    presetId: "industria-mes",
  },
  {
    id: "melhores",
    titulo: "Quem são meus melhores clientes?",
    dica: "Do que mais compra ao que menos compra",
    presetId: "abc-clientes",
  },
  {
    id: "ano-passado",
    titulo: "Como estou contra o ano passado?",
    dica: "No mesmo trecho do ano, indústria por indústria",
    presetId: "comparar-anos",
    periodoFixo: true,
  },
  {
    id: "compraram-menos",
    titulo: "Quem comprou menos que antes?",
    dica: "Clientes que subiram e que caíram",
    presetId: "clientes-subiram-cairam",
    periodoFixo: true,
  },
  {
    id: "pararam",
    titulo: "Quais clientes pararam de comprar?",
    dica: "Abre a lista de quem ligar hoje",
    janela: "carteira",
  },
  {
    id: "nao-compra",
    titulo: "O que um cliente ainda não compra?",
    dica: "Os itens que faltam no pedido dele",
    janela: "portfolio-cliente",
  },
];

export type IdPeriodoSimples = "este-mes" | "mes-passado" | "este-ano" | "ano-passado" | "12-meses";

export const PERIODOS_SIMPLES: Array<{ id: IdPeriodoSimples; rotulo: string }> = [
  { id: "este-mes", rotulo: "Este mês" },
  { id: "mes-passado", rotulo: "Mês passado" },
  { id: "este-ano", rotulo: "Este ano" },
  { id: "ano-passado", rotulo: "Ano passado" },
  { id: "12-meses", rotulo: "Últimos 12 meses" },
];

const p2 = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;

/** Intervalo ISO do período, a partir de "hoje" ("AAAA-MM-DD"). Tudo em UTC: sem fuso para o dia "andar". */
export function intervaloDoPeriodo(
  id: IdPeriodoSimples,
  hoje: string,
): { ini: string; fim: string } {
  const [a, m, d] = hoje.split("-").map(Number);
  switch (id) {
    case "este-mes":
      return { ini: `${a}-${p2(m)}-01`, fim: hoje };
    case "mes-passado": {
      const ini = new Date(Date.UTC(a, m - 2, 1));
      const fim = new Date(Date.UTC(a, m - 1, 0));
      return { ini: iso(ini), fim: iso(fim) };
    }
    case "este-ano":
      return { ini: `${a}-01-01`, fim: hoje };
    case "ano-passado":
      return { ini: `${a - 1}-01-01`, fim: `${a - 1}-12-31` };
    case "12-meses":
      // do dia seguinte ao mesmo dia do ano anterior até hoje (12 meses fechados)
      return { ini: iso(new Date(Date.UTC(a - 1, m - 1, d + 1))), fim: hoje };
  }
}

/** Qual botão de período está ligado, dadas as datas atuais (ou `null` se foram digitadas fora dos botões). */
export function periodoAtivo(ini: string, fim: string, hoje: string): IdPeriodoSimples | null {
  for (const p of PERIODOS_SIMPLES) {
    const r = intervaloDoPeriodo(p.id, hoje);
    if (r.ini === ini && r.fim === fim) return p.id;
  }
  return null;
}
