/**
 * Leitura do carimbo "atualizado em" no banco. SÓ no servidor. Passa pelo mesmo `consultar` de tudo (READ ONLY, timeout,
 * papel do tenant, erro genérico). O carimbo é um enfeite de confiança: QUALQUER falha vira "sem carimbo" e um aviso no
 * log, nunca derruba o contexto do dado nem a casca.
 */
import { consultar } from "../../painel/acesso";
import { carimboDoTenant, consultaCarimbo, RESUMOS_CARIMBADOS, type Carimbo } from "./carimbo";

type Consultar = typeof consultar;

export async function lerCarimboDoSchema(
  schema: string,
  rodar: Consultar = consultar,
): Promise<Carimbo | null> {
  try {
    const comentarios = await Promise.all(
      RESUMOS_CARIMBADOS.map(async (resumo) => {
        const linhas = await rodar(schema, consultaCarimbo(schema, resumo).sql, []);
        return linhas[0]?.["c"] ?? null;
      }),
    );
    return carimboDoTenant(comentarios);
  } catch (e) {
    console.warn(
      `[dados] não consegui ler o carimbo dos resumos do schema ${schema}: ${e instanceof Error ? e.message : "erro"}`,
    );
    return null;
  }
}
