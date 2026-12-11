/**
 * A LEI DAS SITUAÇÕES DE VENDA — uma constante, um lugar.
 *
 * ── Ditada por Hamilton, 2026-08-28 ───────────────────────────────────────
 *   *"Sempre, em qualquer análise de vendas, devemos considerar apenas os
 *    status de pedido (P) ou status faturado (F), essas são as duas formas de
 *    considerar que um pedido de fato foi concretizado."*
 *
 * Não é preferência de implementação: é a definição de VENDA no RepOne. Todo
 * número de faturamento, ranking, meta, curva ABC, churn e BI sai daqui.
 *
 * ── O que ficou de fora, e por quê (medido no lab, 2026-08-28) ────────────
 *   E  280 pedidos  R$ 7.197.200  Excluído — nunca conta
 *   B  198          R$   840.695  BONIFICAÇÃO — a indústria bonificou, o REP
 *                                 não vendeu. Mercadoria sem cobrança.
 *   X   10          R$   418.235  Excluído (rótulo do V1; na época desta medição estava como "Cancelado")
 *   D    2          R$     9.181  Bonificação pendente
 *   C+A 42          R$   415.320  COTAÇÃO — proposta que o cliente ainda não
 *                                 aprovou. Somar com pedido infla faturamento.
 *
 * ── 🔴 O `L` que não existia ──────────────────────────────────────────────
 * Até aqui o código usava `IN ('P','F','L')` em ~30 lugares (BI, churn, tools),
 * com o `L` justificado como "sinônimo legado de faturado" — uma nota de
 * migração que nunca foi conferida contra o banco.
 *
 * Medição: **`L` tem ZERO linhas** no lab, que espelha produção. Nunca somou
 * um centavo. Era código carregando uma hipótese não verificada — exatamente o
 * que a casa proíbe (Art. 17: sem evidência, é hipótese).
 *
 * Se algum tenant vier a usar `L`, a decisão é de negócio e entra AQUI, uma vez
 * — não espalhada por trinta consultas.
 */

/** As duas situações que significam venda concretizada. */
export const SITUACOES_DE_VENDA = ["P", "F"] as const;

/** Pronto para interpolar em `WHERE ped_situacao IN …`. Valores literais e
 *  fechados — nunca vêm de entrada de usuário, então não há binding a fazer. */
export const SITUACOES_DE_VENDA_SQL = "('P','F')";

/**
 * COTAÇÃO VIVA (Fechamento do mês, F3 de 25/11/2026): `C` = cotação aberta · `A` = cotação confirmada (mapa do V1,
 * `PedidosPage.statusLabel`; a conversão `converter_cotacao` só aceita origem C ou A). `CC` é rótulo do front do V1 que
 * GRAVA `A` — 0 linhas no lab (medido em 25/11/2026) — e entra por segurança, como o V1 o lê.
 * 🔴 Cotação que vira pedido MUDA de situação sem deixar rastro (não há histórico de situação): nenhuma taxa de
 * conversão sai daqui (war game do Fechamento, F1).
 */
export const SITUACOES_DE_COTACAO = ["C", "A", "CC"] as const;
export const SITUACOES_DE_COTACAO_SQL = "('C','A','CC')";

/** Pedido do PORTAL DO LOJISTA aguardando o REP conferir e transmitir (`J` — de loJista; o V1 rotula «WhatsApp»). */
export const SITUACAO_DO_PORTAL = "J";

/**
 * CONSOLIDAÇÃO (D-31, decisão D1 do Hamilton de 24/11/2026): `U` = «Consolidado em outro pedido». É a ORIGEM que entrou no
 * pedido mais antigo do mesmo cliente × indústria (o MESTRE, que carrega o valor). Fica FORA da venda e FORA da cotação: quem
 * conta é só o mestre (corrige o V1, onde a origem virava `C` e dobrava a cotação, e o mestre ficava `Q`, fora das vendas).
 * Não é destino manual (como o `L`): nasce da rotina de consolidar e só sai por «Desfazer consolidação».
 */
export const SITUACAO_CONSOLIDADA = "U";

/** Fila de consolidação: «Aguardando consolidação» (o V1 rotula FILA). Também fora da venda. */
export const SITUACAO_DA_FILA = "Q";

/** Rótulo em português, para não haver dois dicionários no sistema. */
export const ROTULO_SITUACAO: Record<string, string> = {
  P: "Pedido",
  F: "Faturado",
  Q: "Aguardando consolidação",
  C: "Cotação aberta",
  // [PROVISÓRIO — D-43 (a), F6] o V1 rotula `A` (e `CC`, que só existe no front e grava `A`) como "Cotação confirmada".
  // Era "Cotação enviada" aqui; ninguém no backend lia este mapa (a F6 passa a ler).
  A: "Cotação confirmada",
  CC: "Cotação confirmada",
  // [Hamilton, 05/11/2026, 9ª leva, item 5] rótulos do V1 valem onde divergem (`PedidosPage.statusLabel` + `LABEL_SITUACAO`).
  J: "WhatsApp / Portal",
  B: "Bonificação",
  D: "Bonificação pendente",
  // [PROVISÓRIO — D-43 (a), F6] `G` e `N` só têm rótulo no V1 (ninguém grava, 0 linhas); entram no dicionário único.
  G: "Garantia",
  N: "Notificação",
  X: "Excluído",
  E: "Excluído",
  // [APROVADA — D-51] `L` (faturado legado do V1): aceita-se SAIR dela; não é destino e não conta como venda.
  // [HAMILTON, 05/11/2026, 10ª leva, item 2] `F` = "Faturado" e `L` = "Legado": DISTINTOS. ISTO DIVERGE DO V1, que rotula os dois
  // "Faturado" (`PedidosPage.statusLabel` e `LABEL_SITUACAO`), por decisão dele; evita «era Faturado, agora Faturado» em L → F.
  L: "Legado",
  // D-31 (D1): a origem consolidada. Nunca soma em venda nem em cotação (só o mestre carrega o valor).
  U: "Consolidado em outro pedido",
};

/** `true` quando a situação conta como venda concretizada. */
export function ehVenda(situacao: string | null | undefined): boolean {
  return (
    typeof situacao === "string" &&
    (SITUACOES_DE_VENDA as readonly string[]).includes(
      situacao.trim().toUpperCase(),
    )
  );
}

/**
 * Rótulo da situação para o LOJISTA (portal público, D-PL-01): o MESMO dicionário acima, com uma só exceção. Para o REP o
 * `J` é «WhatsApp» (de onde veio); para o lojista é onde o pedido está: esperando o representante conferir.
 */
export function rotuloDaSituacaoNoPortal(situacao: string | null): string {
  const s = (situacao ?? "").trim().toUpperCase();
  if (s === SITUACAO_DO_PORTAL) return "Aguardando o representante";
  return ROTULO_SITUACAO[s] ?? s;
}
