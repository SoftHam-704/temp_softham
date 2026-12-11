/**
 * `precoResolver` — O RESOLVER ÚNICO DE PREÇO DO V2.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * LEI: quem calcula preço é ESTE arquivo, no BACKEND. Ponto.
 * ══════════════════════════════════════════════════════════════════════════
 * O frontend NUNCA recalcula: recebe `preco` e `motivo` prontos e mostra.
 * É requisito de Hamilton pro módulo Pedidos, e é o que impede o V2 de
 * repetir o retalho do V1 — lá a mesma conta vive em CINCO lugares
 * (`ItemsSection`, `ConferenciaSection`, os 3 modais de importação e o
 * `OrderPdfReport`), e eles precisam concordar por disciplina, não por
 * construção.
 *
 * ── ORIGEM (porte fiel, 2026-08-04) ───────────────────────────────────────
 * Base: `RepOne/backend/src/shared/utils/preco-resolver.ts` — o resolver
 * CANÔNICO do V1, com as 3 prioridades de cascata.
 *
 * ⚠️ NÃO usar como referência o `RepOne/src/shared/utils/precoResolver.ts`
 * (espelho do frontend): ele declara no cabeçalho ser "lógica matemática
 * IDÊNTICA" ao do backend, e **não é** — faltam nele as duas prioridades de
 * desconto por grupo (`cli_descpro` e `grupo_desc`). Divergência medida em
 * 2026-08-04; foi o que me fez descrever a hierarquia errada antes de ler o
 * canônico. No V2 existe UM arquivo, então o problema deixa de existir.
 *
 * ── O QUE FOI UNIFICADO ───────────────────────────────────────────────────
 * O V1 tem a política do MENOR PREÇO (`fornecedores.for_usa_menor_preco`) só
 * no FRONTEND (`ItemsSection.tsx:530-568`), fora do resolver canônico. Aqui
 * ela entra como um ramo do mesmo resolver — é a mesma decisão de preço, não
 * pode morar em outro lugar.
 *
 * ── 🔴 A ARMADILHA DO ZERO × NULL (medida, 2026-08-04) ────────────────────
 * "Sem preço" tem DUAS representações no dado real, e elas convivem na MESMA
 * indústria: a lista `SAMPEL/SAMKIT` grava `0`, a `SAMPEL/.../SAMPREMIUM`
 * grava `NULL`. Nas 22.220 linhas importadas da Mark-press, um
 * `COALESCE(promo, especial, bruto)` ingênuo devolveria **preço ZERO em
 * 14.165** — enquanto as linhas SEM preço de verdade são **5**.
 * ⇒ Por isso a regra aqui é sempre `Number(x) || 0` + teste `> 0`, NUNCA
 *   `COALESCE`. Se algum dia isto virar SQL, tem que ser `NULLIF(col, 0)`.
 */

export type Canal = "varejo" | "distribuidor";

export interface PrecosProduto {
  precoBruto: number;
  precoPromo: number;
  precoEspecial: number;
  /** Indústrias que cobram por kg: preço por peso × peso do produto. */
  precoPeso?: number;
  pesoProduto?: number;
  /** `cad_tabelaspre.itab_descontoadd` — entra na cascata como MAIS UM %. */
  descontoAdd?: number;
}

export interface PoliticaCliente {
  canal: Canal;
  /** `cli_desc1..cli_desc11` do `cli_ind`, na ordem. Percentuais (5 = 5%). */
  descontos: number[];
  /** Prio 1 — `cli_descpro` indexado por `cad_prod.pro_grupo`. */
  descontosPorGrupoCliente?: Record<number, number[]>;
  /** Prio 2 — `grupo_desc` indexado por `cad_tabelaspre.itab_grupodesconto`. */
  descontosPorGrupoTabela?: Record<number, number[]>;
}

export interface ProdutoContexto {
  proGrupo?: number | null;
  itabGrupoDesconto?: number | null;
}

/** Promo por cliente × indústria × item. Os dois modos são MUTUAMENTE EXCLUSIVOS. */
export interface PromoCliente {
  /** Modo 'D' — empilha na cascata como mais um %. */
  promoPct?: number;
  /** Modo 'L' — líquido absoluto: vence tudo e zera a cascata. */
  promoLiq?: number;
}

export interface PrecoResolvido {
  preco: number;
  precoBase: number;
  /** `true` quando o preço é líquido absoluto (não aceitou cascata). */
  isPromo: boolean;
  descontosAplicados: number[];
  /** Explicação legível da decisão — o front MOSTRA, não recalcula. */
  motivo: string;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Aplica uma cascata multiplicativa (nunca soma) e devolve o que de fato entrou. */
function aplicarCascata(
  base: number,
  cascata: number[],
): { preco: number; aplicados: number[] } {
  let preco = base;
  const aplicados: number[] = [];
  for (const d of cascata) {
    if (d > 0) {
      preco = preco * (1 - d / 100);
      aplicados.push(d);
    }
  }
  return { preco, aplicados };
}

/**
 * Escolhe QUAL cascata vale, na hierarquia do V1 (decidido ANTES do preço):
 *   Prio 1 `cli_descpro[pro_grupo]`          — desconto do cliente naquele grupo de produto
 *   Prio 2 `grupo_desc[itab_grupodesconto]`  — desconto associado à linha da tabela
 *   Prio 3 `cli_desc1..11`                   — política padrão do cliente na indústria
 * Uma cascata só de zeros NÃO conta como match (é o critério do V1: `.some(d => d > 0)`).
 */
function resolverCascata(
  politica: PoliticaCliente,
  produto?: ProdutoContexto,
): { descontos: number[]; motivo: string } {
  const proGrupo = produto?.proGrupo != null ? Number(produto.proGrupo) : null;
  const itabGrupo =
    produto?.itabGrupoDesconto != null
      ? Number(produto.itabGrupoDesconto)
      : null;

  const matchCli =
    proGrupo != null && politica.descontosPorGrupoCliente
      ? politica.descontosPorGrupoCliente[proGrupo]
      : undefined;
  if (matchCli && matchCli.some((d) => d > 0)) {
    return {
      descontos: matchCli.map((d) => Number(d) || 0),
      motivo: `cli_descpro[grupo=${proGrupo}]`,
    };
  }

  const matchTab =
    itabGrupo != null && politica.descontosPorGrupoTabela
      ? politica.descontosPorGrupoTabela[itabGrupo]
      : undefined;
  if (matchTab && matchTab.some((d) => d > 0)) {
    return {
      descontos: matchTab.map((d) => Number(d) || 0),
      motivo: `grupo_desc[id=${itabGrupo}]`,
    };
  }

  return {
    descontos: (politica.descontos || []).map((d) => Number(d) || 0),
    motivo: "cli_ind padrão",
  };
}

export interface OpcoesResolucao {
  /**
   * `fornecedores.for_usa_menor_preco` DAQUELA indústria.
   *
   * ⚠️ É por REGISTRO de indústria, não por empresa: na Alca Rep a mesma
   * METALURGICA RIOSULENSE SA está cadastrada 3× (RIOSULENSE, RIO_SCHERER,
   * RIO_EXPORT) com a flag ligada em duas e desligada numa.
   */
  usaMenorPreco?: boolean;
}

/**
 * Resolve o preço unitário final de um item.
 *
 * ── CAMINHO PADRÃO (flag desligada) ───────────────────────────────────────
 *   0. promo do CLIENTE (líquido) → vence tudo, zera a cascata
 *   1. promo da TABELA  (líquido) → vence, zera a cascata
 *   2. base por CANAL: distribuidor → especial (ou bruto se não houver)
 *                      varejo      → SEMPRE bruto (ignora o especial)
 *   3. preço por peso sobrescreve a base, se aplicável
 *   4. aplica a cascata × `itab_descontoadd` × promo% do cliente
 *
 * ⚠️ Note o passo 1: com promo preenchido, ele **retorna na hora** — mesmo
 * que o bruto COM a cascata do cliente ficasse mais barato. É exatamente
 * essa a lacuna que a política do menor preço fecha.
 *
 * ── CAMINHO MENOR PREÇO (flag ligada) ─────────────────────────────────────
 * Compara FINAL contra FINAL: o bruto **já descontado** disputa com o promo
 * e o especial crus, e vence o MENOR. Se o vencedor for promo ou especial, a
 * cascata é zerada (esses dois são líquidos absolutos neste ramo — inclusive
 * o especial, que no caminho padrão aceitaria desconto).
 * Medido no dado real (Riosulense/Mark-press): para o bruto vencer o promo
 * seria preciso uma cascata de **47% a 72%** — varejo comum (~21%) nunca
 * chega; distribuidor com cascata pesada, sim.
 */
export function resolverPrecoFinal(
  precos: PrecosProduto,
  politica: PoliticaCliente,
  produto?: ProdutoContexto,
  promoCliente?: PromoCliente,
  opcoes?: OpcoesResolucao,
): PrecoResolvido {
  // `|| 0` + teste `> 0`: trata `0` e `NULL` como "sem preço" (ver a armadilha
  // do ZERO × NULL no cabeçalho). NUNCA COALESCE.
  const bruto = Number(precos.precoBruto) || 0;
  const promo = Number(precos.precoPromo) || 0;
  const especial = Number(precos.precoEspecial) || 0;
  const precoPeso = Number(precos.precoPeso) || 0;
  const pesoProduto = Number(precos.pesoProduto) || 0;
  const descontoAdd = Number(precos.descontoAdd) || 0;

  const promoClienteLiq = Number(promoCliente?.promoLiq) || 0;
  const promoClientePct = Number(promoCliente?.promoPct) || 0;
  const conflitoPromo = promoClienteLiq > 0 && promoClientePct > 0;

  const canal = politica.canal === "distribuidor" ? "distribuidor" : "varejo";
  const { descontos, motivo: cascataMotivo } = resolverCascata(
    politica,
    produto,
  );

  // 0. Promo do CLIENTE (líquido) — prioridade MÁXIMA nos dois caminhos.
  //    Vence inclusive a promo da tabela. Se vierem os dois modos (o banco
  //    barra com CHECK, mas defendemos igual), o LÍQUIDO vence.
  if (promoClienteLiq > 0) {
    return {
      preco: round2(promoClienteLiq),
      precoBase: promoClienteLiq,
      isPromo: true,
      descontosAplicados: [],
      motivo:
        "promo cliente (líquido)" +
        (conflitoPromo ? " — promoPct ignorado (líquido vence, XOR)" : ""),
    };
  }

  // ── RAMO MENOR PREÇO ────────────────────────────────────────────────────
  if (opcoes?.usaMenorPreco) {
    const cascataBruto =
      descontoAdd > 0 ? [...descontos, descontoAdd] : descontos;
    const { preco: netBruto, aplicados } = aplicarCascata(bruto, cascataBruto);

    type Candidato = {
      net: number;
      raw: number;
      liquido: boolean;
      nome: string;
    };
    const candidatos: Candidato[] = [
      { net: netBruto, raw: bruto, liquido: false, nome: "bruto c/ cascata" },
    ];
    if (promo > 0)
      candidatos.push({
        net: promo,
        raw: promo,
        liquido: true,
        nome: "promo",
      });
    if (especial > 0)
      candidatos.push({
        net: especial,
        raw: especial,
        liquido: true,
        nome: "especial",
      });

    // `<=` mantém o PRIMEIRO em caso de empate — ou seja, o bruto tem
    // preferência quando empata, igual ao `reduce` do V1.
    const vencedor = candidatos.reduce((a, b) => (a.net <= b.net ? a : b));

    if (vencedor.liquido) {
      // Promo E especial são líquidos absolutos AQUI (diferente do caminho
      // padrão, onde o especial aceitaria cascata).
      let preco = vencedor.raw;
      const aplicadosPos: number[] = [];
      if (promoClientePct > 0) {
        preco = preco * (1 - promoClientePct / 100);
        aplicadosPos.push(promoClientePct);
      }
      return {
        preco: round2(preco),
        precoBase: round2(vencedor.raw),
        isPromo: true,
        descontosAplicados: aplicadosPos,
        motivo:
          `menor preço: ${vencedor.nome} (${round2(vencedor.net)}) venceu` +
          (promoClientePct > 0 ? ` × promoCli ${promoClientePct}%` : ""),
      };
    }

    let preco = netBruto;
    const todos = [...aplicados];
    if (promoClientePct > 0) {
      preco = preco * (1 - promoClientePct / 100);
      todos.push(promoClientePct);
    }
    return {
      preco: round2(preco),
      precoBase: round2(bruto),
      isPromo: false,
      descontosAplicados: todos,
      motivo:
        `menor preço: bruto c/ cascata (${round2(netBruto)}) venceu × ${cascataMotivo}` +
        (todos.length ? ` ${todos.map((d) => `${d}%`).join("+")}` : ""),
    };
  }

  // ── CAMINHO PADRÃO ──────────────────────────────────────────────────────
  // 1. Promo da tabela é líquido absoluto — RETORNA NA HORA.
  if (promo > 0) {
    return {
      preco: round2(promo),
      precoBase: promo,
      isPromo: true,
      descontosAplicados: [],
      motivo: "promo (líquido)",
    };
  }

  // 2. Base por canal — varejo IGNORA o especial, sempre.
  let precoBase: number;
  let baseMotivo: string;
  if (canal === "distribuidor") {
    if (especial > 0) {
      precoBase = especial;
      baseMotivo = "especial (distribuidor)";
    } else {
      precoBase = bruto;
      baseMotivo = "bruto (distribuidor s/ especial)";
    }
  } else {
    precoBase = bruto;
    baseMotivo = "bruto (varejo)";
  }

  // 3. Preço por peso sobrescreve a base.
  if (precoPeso > 0 && pesoProduto > 0) {
    precoBase = precoPeso * pesoProduto;
    baseMotivo = `${baseMotivo} → peso (${precoPeso} × ${pesoProduto})`;
  }

  // 4. Cascata + desconto adicional da tabela + promo% do cliente.
  //    Sempre MULTIPLICATIVO, nunca soma.
  let cascata = descontoAdd > 0 ? [...descontos, descontoAdd] : descontos;
  if (promoClientePct > 0) cascata = [...cascata, promoClientePct];
  const { preco, aplicados } = aplicarCascata(precoBase, cascata);

  return {
    preco: round2(preco),
    precoBase: round2(precoBase),
    isPromo: false,
    descontosAplicados: aplicados,
    motivo:
      baseMotivo +
      (aplicados.length
        ? ` × ${cascataMotivo}${descontoAdd > 0 ? "+add" : ""}` +
          `${promoClientePct > 0 ? "+promoCli" : ""} ` +
          aplicados.map((d) => `${d}%`).join("+")
        : ""),
  };
}

/** Monta a `PoliticaCliente` a partir de uma linha de `cli_ind`. */
export function montarPoliticaDeCliInd(
  row: Record<string, unknown>,
): PoliticaCliente {
  const descontos: number[] = [];
  for (let i = 1; i <= 11; i++) {
    descontos.push(Number(row?.[`cli_desc${i}`] || 0) || 0);
  }
  return {
    canal:
      String(row?.cli_canal || "varejo") === "distribuidor"
        ? "distribuidor"
        : "varejo",
    descontos,
  };
}
