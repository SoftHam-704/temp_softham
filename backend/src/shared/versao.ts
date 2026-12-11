/**
 * Versão do backend no ar. O deploy.sh grava `dist/version.json` (mesma fonte do frontend: arquivo `VERSION` da raiz
 * + commit). Em desenvolvimento esse arquivo não existe e a resposta diz "dev" — nunca inventa um número.
 */
import fs from "fs";
import path from "path";

export interface VersaoDoBackend {
  version: string;
  commit: string;
  builtAt: string | null;
}

export function lerVersao(
  arquivo = path.resolve(__dirname, "../version.json"),
): VersaoDoBackend {
  try {
    const j = JSON.parse(fs.readFileSync(arquivo, "utf8")) as Record<
      string,
      unknown
    >;
    if (typeof j.version === "string" && j.version.trim()) {
      return {
        version: j.version.trim(),
        commit: typeof j.commit === "string" ? j.commit : "",
        builtAt: typeof j.builtAt === "string" ? j.builtAt : null,
      };
    }
  } catch {
    /* sem arquivo: ambiente de desenvolvimento */
  }
  return { version: "dev", commit: "local", builtAt: null };
}

export const VERSAO = lerVersao();
