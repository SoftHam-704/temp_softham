/**
 * "Meus gráficos" no navegador (D-07): a parte PURA do armazenamento, separada do hook para ser testada sem tela.
 *
 * - A chave é POR EMPRESA E USUÁRIO: `bi:meus-graficos:<empresa>:<usuário>`. Sem um dos dois (login incompleto), nada é
 *   lido nem gravado: a lista vale só enquanto a janela está aberta (melhor perder um favorito do que mostrar o de outra
 *   pessoa).
 * - O armazenamento do navegador pode nem existir (janela anônima, bloqueado, cheio): NUNCA deixa a tela quebrar. Quem
 *   chama recebe `null` (ou `false` ao gravar) e avisa o usuário de que o gráfico vale só até fechar a página.
 */
import { CHAVE_SALVOS } from "./salvos";

export const chaveDosMeusGraficos = (schema: string | undefined, usuarioId: number | undefined) =>
  `bi:meus-graficos:${schema ?? "sem-empresa"}:${usuarioId ?? "sem-usuario"}`;

/** Quem é o dono da lista: só vale com empresa E usuário conhecidos. */
export const donoConhecido = (schema: string | undefined, usuarioId: number | undefined) =>
  !!schema && usuarioId != null;

type ArmazemBruto = Pick<Storage, "getItem" | "setItem">;

/**
 * O armazém que `salvos.ts` (espelho do motor, fala sempre com a chave dele) enxerga: a chave do motor vira a do usuário.
 * `obter` devolve o `Storage` do navegador (pode lançar ou devolver `null`).
 */
export function armazemDoUsuario(
  chave: string,
  obter: () => ArmazemBruto | null | undefined,
): ArmazemBruto | null {
  try {
    const ls = obter();
    if (!ls) return null;
    return {
      getItem: (k: string) => ls.getItem(k === CHAVE_SALVOS ? chave : k),
      setItem: (k: string, v: string) => ls.setItem(k === CHAVE_SALVOS ? chave : k, v),
    };
  } catch {
    return null;
  }
}

/** O `localStorage` real, sem nunca lançar (acessar a propriedade já pode lançar quando o navegador o bloqueia). */
export const localStorageSeguro = (): ArmazemBruto | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};
