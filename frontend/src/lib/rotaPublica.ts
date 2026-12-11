/** Rotas PÚBLICAS do app (sem login do REP). Hoje só o portal do lojista; a raiz não monta a casca da IRIS nelas. */
export function rotaPublicaDoPortal(caminho: string): boolean {
  return caminho === "/portal" || caminho.startsWith("/portal/");
}
