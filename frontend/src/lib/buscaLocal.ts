/**
 * BUSCA LOCAL DOS CADASTROS — o padrão único (Hamilton, 09/10/2026: "ao digitar o LW o sistema já deveria fazer o
 * filtro; no cadastro de indústrias também deve seguir o padrão").
 *
 *  · sem acento e sem caixa ("regioes" acha "Regiões");
 *  · o termo casa o COMEÇO de uma palavra ("mo" acha MOBENSANI; não acha AUTOMOTIVAS);
 *  · multi-termo, em qualquer ordem e em qualquer coluna ("lwm belo" acha "LWM BELO HORIZONTE");
 *  · quem digita só dígitos/pontuação de CNPJ ("02658", "02.658") acha o CNPJ mesmo mascarado.
 *
 * É filtro instantâneo, sem esperar rede: a lista que já está na tela encolhe a cada tecla.
 */

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** O termo tem que COMEÇAR uma palavra: "mo" acha MOBENSANI, mas não "COMPONENTES" nem "AUTOMOTIVAS". */
function comecaPalavra(texto: string, termo: string): boolean {
  let i = texto.indexOf(termo);
  while (i !== -1) {
    if (i === 0 || !/[a-z0-9]/.test(texto[i - 1])) return true;
    i = texto.indexOf(termo, i + 1);
  }
  return false;
}

const soDigitos = (s: string) => s.replace(/\D/g, "");

/** `true` quando TODOS os termos da busca aparecem em algum dos valores. Busca vazia casa tudo. */
export function casaBusca(
  busca: string,
  valores: ReadonlyArray<string | null | undefined>,
): boolean {
  const termos = semAcento(busca.trim()).split(/\s+/).filter(Boolean);
  if (!termos.length) return true;
  const textos = valores.map((v) => semAcento(String(v ?? "")));
  const palheiro = textos.join(" | ");
  const digitos = valores.map((v) => soDigitos(String(v ?? ""))).join(" | ");
  return termos.every((t) => {
    if (comecaPalavra(palheiro, t)) return true;
    const d = soDigitos(t);
    // só trata como número quando o termo é essencialmente numérico (não "r2d2")
    return d.length >= 2 && d.length === t.replace(/[.\-/\s]/g, "").length && digitos.includes(d);
  });
}
