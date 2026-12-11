/**
 * GUARDA DOS SCRIPTS E DOS AUXILIARES DE TESTE/LIMPEZA DO PEDIDO (VR-4, R-VR-13): nenhum deles escreve em schema que não
 * termine em `_ensaio`. Depois da virada, `PEDIDO_TENANTS_ESCRITA` pode listar a R.O; estes scripts apagam e criam pedido
 * de teste — apontados para um tenant real, destruiriam dado do cliente. Por isso a regra deles NÃO é a lista: é o sufixo.
 */
export const SO_ENSAIO = /^[a-z0-9_]+_ensaio$/;

export const ehSchemaDeEnsaio = (schema: string | undefined | null): boolean =>
  typeof schema === "string" && SO_ENSAIO.test(schema);

/** Lança se o schema alvo não for de ensaio (uso em auxiliares de teste). */
export function exigirSchemaDeEnsaioOuLancar(
  schema: string | undefined | null,
  quem: string,
): void {
  if (!ehSchemaDeEnsaio(schema)) {
    throw new Error(
      `RECUSADO (${quem}): o schema alvo «${String(schema)}» não termina em _ensaio; nada foi escrito.`,
    );
  }
}

/** Recusa e encerra o processo (código 2) se o schema alvo não for de ensaio (uso no topo de scripts). */
export function exigirSchemaDeEnsaio(
  schema: string | undefined | null,
  quem: string,
): void {
  try {
    exigirSchemaDeEnsaioOuLancar(schema, quem);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(2);
  }
}
