/* ============================================================================
   COBERTURA — a prévia não pode parecer completa sem estar.

   ── O PROBLEMA QUE ISTO RESOLVE (medido, 2026-08-27) ──────────────────────
   A 4ª chamada do piloto foi um sucesso: 59 itens, 57 códigos, ZERO linhas não
   comprovadas, 59 de 59 casando com o catálogo.

   E o documento tem **105 itens**.

   O modelo leu 56% e **nada na resposta dizia isso**. Todas as linhas que
   vieram estavam certas e comprovadas, então a tela mostraria uma prévia
   impecável — e o REP não teria como saber que faltam 46 itens.

   🔴 É o pior tipo de falha: silenciosa e convincente. Melhor uma prévia que
   avisa "provavelmente faltam itens" do que uma que mente por omissão.

   ── COMO SE CONTA SEM CONHECER O LAYOUT ───────────────────────────────────
   Contar itens de um documento cujo layout não se conhece é impossível com
   exatidão — se fosse possível, o parser determinístico já teria resolvido o
   pedido inteiro e a IA não seria necessária.

   O que É possível: contar **candidatos a código de produto** — tokens que
   começam com letra e contêm dígito (`MB9292A`, `IKS1102`, `5000BA`). Medido
   no PDF real:

       candidatos encontrados : 128
       códigos reais          : 105
       excedente              :  23  (códigos OEM, fragmentos como G6/G7/S10)

   ⚠️ **Ele SUPERESTIMA, e é assim que tem que ser.** Um contador que
   subestima deixaria passar cobertura baixa em silêncio — exatamente o
   problema que veio resolver. Superestimar só custa um alerta a mais.

   Por isso o número NÃO vai para a tela como "o documento tem N itens". Ele
   serve para uma pergunta binária: **a extração ficou muito abaixo do que o
   documento sugere?**
   ============================================================================ */

/**
 * Candidato a código de produto: começa com letra, contém dígito.
 *
 * Casa `MB9292A`, `IKS1102`, `5000BA`… e também lixo como `G6`. O lixo é
 * aceitável (ver o cabeçalho); o que não pode é deixar código de fora.
 */
const CANDIDATO_A_CODIGO = /\b[A-Z]+\d[A-Z0-9]*\b/g;

/**
 * Abaixo desta fração do esperado, a extração é considerada suspeita.
 *
 * 0,7 vem da medição: com 128 candidatos, o alerta acende abaixo de ~90 itens.
 * A 4ª chamada devolveu 59 (46%) — acenderia, corretamente. Uma extração de 95
 * de 105 (90%) não acenderia, e também está certo: o contador superestima,
 * então exigir 100% faria o alerta tocar sempre.
 */
const COBERTURA_MINIMA = 0.7;

export type CoberturaDaExtracao = Readonly<{
  /** Itens que a análise devolveu. */
  extraidos: number;
  /** Candidatos a código no documento. ⚠️ SUPERESTIMA — ver o cabeçalho. */
  candidatosNoDocumento: number;
  /**
   * 🔴 A extração parece incompleta?
   *
   * `true` ⇒ a tela precisa avisar que provavelmente faltam itens. Não é
   * certeza — o contador é aproximado —, e por isso o texto que o REP lê fala
   * em "pode faltar", nunca em "faltam N".
   */
  possivelmenteIncompleta: boolean;
}>;

export function medirCobertura(
  textoDoDocumento: string,
  itensExtraidos: number,
): CoberturaDaExtracao {
  const candidatos = new Set(
    textoDoDocumento.toUpperCase().match(CANDIDATO_A_CODIGO) ?? [],
  ).size;

  return {
    extraidos: itensExtraidos,
    candidatosNoDocumento: candidatos,
    /* Sem candidato nenhum não há o que comparar — e alertar aí seria alarme
       falso num documento que talvez nem tenha códigos. */
    possivelmenteIncompleta:
      candidatos > 0 && itensExtraidos < candidatos * COBERTURA_MINIMA,
  };
}
