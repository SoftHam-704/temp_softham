/** O selo de aplicação do cartão (`Cartao.aplicacao`) em texto — PURO. Só aparece com filtro ativo. */
import type { FiltroGlobal } from "../../filtros/tipos";
import type { AplicacaoDoCartao } from "../../rotinas/tipos";
import { contarAtivos } from "./useFiltroGlobal";

export const NOME_DO_CAMPO: Record<string, string> = {
  anos: "Anos",
  meses: "Meses",
  industria: "Indústria",
  cliente: "Cliente",
  vendedor: "Vendedor",
  uf: "UF",
  rede: "Rede",
  linha: "Linha",
};
const nome = (k: string) => NOME_DO_CAMPO[k] ?? k;
const ehPeriodo = (k: string) => k === "anos" || k === "meses";

export interface Selo {
  texto: string;
  dica: string;
}

export function seloDaAplicacao(a: AplicacaoDoCartao, f: FiltroGlobal): Selo | null {
  if (contarAtivos(f) === 0) return null;
  const comPeriodo = !!(f.anos?.length || f.meses?.length);
  const partes: string[] = [];
  if (comPeriodo) {
    if (a.periodo === "janela fixa")
      partes.push(`Não afetado pelo período${a.rotuloPeriodo ? `: ${a.rotuloPeriodo}` : ""}`);
    else if (a.periodo === "recorte") partes.push("Período: recorte");
    else partes.push("Período: não se aplica");
  }
  const dims = a.aplicados.filter((k) => !ehPeriodo(k)).map(nome);
  if (dims.length) partes.push(`Filtros: ${dims.join(", ")}`);
  const fora = a.ignorados.filter((x) => !ehPeriodo(x.filtro));
  if (fora.length) partes.push(`Não aplicados: ${fora.map((x) => nome(x.filtro)).join(", ")}`);
  if (!partes.length) return null;
  const dica = [
    a.rotuloPeriodo ? `Período do cartão: ${a.rotuloPeriodo}` : "",
    ...a.ignorados.map((x) => `${nome(x.filtro)}: ${x.motivo}`),
    ...(a.notas ?? []).map((x) => `${nome(x.filtro)}: ${x.nota}`),
  ]
    .filter(Boolean)
    .join("\n");
  return { texto: partes.join(" · "), dica: dica || partes.join(" · ") };
}
