/* ============================================================================
   A REDE DE SEGURANÇA — tabela em markdown vira `relacao` antes de chegar à tela.

   ── Por que existe (medido em 2026-08-28) ─────────────────────────────────
   Hamilton: *"A Iris foi rebaixada a um simples BOT, respondendo apenas
   texto."* Fiz construtores para as tools que ele testou, e escrevi no prompt
   a lei "NÃO DESENHE TABELA NO TEXTO".

   **Ela tabulou mesmo assim.** Medido na tela: 45 pipes no modal, com a lei
   já no prompt. E na terceira pergunta chamou uma tool diferente das que eu
   tinha coberto — o que mostra o tamanho real do problema:

     · são 24 tools sem superfície;
     · a cada pergunta o modelo escolhe uma delas;
     · tabular em markdown é o comportamento PADRÃO de um LLM, e instrução
       sozinha não vence padrão forte.

   Construtor por tool é o certo, e vamos fazer os 24 — mas leva tempo, e
   enquanto isso o REP vê pipes. **Esta peça é a rede embaixo**: determinística,
   sem modelo, vale para todas de uma vez.

   ── O que ela NÃO é ───────────────────────────────────────────────────────
   Não é substituto de construtor. Um construtor sabe o que cada coluna
   significa (formato de moeda, o que é chave, o que vira gráfico); esta peça
   só reconhece a FORMA de uma tabela e a converte, tratando tudo como texto
   quando não tem certeza.

   Quando a tool ganhar superfície própria, o texto dela deixa de trazer
   tabela e esta rede não dispara. É o desenho certo: ela some sozinha à
   medida que o trabalho avança.

   ── A regra de ouro ───────────────────────────────────────────────────────
   Na dúvida, NÃO converte. Uma tabela mal reconhecida vira colunas trocadas —
   pior que o markdown cru, porque tem cara de dado conferido.
   ============================================================================ */

export interface TabelaExtraida {
  columns: {
    key: string;
    label: string;
    format: "text" | "currency_brl" | "integer";
  }[];
  rows: Record<string, string | number>[];
  /** O texto SEM a tabela — vira a narrativa, que é a leitura. */
  textoLimpo: string;
}

/** Linha de separação do markdown: `|---|---|` (com ou sem `:` de alinhamento). */
const SEPARADOR = /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/;

/** Quebra `| a | b |` em `["a","b"]`. */
function celulas(linha: string): string[] {
  return linha
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split("|")
    .map((c) => c.trim());
}

/**
 * `R$ 6.210,15` → `6210.15`. Devolve `null` quando não é número BR — e aí a
 * coluna inteira fica como texto, que é o comportamento seguro.
 */
function numeroBR(v: string): number | null {
  const limpo = v
    .replace(/R\$\s*/gi, "")
    .replace(/\./g, "")
    .replace(",", ".")
    .replace(/[^\d.-]/g, "")
    .trim();
  if (!limpo || !/^-?\d+(\.\d+)?$/.test(limpo)) return null;
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

/**
 * A coluna tem cara de dinheiro?
 *
 * 🔴 A primeira versão casava a palavra "total" no rótulo, e marcou
 * "Total Quantidade" (peças!) como moeda — visto NA TELA em 2026-08-28, não
 * no teste. "Total" sozinho não diz nada: existe total de peças, de pedidos,
 * de itens. Foi a mesma armadilha do dia inteiro — o teste passava porque eu
 * tinha escolhido rótulos que me davam razão.
 *
 * O sinal FORTE é o `R$`, na célula ou no rótulo. As palavras de valor entram
 * só quando NÃO há contra-indicação de contagem no mesmo rótulo.
 */
const CONTAGEM =
  /quantidade|qtde|qtd|peças|pecas|itens|pedidos|clientes|unidades/i;

function pareceDinheiro(rotulo: string, valores: string[]): boolean {
  if (valores.some((v) => /R\$/.test(v))) return true;
  if (/R\$/.test(rotulo)) return true;
  if (CONTAGEM.test(rotulo)) return false;
  return /valor|faturamento|preço|preco|ticket|receita|venda/i.test(rotulo);
}

/**
 * Acha a PRIMEIRA tabela markdown do texto e a converte.
 *
 * Devolve `null` quando não há tabela, quando ela é degenerada (menos de 2
 * colunas ou menos de 2 linhas de dado) ou quando as linhas não têm largura
 * consistente — nesses casos o texto segue inteiro, como antes.
 */
export function extrairTabela(texto: string): TabelaExtraida | null {
  const linhas = texto.split("\n");

  /* Acha um cabeçalho seguido de separador — a assinatura da tabela GFM. */
  let iCab = -1;
  for (let i = 0; i < linhas.length - 1; i++) {
    if (linhas[i].includes("|") && SEPARADOR.test(linhas[i + 1])) {
      iCab = i;
      break;
    }
  }
  if (iCab === -1) return null;

  const cabecalho = celulas(linhas[iCab]).filter((c) => c !== "");
  if (cabecalho.length < 2) return null;

  /* Corpo: linhas seguintes com pipe, até a primeira que não tenha. */
  const corpo: string[][] = [];
  for (let i = iCab + 2; i < linhas.length; i++) {
    const l = linhas[i];
    if (!l.includes("|")) break;
    if (SEPARADOR.test(l)) continue;
    const c = celulas(l);
    /* Largura diferente = tabela malformada. Não adivinha qual coluna caiu. */
    if (c.length !== cabecalho.length) continue;
    corpo.push(c);
  }
  if (corpo.length < 2) return null;

  const colunas = cabecalho.map((rotulo, i) => {
    const valores = corpo.map((r) => r[i] ?? "");
    const numericos = valores.map(numeroBR);
    const todosNumericos =
      numericos.every((n) => n !== null) && numericos.length > 0;

    return {
      key: `c${i}`,
      label: rotulo,
      format: (todosNumericos
        ? pareceDinheiro(rotulo, valores)
          ? "currency_brl"
          : "integer"
        : "text") as "text" | "currency_brl" | "integer",
    };
  });

  const rows = corpo.map((r) => {
    const linha: Record<string, string | number> = {};
    colunas.forEach((col, i) => {
      const bruto = r[i] ?? "";
      const n = numeroBR(bruto);

      if (col.format === "text") {
        linha[col.key] = bruto;
      } else if (col.format === "currency_brl") {
        /* NÚMERO: a casca formata `currency_brl` desde o alpha.18 (o gate dela
           é `typeof === number`). Assim a coluna também ORDENA. */
        linha[col.key] = n === null ? bruto : n;
      } else {
        /* `?? bruto` é a rede da rede: se a conversão falhar numa célula que o
           teste de coluna aprovou, o texto original passa em vez de virar 0 —
           zero é um número que mente. */
        linha[col.key] = n ?? bruto;
      }
    });
    return linha;
  });

  /* Remove a tabela do texto e limpa as sobras — o que fica é a LEITURA. */
  const fim = iCab + 2 + corpo.length;
  const textoLimpo = [...linhas.slice(0, iCab), ...linhas.slice(fim)]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { columns: colunas, rows, textoLimpo };
}
