/**
 * TESTE DE DERIVABILIDADE compartilhado: todo número que aparece num texto gerado tem de SAIR do dado de onde o texto nasceu
 * (soma, razão ou contagem do mesmo conjunto). Usado por `descobertas/textos.test.ts` e `rotinas/titulos.test.ts`.
 */
import { brl, brlShort, int, pct } from "../engine/format";

/** Todo número que PODE aparecer no texto: os do resultado, em cada formato, e os dígitos das etiquetas (datas, meses). */
export function permitidos(dados: unknown, extras: number[] = []): Set<string> {
  const ok = new Set<string>(["1"]);
  const soDigitos = (s: string) => s.replace(/^[^\d]*/, "").replace(/[^\d]*$/, "");
  const visitar = (v: unknown) => {
    if (typeof v === "number") {
      const a = Math.abs(v);
      ok.add(String(a));
      ok.add(soDigitos(int(a)));
      ok.add(soDigitos(brl(a)));
      ok.add(soDigitos(pct(a * 100, false))); // fração → %
      ok.add(soDigitos(pct(a, false))); // já em %
      ok.add(soDigitos(brlShort(a)));
      ok.add(Number.isInteger(a) ? int(a) : a.toFixed(1).replace(".", ","));
      ok.add(String(Math.round(a * 100)));
    } else if (typeof v === "string") {
      for (const t of v.match(/\d[\d.,]*/g) ?? []) ok.add(t.replace(/[.,]$/, ""));
    } else if (Array.isArray(v)) {
      ok.add(String(v.length));
      ok.add(String(v.length - 1));
      v.forEach(visitar);
    } else if (v && typeof v === "object") Object.values(v).forEach(visitar);
  };
  visitar(dados);
  visitar(extras);
  return ok;
}
export const numerosDe = (t: string) =>
  (t.match(/\d[\d.,]*/g) ?? []).map((x) => x.replace(/[.,]$/, ""));
