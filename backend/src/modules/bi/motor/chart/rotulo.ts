/**
 * Rótulo de produto — função ÚNICA (decisão do Hamilton, 22/10/2026): o produto é identificado pelo CÓDIGO, não pelo
 * nome (o nome se repete, ex.: "BOMBA D ÀGUA"). Formato `<CÓDIGO> · <NOME>` e, fora do contexto de uma única
 * indústria, ` · <INDÚSTRIA>` (o código também se repete entre indústrias). O código vem primeiro para sobreviver ao
 * truncamento do eixo. É só APRESENTAÇÃO: a chave de agrupamento continua (indústria, código).
 * A fonte em banco (`sql.ts`, `rotuloProdutoSql`) reproduz esta mesma regra — mexeu aqui, mexa lá.
 */
export const SEM_CODIGO = "(sem código)";
const SEP = " · ";

export function rotuloDeProduto(
  codigo: string | null | undefined,
  nome: string | null | undefined,
  industria: string | null | undefined,
  /** Há filtro de uma indústria só? Então a indústria já está no contexto e some do rótulo. */
  industriaUnica = false,
): string {
  const cod = (codigo ?? "").trim();
  const nom = (nome ?? "").trim();
  const ind = (industria ?? "").trim() || "—";
  const partes = [cod || SEM_CODIGO];
  // Nome vazio (ou igual ao código) vira o próprio código: não repete.
  if (nom && nom !== cod) partes.push(nom);
  if (!industriaUnica) partes.push(ind);
  return partes.join(SEP);
}

export interface RotuloDeProdutoPartes {
  codigo: string;
  /** Vazio quando o rótulo só tem o código. */
  nome: string;
  /** Vazio quando a indústria não está no rótulo (contexto de uma indústria só). */
  industria: string;
}

/**
 * Inverso de `rotuloDeProduto`, só para APRESENTAÇÃO (o dado continua trazendo o rótulo inteiro): `<código> · <nome> ·
 * <indústria>` vira três partes, para o código aparecer sempre inteiro e o nome encurtar. Com 3 ou mais pedaços, o
 * primeiro é o código, o último a indústria e o miolo o nome (que pode conter " · "). Com 2, o segundo é tratado como
 * nome: é ambíguo com "<código> · <indústria>" (produto sem nome), e nesse caso a indústria aparece no lugar do nome.
 */
export function separarRotuloProduto(rotulo: string): RotuloDeProdutoPartes {
  const partes = rotulo.split(SEP).map((p) => p.trim());
  if (partes.length >= 3)
    return {
      codigo: partes[0]!,
      nome: partes.slice(1, -1).join(SEP),
      industria: partes[partes.length - 1]!,
    };
  return { codigo: partes[0] ?? "", nome: partes[1] ?? "", industria: "" };
}

/** Largura do campo do código (em `ch` da fonte mono): a do maior código da lista, para o código nunca encurtar e as colunas alinharem. */
export const larguraDoCodigo = (rotulos: readonly string[]): string =>
  `${Math.max(4, ...rotulos.map((r) => separarRotuloProduto(r).codigo.length))}ch`;
