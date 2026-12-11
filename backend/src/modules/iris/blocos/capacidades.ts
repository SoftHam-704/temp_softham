/**
 * PARSER ÚNICO das capacidades que a casca declara no corpo do chat (F2.5; contrato blocos_v1 §2.1).
 *
 * Puro. Entra o que veio em `req.body.capacidades` (qualquer coisa: o cliente é externo); sai o conjunto das capacidades
 * CONHECIDAS que ele declarou. Desconhecida, não-string ou lixo é ignorada em silêncio. Comparação EXATA, sem aparar
 * nem mudar caixa: é o que `Array.isArray(x) && x.includes("…")` fazia nos dois pontos que liam à mão, e o teste
 * prova a equivalência (assim as capacidades que já existiam não mudam de comportamento).
 */
export const CAPACIDADES_CONHECIDAS = [
  "cartao_previa_v1",
  "sinal_de_vida_v1",
  "conversas_v1",
  "blocos_v1",
] as const;
export type Capacidade = (typeof CAPACIDADES_CONHECIDAS)[number];

export function lerCapacidades(bruto: unknown): ReadonlySet<Capacidade> {
  const saida = new Set<Capacidade>();
  if (!Array.isArray(bruto)) return saida;
  for (const item of bruto) {
    if (typeof item !== "string") continue;
    const conhecida = CAPACIDADES_CONHECIDAS.find((c) => c === item);
    if (conhecida) saida.add(conhecida);
  }
  return saida;
}

/** Interruptor `IRIS_BLOCOS_V1`: só o texto exato `"true"` liga. Lido a cada chamada (a cada turno), nunca em cache. */
export function blocosV1Ligado(
  ambiente: NodeJS.ProcessEnv = process.env,
): boolean {
  return ambiente.IRIS_BLOCOS_V1 === "true";
}

/**
 * O caminho novo (captura, fontes, projeção, evento `blocos`) só roda com o interruptor LIGADO **e** a capacidade
 * `blocos_v1` declarada. Qualquer outra combinação: nada novo roda e o stream é o de antes.
 */
export function caminhoDeBlocosAtivo(
  capacidades: ReadonlySet<Capacidade>,
  ambiente: NodeJS.ProcessEnv = process.env,
): boolean {
  return blocosV1Ligado(ambiente) && capacidades.has("blocos_v1");
}
