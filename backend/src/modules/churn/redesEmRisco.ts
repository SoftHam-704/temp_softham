/* ============================================================================
   REDES EM RISCO — quando várias lojas do mesmo dono param juntas.

   O ACHADO que gerou este módulo (medido em `softhamdev`, 2026-08-27):
   as duas lojas do GRUPO DELLAS pararam **no mesmo dia** (151 dias) e somam
   R$ 466.115 — 29% de todo o risco da carteira. A tela mostrava duas linhas
   distantes uma da outra, e o REP via dois clientes esfriando.

   Não é isso. É uma REDE que parou de comprar, e é UM telefonema.

   ─────────────────────────────────────────────────────────────────────────
   COMO SE SABE QUE DUAS LOJAS SÃO A MESMA REDE — `cli_redeloja` É LEI

   Hamilton, 2026-11-25: "o campo redelojas no cadastro do cliente é LEI; se
   eles cadastraram assim, considere correto" e "não siga o CNPJ, siga apenas
   o cli_redeloja". Logo:

     · duas lojas com o MESMO `cli_redeloja` (normalizado: espaços e caixa)
       são a mesma rede — sempre, sem trava de palavra genérica e sem exigir
       parentesco de CNPJ;
     · loja SEM `cli_redeloja` fica sozinha; sozinha não vira rede;
     · a raiz do CNPJ NÃO une mais ninguém (até 2026-11-25 ela unia lojas de
       mesmo CNPJ cujos nomes de rede não se contradiziam; saiu por decisão
       do Hamilton). O campo `raizCnpj` continua no tipo só por compatibilidade
       com quem chama; o agrupamento não o lê.

   Nome de rede com erro de grafia (GRUPO DELAS × GRUPO DELLAS) é problema do
   CADASTRO, não do agrupador: corrige-se na ficha do cliente.

   Quem decide se o agrupamento ajuda é o REP, olhando os nomes — por isso a
   rede sempre mostra QUAIS lojas a compõem, nunca só o total.
   ============================================================================ */

/**
 * Os DOIS sinais de rede, em SQL, sobre a tabela `clientes` (alias `a`): a raiz do CNPJ (só de CNPJ COMPLETO, 14
 * dígitos — `cli_cnpj='01'` existe no lab e colaria clientes sem relação) e o `cli_redeloja` normalizado (sem espaço nas
 * pontas, espaços repetidos viram um, maiúsculas). Normalização mínima; o agrupamento é `agruparRedesEmRisco`.
 *
 * 🔴 `\\s` com DUAS barras de propósito: dentro de um template literal do TS, `'\s+'` vira `'s+'` (escape desconhecido
 * = a própria letra) e a "normalização" passa a trocar a letra s por espaço. Medido em 25/11/2026 (F1 do Fechamento):
 * a cópia inline do churn tinha esse defeito e mudava a chave de 3 clientes ativos do lab (um nome de rede com "s"
 * minúsculo perdia a letra; dois `GRUPO  …` com espaço duplo não colapsavam). Desde a F1b (25/11/2026) o churn usa ESTE
 * helper — Fechamento e Carteira em Risco montam a chave de rede no mesmo lugar (`war-games/plano-fechamento/outputs/
 * F1b-ajustes.md`).
 */
export function sinaisDeRedeSQL(a = "c"): {
  raizCnpj: string;
  redeLoja: string;
} {
  if (!/^[a-z_][a-z0-9_]*$/i.test(a)) throw new Error(`alias inválido: ${a}`);
  return {
    raizCnpj:
      `CASE WHEN length(regexp_replace(COALESCE(${a}.cli_cnpj, ''), '[^0-9]', '', 'g')) = 14 ` +
      `THEN substr(regexp_replace(${a}.cli_cnpj, '[^0-9]', '', 'g'), 1, 8) END`,
    redeLoja: `NULLIF(upper(regexp_replace(btrim(COALESCE(${a}.cli_redeloja, '')), '\\s+', ' ', 'g')), '')`,
  };
}

/** Uma loja, do ponto de vista do agrupamento. */
export type LojaParaAgrupar = Readonly<{
  clienteId: number;
  nome: string;
  valorEmRisco: number;
  diasParado: number | null;
  raizCnpj: string | null;
  redeLoja: string | null;
}>;

export type RedeEmRisco = Readonly<{
  /** O nome que o REP reconhece — o `cli_redeloja` mais frequente do grupo. */
  nome: string;
  lojas: ReadonlyArray<{
    clienteId: number;
    nome: string;
    valorEmRisco: number;
  }>;
  valorEmRisco: number;
  /** Menor e maior "dias parado" entre as lojas. Iguais ⇒ pararam juntas. */
  paradoMin: number | null;
  paradoMax: number | null;
  /**
   * 🔴 As lojas pararam DE FATO no mesmo momento?
   *
   * Uma rede cujas lojas param na mesma semana decidiu parar; uma em que cada
   * loja esfria no seu tempo é coincidência de carteira. A distinção muda o
   * telefonema — e por isso é medida, não suposta.
   */
  pararamJuntas: boolean;
}>;

/** Dias de diferença que ainda contam como "pararam juntas". Uma semana:
 *  pedido é semanal na maioria das lojas, então diferença menor que isso não
 *  distingue decisão de rede de ruído de calendário. */
const JANELA_PARADA_CONJUNTA_DIAS = 7;

/**
 * Agrupa lojas em redes e devolve só as que têm 2+ lojas em risco, da que
 * mais vale para a que menos vale.
 *
 * Loja sem `cli_redeloja` fica sozinha — e sozinha não vira rede,
 * então simplesmente não aparece. É o comportamento certo: uma "rede" de uma
 * loja só seria a mesma linha com outro rótulo.
 */
export function agruparRedesEmRisco(
  lojas: readonly LojaParaAgrupar[],
): RedeEmRisco[] {
  const porGrupo = new Map<string, LojaParaAgrupar[]>();
  for (const loja of lojas) {
    /* `cli_redeloja` é lei: a chave do grupo é o próprio nome digitado. Sem nome, a loja fica sozinha. */
    const chave = loja.redeLoja ? `N:${loja.redeLoja}` : `C:${loja.clienteId}`;
    const lista = porGrupo.get(chave);
    if (lista) lista.push(loja);
    else porGrupo.set(chave, [loja]);
  }

  const redes: RedeEmRisco[] = [];
  for (const grupo of porGrupo.values()) {
    if (grupo.length < 2) continue;

    /* O nome canônico é o `redeLoja` MAIS FREQUENTE do grupo — é assim que
       `GRUPO DELLAS` (2 lojas) vence `GRUPO DELAS` (1 loja) sem ninguém
       precisar manter uma lista de correções. Empate desempata por ordem
       alfabética, só para a saída não variar entre execuções. */
    const contagem = new Map<string, number>();
    for (const loja of grupo) {
      if (!loja.redeLoja) continue;
      contagem.set(loja.redeLoja, (contagem.get(loja.redeLoja) ?? 0) + 1);
    }
    const maisFrequente = [...contagem.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    )[0]?.[0];
    const nome =
      maisFrequente ??
      /* Grupo unido só por CNPJ, sem nenhum nome de rede digitado: usa o nome
         da maior loja. Melhor que "Rede sem nome" — o REP reconhece. */
      [...grupo].sort((a, b) => b.valorEmRisco - a.valorEmRisco)[0].nome;

    const parados = grupo
      .map((l) => l.diasParado)
      .filter((d): d is number => d !== null);
    const paradoMin = parados.length ? Math.min(...parados) : null;
    const paradoMax = parados.length ? Math.max(...parados) : null;

    redes.push({
      nome,
      lojas: [...grupo]
        .sort((a, b) => b.valorEmRisco - a.valorEmRisco)
        .map((l) => ({
          clienteId: l.clienteId,
          nome: l.nome,
          valorEmRisco: l.valorEmRisco,
        })),
      valorEmRisco: grupo.reduce((s, l) => s + l.valorEmRisco, 0),
      paradoMin,
      paradoMax,
      /* Exige que TODAS as lojas tenham data — com uma sem, não dá para
         afirmar que pararam juntas, e afirmar seria inventar. */
      pararamJuntas:
        parados.length === grupo.length &&
        paradoMax !== null &&
        paradoMin !== null &&
        paradoMax - paradoMin <= JANELA_PARADA_CONJUNTA_DIAS,
    });
  }

  return redes.sort((a, b) => b.valorEmRisco - a.valorEmRisco);
}

/**
 * Quantos clientes, do maior para o menor, cobrem `alvo` do valor total.
 *
 * É o número que responde "por onde começo?" — medido na carteira real:
 * 11 clientes cobrem 66% do risco, 5 cobrem 46%. Muito mais acionável que
 * dizer se R$ 1,5 milhão é muito, que foi a pergunta que não deu para
 * responder com honestidade (ver `carteira-em-risco-por-que-nao-tem-faixa.md`).
 */
export function quantosCobrem(
  valores: readonly number[],
  alvo: number,
): { clientes: number; valor: number; total: number } | null {
  const positivos = [...valores].filter((v) => v > 0).sort((a, b) => b - a);
  const total = positivos.reduce((s, v) => s + v, 0);
  /* Sem valor não há concentração a mostrar. `null` e a tela omite o dado —
     em vez de estampar "0 clientes cobrem 65%", que é verdade vazia. */
  if (total <= 0 || positivos.length < 2) return null;

  let acumulado = 0;
  for (let i = 0; i < positivos.length; i++) {
    acumulado += positivos[i];
    if (acumulado / total >= alvo) {
      return { clientes: i + 1, valor: acumulado, total };
    }
  }
  return { clientes: positivos.length, valor: total, total };
}
