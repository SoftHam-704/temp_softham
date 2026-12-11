/**
 * REGISTRO ferramenta → como montar a(s) `Fonte`(s) do resultado dela (F2.3; contrato blocos_v1 §2.4; D-38 (a)).
 *
 * Código sem efeito em runtime até a F2.5: nada aqui é chamado pelo chat ainda.
 *
 * REGRA DO ESCOPO (D-38 (a), aprovada): `escopo.carteira` descreve o ALCANCE DOS NÚMEROS, não quem pergunta.
 *   - `empresa`  = número calculado sobre a empresa inteira;
 *   - `propria`  = só a carteira de quem pergunta.
 * Uma chamada pode render DUAS fontes: com o recorte da F2.2 ligado, os totais são `empresa` e as linhas por cliente
 * são `propria`. O escopo sai do RESULTADO da tool (`recorte`, `alcance`, `escopo` do fechamento…) ou da natureza da
 * view que ela lê (declarada aqui). Nunca do papel de quem pergunta nem do texto do modelo: se a D-38 mudar, a troca é
 * local, em `escoposDaChamada` (montar.ts).
 *
 * Toda tool de `TOOLS_REGISTRY` tem entrada aqui (teste de exaustividade). Tool sem fonte tem o MOTIVO escrito.
 */
import type { ModoDaFonte } from "../ambienteGap";

export type EscopoDaFonte = "empresa" | "propria";
export type Periodo = { de: string; ate: string };

/** O que a tool leu, que decide o alcance dos números. */
export type Leitura =
  /** View coletiva (`v_iris_vendas_industria`…): totais da empresa; com `recorte: "carteira_propria"` no resultado, as
   *  linhas por cliente são da carteira (segunda fonte, parte `linhas`). */
  | "coletiva"
  /** View filtrada pelo vendedor (`v_iris_clientes`, `v_iris_pedidos`…) ou carteira do usuário: sempre `propria`. */
  | "filtrada"
  /** Dado global da empresa que não depende de carteira (catálogo, meta da indústria): sempre `empresa`. */
  | "global"
  /** O resultado declara o alcance (campo próprio): função em `escopoDeclarado`. */
  | "declarada";

export type PeriodoDaTool =
  /** `{de, ate}` tirado dos argumentos validados ou do resultado (função em `periodoDe`). */
  | "janela"
  /** Fato de estado: `{ em: medido_em }`. */
  | "estado";

export type EntradaComFonte = {
  gera: true;
  leitura: Leitura;
  modo: ModoDaFonte;
  /** Rótulo para o REP. Sem nome de tool. */
  origem: string;
  periodo: PeriodoDaTool;
  /** A tool lê vendas: `dados_ate` do turno vale e `periodo.ate > dados_ate` vira `limitacao`. */
  usaVendas: boolean;
};
export type EntradaSemFonte = { gera: false; motivo: string };
export type EntradaDoRegistro = EntradaComFonte | EntradaSemFonte;

const f = (
  leitura: Leitura,
  periodo: PeriodoDaTool,
  origem: string,
  opts: { modo?: ModoDaFonte; usaVendas?: boolean } = {},
): EntradaComFonte => ({
  gera: true,
  leitura,
  modo: opts.modo ?? "FATO",
  origem,
  periodo,
  usaVendas: opts.usaVendas ?? false,
});
const sem = (motivo: string): EntradaSemFonte => ({ gera: false, motivo });

const ESCRITA = "Escrita ou prévia de escrita: não devolve medição de venda.";

export const REGISTRO_DE_FONTES: Record<string, EntradaDoRegistro> = {
  /* ── vendas: view coletiva, janela de datas ─────────────────────────────────────────────────────────────────── */
  minhas_vendas: f("coletiva", "janela", "Vendas do sistema", { usaVendas: true }),
  panorama_vendas: f("coletiva", "janela", "Panorama de vendas do sistema", { usaVendas: true }),
  clientes_que_sumiram: f("coletiva", "janela", "Clientes que deixaram de comprar, pelas vendas do sistema", { usaVendas: true }),
  consultar_vendas_periodo: f("coletiva", "janela", "Vendas do sistema", { usaVendas: true }),
  consultar_vendas_cruzado: f("coletiva", "janela", "Vendas cruzadas do sistema", { usaVendas: true }),
  curva_abc: f("coletiva", "janela", "Curva ABC das vendas do sistema", { usaVendas: true }),
  curva_abc_cruzada: f("coletiva", "janela", "Curva ABC cruzada das vendas do sistema", { usaVendas: true }),
  ranking_clientes: f("coletiva", "janela", "Ranking de clientes pelas vendas do sistema", { usaVendas: true }),
  consultar_itens_periodo: f("coletiva", "janela", "Itens vendidos, do sistema", { usaVendas: true }),
  consultar_pedidos_por_item: f("coletiva", "janela", "Pedidos de um item, do sistema", { usaVendas: true }),
  itens_ineditos: f("coletiva", "janela", "Itens vendidos pela primeira vez, do sistema", { usaVendas: true }),
  comparar_anos: f("coletiva", "janela", "Comparativo entre anos, do sistema", { usaVendas: true }),
  meta_da_industria: f("global", "janela", "Meta e vendas por indústria, do sistema", { usaVendas: true }),

  /* ── carteira do usuário (views filtradas) ─────────────────────────────────────────────────────────────────── */
  minha_carteira: f("filtrada", "estado", "Carteira de clientes do sistema"),
  clientes_nunca_compraram: f("filtrada", "estado", "Clientes sem compra, da carteira"),
  clientes_ocultos_estatisticas: f("filtrada", "estado", "Clientes fora das estatísticas, da carteira"),
  consultar_pedidos: f("filtrada", "janela", "Pedidos da carteira, do sistema"),
  agrupar_clientes_rede: f("filtrada", "janela", "Redes de lojas da carteira, pelas vendas do sistema", { usaVendas: true }),
  pedidos_a_transmitir: f("filtrada", "estado", "Pedidos da carteira sem registro de envio"),
  envios_pendentes_de_decisao: f("filtrada", "estado", "Envios à indústria que esperam decisão"),

  /* ── o resultado declara o alcance ─────────────────────────────────────────────────────────────────────────── */
  clientes_em_risco: f("declarada", "estado", "Análise de risco de clientes pelo ritmo de compra", { modo: "ESPECIALISTA", usaVendas: true }),
  fechamento_do_mes: f("declarada", "janela", "Fechamento do mês, do sistema", { modo: "ESPECIALISTA", usaVendas: true }),
  prontidao_dos_cadastros: f("declarada", "estado", "Check-list dos cadastros do sistema"),

  /* ── catálogo (global) ─────────────────────────────────────────────────────────────────────────────────────── */
  catalogo: f("global", "estado", "Catálogo de produtos do sistema"),

  /* ── sem fonte numérica, com o motivo ──────────────────────────────────────────────────────────────────────── */
  meus_pedidos: sem("Lista dos últimos pedidos sem janela de datas e sem ser fato de estado: não há período a declarar."),
  ultimo_preco: sem("Histórico de preço do item para um cliente, sem janela de datas: não há período a declarar."),
  explicar_preco_item: sem("Explica o preço de UM pedido já existente; sem janela e sem medição de venda."),
  historico_de_envios: sem("Eventos de envio de UM pedido: sem número de venda e sem janela."),
  consultar_dados_livre: sem("SQL livre do modelo: nem o escopo nem o período se conhecem pelo resultado."),
  registrar_lacuna: sem("Telemetria de lacuna: não devolve dado do REP."),
  cadastrar_cadastro: sem(ESCRITA),
  atualizar_descontos: sem(ESCRITA),
  remover_itens: sem(ESCRITA),
  mesclar_itens: sem(ESCRITA),
  inativar_sem_movimento: sem(ESCRITA),
  preparar_rascunho_pedido: sem(ESCRITA),
};
