/**
 * «Como achar isso no RepOne» do Fechamento do mês (F9c, 29/11/2026) — a seção do HTML do plano de 24/11 que tinha ficado
 * de fora, MELHOR que o HTML: cada item é um atalho que abre a janela MDI certa (ou leva à aba deste plano).
 *
 * ⚠️ EXCEÇÃO REGISTRADA (Hamilton, 29/11/2026): é o ÚNICO texto estático do Fechamento. É AJUDA DE NAVEGAÇÃO, não número
 * de negócio — por isso mora no front. Travas (`arquitetura/fechamentoTela.test.ts`): o caminho e o gate de cada janela
 * saem do MENU (`components/nav/menuData.ts`, a fonte única do que o menu chama de quê), e nenhum texto traz valor, % ou
 * número de negócio. O REP não recebe o item de metas (D-PF-03/08: o escopo dele não tem meta).
 *
 * PURO: recebe o escopo e QUEM decide a permissão (a mesma regra do menu, `components/nav/permissaoDoMenu.ts`); devolve o
 * documento (o que a casca mostra) e, por atalho, a janela e o contexto que a janela de produção abre no clique.
 * Teste: `fechamentoComoAchar.test.ts`.
 */
import { MENU_CATEGORIES, type MenuItem } from "@/components/nav/menuData";
import type { WindowKey } from "./mdi";
import type {
  AtalhoDoRepOne,
  ComoAcharNoRepOne,
  ItemDoComoAchar,
  SecaoDoDocumento,
} from "./fechamentoDocumento";

/** Quem decide se o usuário abre a janela: null = pode; texto = o motivo (a regra do menu). */
export type MotivoDoBloqueio = (item: Pick<MenuItem, "window" | "requires">) => string | null;

type Atalho =
  | { id: string; rotulo: string; janela: WindowKey; ctx?: unknown }
  | { id: string; rotulo: string; secao: SecaoDoDocumento };

interface Definicao {
  id: string;
  /** a janela cujo lugar no menu dá o caminho («Movimentações › Pedidos de Venda») */
  janela: WindowKey;
  texto: (gestor: boolean) => string;
  atalhos: (gestor: boolean) => Atalho[];
  soGestor?: boolean;
}

/** Os itens do HTML de 24/11, na ordem dele (um item por tela; o que o HTML juntava numa linha virou dois). */
const ITENS: Definicao[] = [
  {
    id: "pedidos",
    janela: "pedidos",
    texto: () =>
      "As cotações (C) e as confirmadas (A) da lista 1, e os pedidos do portal (J) esperando a sua conferência. Dentro do pedido, o cartão «Expandir mix» mostra os produtos da lista 5 com o preço da tabela.",
    atalhos: () => [
      { id: "pedidos-c", rotulo: "Cotações (C)", janela: "pedidos", ctx: { situacao: "C" } },
      { id: "pedidos-a", rotulo: "Confirmadas (A)", janela: "pedidos", ctx: { situacao: "A" } },
      { id: "pedidos-j", rotulo: "Portal (J)", janela: "pedidos", ctx: { situacao: "J" } },
      { id: "lista-5", rotulo: "Ver a lista 5 (Ampliar)", secao: "l5" },
    ],
  },
  {
    id: "metas",
    janela: "mapa-metas",
    soGestor: true,
    texto: () =>
      "Meta, vendido, falta e a projeção do mês por indústria (o retrato por indústria deste plano).",
    atalhos: () => [{ id: "metas", rotulo: "Abrir", janela: "mapa-metas" }],
  },
  {
    id: "carteira",
    janela: "carteira",
    texto: () => "O ritmo de compra de cada cliente (a base da lista 3).",
    atalhos: () => [{ id: "carteira", rotulo: "Abrir", janela: "carteira" }],
  },
  {
    id: "radar-vendas",
    janela: "bi-radar-vendas",
    texto: () =>
      "A marca que o cliente largou, ordenada pelo dinheiro em jogo (a indústria que faltou, da lista 2b).",
    atalhos: () => [{ id: "radar-vendas", rotulo: "Abrir", janela: "bi-radar-vendas" }],
  },
  {
    id: "portfolio",
    janela: "portfolio-cliente",
    texto: () => "O que o cliente compra × deixou de comprar de uma indústria.",
    atalhos: () => [{ id: "portfolio", rotulo: "Abrir", janela: "portfolio-cliente" }],
  },
  {
    id: "oportunidades",
    janela: "mapa-oportunidades",
    texto: () => "O que os clientes parecidos com ele compram e ele não.",
    atalhos: () => [{ id: "oportunidades", rotulo: "Abrir", janela: "mapa-oportunidades" }],
  },
  {
    id: "mapa-vendas",
    janela: "estatisticas-vendas",
    texto: (gestor) =>
      `Comparar o mês com o anterior e com o mesmo mês do ano passado, por indústria${gestor ? ", cliente e vendedor" : " e cliente"}.`,
    atalhos: () => [{ id: "mapa-vendas", rotulo: "Abrir", janela: "estatisticas-vendas" }],
  },
  {
    id: "bi",
    janela: "bi",
    texto: () => "Os números da empresa em abas: hoje, indústrias, clientes, curva ABC.",
    atalhos: () => [{ id: "bi", rotulo: "Abrir", janela: "bi" }],
  },
  {
    id: "este-plano",
    janela: "fechamento",
    texto: (gestor) =>
      gestor
        ? "As listas 2 (fiéis parados) e 4 (quem compra na reta final) não têm tela própria: moram aqui, nas abas delas."
        : "A lista 2 (fiéis parados) não tem tela própria: mora aqui, na aba dela.",
    atalhos: (gestor) => [
      { id: "lista-2", rotulo: "Ver a lista 2", secao: "l2" },
      ...(gestor ? [{ id: "lista-4", rotulo: "Ver a lista 4", secao: "l4" as const }] : []),
    ],
  },
];

/** O lugar de uma janela no menu: o caminho («Estatísticos», «Carteira em Risco») e o item (com o gate). */
export function lugarNoMenu(janela: WindowKey): { caminho: string[]; item: MenuItem } | null {
  for (const cat of MENU_CATEGORIES)
    for (const item of cat.items)
      if (item.window === janela) return { caminho: [cat.label, item.label], item };
  return null;
}

export interface ComoAcharMontado {
  doc: ComoAcharNoRepOne;
  /** por atalho que abre janela: a janela e o contexto (a janela de produção chama `openWindow` com eles) */
  janelas: Record<string, { janela: WindowKey; ctx?: unknown }>;
}

export function comoAcharNoRepOne(gestor: boolean, motivo: MotivoDoBloqueio): ComoAcharMontado {
  const janelas: ComoAcharMontado["janelas"] = {};
  const itens: ItemDoComoAchar[] = [];
  for (const d of ITENS) {
    if (d.soGestor && !gestor) continue;
    const lugar = lugarNoMenu(d.janela);
    if (!lugar) continue;
    const atalhos: AtalhoDoRepOne[] = d.atalhos(gestor).map((a) => {
      if ("secao" in a)
        return { id: a.id, rotulo: a.rotulo, secao: a.secao, disponivel: true, motivo: null };
      const m = motivo(lugarNoMenu(a.janela)?.item ?? { window: a.janela });
      if (!m) janelas[a.id] = { janela: a.janela, ...(a.ctx ? { ctx: a.ctx } : {}) };
      return { id: a.id, rotulo: a.rotulo, disponivel: !m, motivo: m };
    });
    itens.push({ id: d.id, caminho: lugar.caminho, texto: d.texto(gestor), atalhos });
  }
  return { doc: { itens, nota: null }, janelas };
}
