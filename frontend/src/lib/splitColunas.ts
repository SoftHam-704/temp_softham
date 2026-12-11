/**
 * Divide o texto colado de UMA coluna da planilha em linhas, respeitando célula com
 * quebra de linha dentro de aspas (porte do `smartSplit` do V1, com o fix de 11/06/2026).
 *
 * O Excel, ao copiar uma célula que tem aspa E quebra de linha, a envolve em aspas e DOBRA as
 * aspas internas (`""`). Se a quebra for tratada como fim de linha, a coluna ganha linhas a
 * mais e desalinha das outras (no V1: lista de 3.382 itens caiu para 2.301 linhas de NOME,
 * desalinhada do CÓDIGO). A PARIDADE decide o fechamento: escapes `""` são pares, e a aspa de
 * FECHAMENTO é a que sobra ímpar no fim da linha.
 */

/** Aspas consecutivas no fim da string (após aparar espaços à direita). */
function aspasNoFim(s: string): number {
  const t = s.replace(/\s+$/, "");
  let q = 0;
  for (let i = t.length - 1; i >= 0 && t[i] === '"'; i--) q++;
  return q;
}

export function dividirColuna(text: string): { linhas: string[]; ajustadas: number } {
  if (!text) return { linhas: [], ajustadas: 0 };
  const brutas = text.split(/\r?\n/);
  const rows: string[] = [];
  let celula = "";
  let dentro = false;
  let ajustadas = 0;
  for (const linha of brutas) {
    if (!dentro) {
      const t = linha.trim();
      if (t.startsWith('"')) {
        // Fecha na MESMA linha se o resto (sem a aspa de abertura) terminar com nº ÍMPAR de
        // aspas; senão abre célula multi-linha.
        const resto = t.slice(1);
        if (resto.length > 0 && aspasNoFim(resto) % 2 === 1) rows.push(t);
        else {
          dentro = true;
          celula = linha;
        }
      } else rows.push(t);
    } else {
      ajustadas++;
      celula += "\n" + linha;
      if (aspasNoFim(linha) % 2 === 1) {
        dentro = false;
        rows.push(celula.trim());
        celula = "";
      }
    }
  }
  if (dentro) rows.push(celula.trim());
  const linhas = rows.map((r) => {
    let v = r;
    if (v.length > 1 && v.startsWith('"') && v.endsWith('"')) v = v.substring(1, v.length - 1);
    return v.replace(/""/g, '"').replace(/\n/g, " ").trim();
  });
  while (linhas.length > 0 && linhas[linhas.length - 1] === "") linhas.pop();
  return { linhas, ajustadas };
}
