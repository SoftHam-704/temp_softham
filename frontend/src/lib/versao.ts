/**
 * VERSÃO DO APP — fonte única: o arquivo `VERSION` da raiz (semver), carimbado no build pelo deploy.sh.
 * O app embutido no navegador sabe a versão com que foi construído; o servidor publica `/version.json` com a versão
 * que está NO AR. Se forem diferentes, o REP ainda está com a aba velha aberta: avisamos, ele escolhe quando atualizar
 * (nunca recarregamos sozinhos — ele pode estar digitando um pedido).
 */
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

export const VERSAO_DO_APP: string =
  typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0-dev";
export const COMMIT_DO_APP: string = typeof __APP_COMMIT__ === "string" ? __APP_COMMIT__ : "local";

export interface VersaoPublicada {
  version: string;
  commit: string;
  builtAt?: string;
}

/** Lê o corpo de `/api/health`; qualquer coisa fora do formato = "não sei" (null), nunca um aviso falso. */
export function lerVersaoPublicada(corpo: unknown): VersaoPublicada | null {
  if (!corpo || typeof corpo !== "object") return null;
  const c = corpo as Record<string, unknown>;
  if (typeof c.version !== "string" || !c.version.trim()) return null;
  return {
    version: c.version.trim(),
    commit: typeof c.commit === "string" ? c.commit : "",
    builtAt: typeof c.builtAt === "string" ? c.builtAt : undefined,
  };
}

/**
 * Há versão nova no ar? Só quando a publicada é conhecida e DIFERENTE da embutida. Build local ("-dev"/"local")
 * nunca avisa: no laboratório não existe "versão no ar" para comparar.
 */
export function haVersaoNova(
  publicada: VersaoPublicada | null,
  embutida: { version: string; commit: string } = { version: VERSAO_DO_APP, commit: COMMIT_DO_APP },
): boolean {
  if (!publicada) return false;
  if (embutida.version.endsWith("-dev") || embutida.commit === "local") return false;
  return (
    publicada.version !== embutida.version ||
    (!!publicada.commit && publicada.commit !== embutida.commit)
  );
}

/** "0.9.0 · a1b2c3d" (ou só a versão, sem commit conhecido). */
export function rotuloDaVersao(v: string = VERSAO_DO_APP, c: string = COMMIT_DO_APP): string {
  return c && c !== "local" ? `${v} · ${c}` : v;
}
