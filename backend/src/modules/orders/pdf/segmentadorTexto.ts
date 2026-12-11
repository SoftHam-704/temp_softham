/* ============================================================================
   SEGMENTADOR — dá ao modelo um problema do tamanho certo.

   ── POR QUE ISTO EXISTE (medido, não suposto) ─────────────────────────────
   Três chamadas reais do piloto contra `MOBENSANI 28072026.pdf`, 2026-08-27:

     1ª e 2ª → 502, evidência não conferia
     3ª      → 200, mas com o resultado que revelou a doença:
                 22 itens extraídos de 105
                 ZERO códigos de fábrica devolvidos
                 0 de 22 casaram com o catálogo

   E 105 de 105 códigos `MB` EXISTEM no catálogo da indústria. O modelo
   simplesmente não os devolveu.

   A causa está no texto: **5 linhas de ~3.000 caracteres**, uma por página,
   sem separador de item, com TRÊS códigos por linha (interno do cliente, OEM
   da montadora, e o do fabricante — só o último casa). O modelo tem que
   segmentar 3.000 caracteres sozinho, escolher entre três códigos e ainda
   copiar um trecho literal. São três trabalhos difíceis ao mesmo tempo, e ele
   falhou no mais importante.

   ── O QUE A SEGMENTAÇÃO RESOLVE, E O QUE NÃO ──────────────────────────────
   Resolve: o modelo passa a ler um pedaço por vez, e a evidência vira "qual
   segmento" — que é trivial de conferir e impossível de reconstruir errado.

   NÃO resolve sozinha: se o modelo continuar ignorando a coluna do código,
   segmento nenhum salva. Por isso a próxima rodada mede **quantos códigos
   voltam**, não só se a prévia passa.

   ── POR QUE JANELA FIXA, E NÃO HEURÍSTICA DE ITEM ─────────────────────────
   Quebrar por padrão de código (`MB\d+`, `IKS \d+`) daria segmentos perfeitos
   NESTE pedido — e reintroduziria exatamente o que a IA existe para evitar:
   conhecimento de layout. No dia seguinte chega um PDF com outro padrão e a
   segmentação volta a falhar, agora em silêncio.

   Janela fixa é agnóstica. O preço é o item que cai na fronteira, e a
   sobreposição paga esse preço.
   ============================================================================ */

/**
 * Tamanho da janela, em caracteres.
 *
 * Medido no PDF real: o item mediano ocupa **97 caracteres** e o p90, **110**.
 * Uma janela de 1.200 cabe ~12 itens — pequena o bastante para o modelo
 * prestar atenção em cada linha, grande o bastante para não estourar o número
 * de segmentos (14.342 chars ÷ 1.200 ≈ 14 segmentos).
 */
const TAMANHO_DA_JANELA = 1_200;

/**
 * Sobreposição entre janelas vizinhas. **Zero por padrão — e isso foi medido,
 * não assumido.**
 *
 * A intuição diz que sobreposição protege o item cortado pela fronteira. Duas
 * medições contra o PDF real desmentiram isso aqui:
 *
 * **1. Ela não protegia ninguém.** Nenhum código se perdia mesmo sem
 * sobreposição — porque um código tem ~7 caracteres e a chance de cair
 * exatamente sobre a fronteira de uma janela de 1.200 é ínfima:
 *
 *     janela  sobrep  segs  duplicados  perdidos  inflação
 *       1200     200    15          17         0      +20%
 *       1200       0    12           0         0       +1%   ← padrão
 *
 * **2. E ela ATRAPALHAVA.** Os 17 códigos duplicados chegavam ao modelo duas
 * vezes, e ele parecia descartar vizinhos junto ao deduplicar. Provado por
 * chamada real:
 *
 *     sobreposição 200 → 83 itens · 75 códigos
 *     sobreposição   0 → **90 itens · 84 códigos**
 *
 * ⚠️ **Zero não é seguro em geral** — num documento cujo item ocupe centenas
 * de caracteres, a fronteira passaria a cortar item de verdade. Por isso o
 * valor é configurável (`PDF_IA_SEGMENTO_SOBREPOSICAO`): se um layout futuro
 * mostrar código sumindo, sobe-se sem tocar em código.
 */
const SOBREPOSICAO = Number(process.env.PDF_IA_SEGMENTO_SOBREPOSICAO ?? 0);

export type SegmentoDeTexto = Readonly<{
  /** `S001`, `S002`… — o que o modelo devolve em vez de copiar texto. */
  id: string;
  /** Offset no texto original. Mantém a evidência ancorada no documento. */
  inicio: number;
  fim: number;
  texto: string;
}>;

/**
 * Fatia o texto em janelas sobrepostas e numeradas.
 *
 * Texto menor que uma janela vira um segmento só — sem sobreposição, sem
 * fatia vazia no fim.
 */
export function segmentarTexto(
  texto: string,
  opcoes: { janela?: number; sobreposicao?: number } = {},
): SegmentoDeTexto[] {
  const janela = Math.max(1, Math.trunc(opcoes.janela ?? TAMANHO_DA_JANELA));
  /* A sobreposição precisa ser MENOR que a janela, senão o passo vira zero ou
     negativo e o laço não avança — travando o processo em vez de falhar. */
  const sobreposicao = Math.min(
    janela - 1,
    Math.max(0, Math.trunc(opcoes.sobreposicao ?? SOBREPOSICAO)),
  );
  const passo = janela - sobreposicao;

  if (!texto) return [];
  if (texto.length <= janela) {
    return [{ id: "S001", inicio: 0, fim: texto.length, texto }];
  }

  const segmentos: SegmentoDeTexto[] = [];
  for (let inicio = 0; inicio < texto.length; inicio += passo) {
    const fim = Math.min(inicio + janela, texto.length);
    segmentos.push({
      id: `S${String(segmentos.length + 1).padStart(3, "0")}`,
      inicio,
      fim,
      texto: texto.slice(inicio, fim),
    });
    /* Chegou ao fim do texto: parar aqui evita uma última janela que seria só
       a cauda já coberta pela sobreposição da anterior. */
    if (fim >= texto.length) break;
  }
  return segmentos;
}

/**
 * O texto como o modelo vê: cada segmento prefixado pelo seu id.
 *
 * O prefixo é o contrato — é dele que o modelo tira o `segmentoId`, e é por
 * isso que ele vai em linha própria, separado do conteúdo.
 */
export function textoComSegmentos(
  segmentos: readonly SegmentoDeTexto[],
): string {
  return segmentos.map((s) => `[${s.id}]\n${s.texto}`).join("\n\n");
}

/**
 * O item citou um segmento que existe?
 *
 * É a trava que substitui o `texto.includes(trecho)`. Vale a mesma disciplina
 * de antes: **não conseguir comprovar não derruba a análise** — marca a linha
 * (`comprovada: false`) e o REP decide. Ver a decisão de 2026-08-27 em
 * `specs/por-que-o-v1-resolve-e-o-v2-nao.md`.
 */
export function comprovarPorSegmento(
  segmentoId: unknown,
  segmentos: readonly SegmentoDeTexto[],
): boolean {
  if (typeof segmentoId !== "string" || !segmentoId.trim()) return false;
  const alvo = segmentoId.trim().toUpperCase();
  return segmentos.some((s) => s.id === alvo);
}
