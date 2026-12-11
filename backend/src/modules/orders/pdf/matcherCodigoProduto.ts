/**
 * Match determinístico de código de fábrica para a prévia de importação.
 *
 * Esta peça recebe um catálogo já autorizado/injetado; ela não lê banco e não
 * usa `pro_codigonormalizado` como identidade. Se a normalização produzir mais
 * de um candidato, a resposta é ambígua — nunca uma escolha arbitrária.
 */

export type ProdutoParaMatch = Readonly<{
  id: string;
  codigo: string;
  descricao: string;
  /** `pro_conversao` do catálogo: LISTA de códigos de concorrentes, separada por
   *  barra (às vezes ; ou espaço). Opcional — 14,6% da frota preenche. */
  conversao?: string | null;
}>;

export type RegraDeMatch =
  "de_para_cliente" | "exato" | "normalizado" | "sufixo_tecnico" | "conversao";

export type MatchCodigoProduto =
  | Readonly<{
      estado: "resolvido";
      regra: RegraDeMatch;
      produto: ProdutoParaMatch;
    }>
  | Readonly<{
      estado: "ambiguo";
      candidatos: readonly ProdutoParaMatch[];
    }>
  | Readonly<{ estado: "nao_encontrado" }>;

/**
 * Chave de comparação, não chave de banco nem identidade de produto. Preserva
 * todos os dígitos e só remove separadores visuais antes de comparar códigos
 * explicitamente fornecidos pelo catálogo.
 */
export function normalizarCodigoParaBusca(codigo: string): string {
  return codigo
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function resultadoUnico(
  candidatos: readonly ProdutoParaMatch[],
  regra: RegraDeMatch,
): MatchCodigoProduto {
  if (candidatos.length === 1) {
    return { estado: "resolvido", regra, produto: candidatos[0]! };
  }
  if (candidatos.length > 1) return { estado: "ambiguo", candidatos };
  return { estado: "nao_encontrado" };
}

/**
 * Separa no máximo três letras finais, que a amostra SOLOPES provou serem tipo
 * de peça. Quatro ou mais letras não são removidas: ampliar a regra para fazer
 * uma amostra casar seria abrir correspondência errada para toda a frota.
 */
function semSufixoTecnico(codigoNormalizado: string): string | null {
  const match = codigoNormalizado.match(/^(.*\d)([A-Z]{1,3})$/);
  return match?.[1] ?? null;
}

/**
 * Quebra `pro_conversao` em códigos individuais.
 *
 * MEDIDO na frota (2026-08-26): 103.912 de 711.866 produtos (14,6%) preenchem o
 * campo; ele chega a 1.211 chars e a UMA célula com 45+ códigos separados por
 * barra (`;` e espaço aparecem em minoria). Em autopeça a conversão guarda o
 * código do CONCORRENTE do mesmo item — o cliente frequentemente pede por ele.
 *
 * ⚠️ ESPAÇO NÃO É SEPARADOR (decidido em 2026-08-26, na revisão adversarial).
 * O campo é texto livre digitado por humano: tratar espaço como separador faz
 * cada PALAVRA virar código candidato. Medido no código real: a conversão
 * "SUBSTITUI O CODIGO ANTIGO SL019" casava com a palavra "O" e — pior — com
 * `SL019`, concluindo que o produto É o código que o texto diz ter substituído.
 * E `MB 2223` (código composto) casava com "MB" e falhava com "MB2223": errado
 * nos dois sentidos. Só `/`, `;` e `,` separam; espaço fica DENTRO do token e é
 * removido pela normalização, então `MB 2223` casa com `MB2223`.
 *
 * ⚠️ POR QUE TOKEN E NÃO `LIKE`: o V1 busca com `LIKE '%x%'` porque é uma tela de
 * pesquisa, onde trazer demais é aceitável. Aqui NÃO é: `LIKE '%4PK815%'` casaria
 * dentro de `4PK0815`, e o matcher decide item de pedido. Comparação é por token
 * inteiro, com igualdade — e continua exigindo candidato ÚNICO.
 */
function tokensDeConversao(conversao: string | null | undefined): string[] {
  if (!conversao) return [];
  return conversao
    .split(/[/;,]+/)
    .map(normalizarCodigoParaBusca)
    .filter((token) => token.length > 0);
}

/**
 * Ordem deliberada: exato → normalizado único → base sem sufixo técnico única
 * → conversão única.
 * Fuzzy, descrição e código do ERP do cliente permanecem fora da Fase 1.
 */
export function casarCodigoDeFabrica(
  codigoFabrica: string,
  catalogo: readonly ProdutoParaMatch[],
): MatchCodigoProduto {
  const codigo = codigoFabrica.trim().toUpperCase();

  /* GUARDA DE DOMÍNIO. O alvo real é o cabeçalho `000002 - COMPRADOR`, que o
     parser poderia oferecer como se fosse item: código PURAMENTE numérico não é
     código de fábrica nesta Fase.

     ⚠️ Corrigido em 2026-08-26. A guarda anterior era `^[A-Z][A-Z0-9]*$` —
     exigia LETRA INICIAL, e com isso rejeitava silenciosamente todo código que
     começa com dígito. A frota está cheia deles (`4PK0815`, `21801009`, `01610`,
     `23141`). A amostra SOLOPES não expôs a falha porque seus 128 códigos
     começam com `S`: foi sorte de amostra, não desenho.

     A regra é LETRA **e** DÍGITO, em qualquer posição — a mesma do parser. Só
     dígitos = o comprador `000002`; só letras = o nome dele (`MILTON`). Exigir
     letra INICIAL ia muito além e derrubava código legítimo. */
  if (!/^[A-Z0-9]+$/.test(codigo)) return { estado: "nao_encontrado" };
  if (!/[A-Z]/.test(codigo) || !/\d/.test(codigo))
    return { estado: "nao_encontrado" };

  const exatos = catalogo.filter(
    (produto) => produto.codigo.trim().toUpperCase() === codigo,
  );
  const porExato = resultadoUnico(exatos, "exato");
  if (porExato.estado !== "nao_encontrado") return porExato;

  const normalizado = normalizarCodigoParaBusca(codigo);
  const porNormalizado = resultadoUnico(
    catalogo.filter(
      (produto) => normalizarCodigoParaBusca(produto.codigo) === normalizado,
    ),
    "normalizado",
  );
  if (porNormalizado.estado !== "nao_encontrado") return porNormalizado;

  const base = semSufixoTecnico(normalizado);
  if (base) {
    const porSufixo = resultadoUnico(
      catalogo.filter(
        (produto) => normalizarCodigoParaBusca(produto.codigo) === base,
      ),
      "sufixo_tecnico",
    );
    if (porSufixo.estado !== "nao_encontrado") return porSufixo;
  }

  /* Última camada: o código do concorrente, na conversão. Compara contra o
     código como veio (`normalizado`), não contra a base sem sufixo — a lista de
     conversão traz códigos completos, e cruzar as duas heurísticas ampliaria o
     alcance sem evidência que sustente. */
  return resultadoUnico(
    catalogo.filter((produto) =>
      tokensDeConversao(produto.conversao).includes(normalizado),
    ),
    "conversao",
  );
}
