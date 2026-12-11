/**
 * «Últimos N meses» conta para trás a partir do último dia com venda, e a data sai do SERVIDOR.
 *
 * O modelo contava a partir de hoje: em 11/12, com vendas até 30/11, «últimos seis meses» virou julho a dezembro e
 * junho ficou de fora (tela de 11/12/2026). Pedido só de forma («agora em barras») herda o período da pergunta que
 * ele reordena.
 */
import { lerPedidoDeFormato } from "./pedidoDeFormato";

const POR_EXTENSO: Record<string, number> = {
  dois: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
};

export function lerUltimosMeses(pergunta: string): number | null {
  const t = pergunta.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const m = /\bultimos\s+(\d{1,2}|[a-z]+)\s+meses\b/.exec(t);
  if (!m) return null;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : POR_EXTENSO[m[1]];
  return n >= 2 && n <= 36 ? n : null;
}

/** O N que vale no turno: o da pergunta; sendo ela só de forma, o da pergunta anterior que não era. */
export function mesesDoTurno(
  mensagens: ReadonlyArray<{ role: string; content: unknown }>,
): number | null {
  for (let i = mensagens.length - 1; i >= 0; i--) {
    const m = mensagens[i];
    if (m.role !== "user" || typeof m.content !== "string") continue;
    const n = lerUltimosMeses(m.content);
    if (n) return n;
    const p = lerPedidoDeFormato(m.content);
    if (!p.forma && !p.ordem) return null; // pergunta nova, com outro período
  }
  return null;
}

/** Os N meses que terminam no mês de `dadosAte` (`YYYY-MM-DD`). */
export function periodoDosUltimosMeses(
  n: number,
  dadosAte: string,
): { de: string; ate: string } {
  const [ano, mes] = dadosAte.split("-").map(Number);
  const inicio = new Date(Date.UTC(ano, mes - n, 1));
  return { de: inicio.toISOString().slice(0, 10), ate: dadosAte };
}

export function avisoDePeriodo(n: number, dadosAte: string): string {
  const { de, ate } = periodoDosUltimosMeses(n, dadosAte);
  return `PERÍODO deste turno: «últimos ${n} meses» é data_inicio=${de} e data_fim=${ate} (a base tem vendas até ${ate}). Use exatamente estas datas nas ferramentas. Para ver ou comparar esses meses, use consultar_vendas_periodo com agrupar_por=mes, não a comparação entre anos.`;
}

/** «Compare os últimos N meses» é a série desses meses: a comparação entre anos só entra se a frase falar em ano. */
export const semComparacaoEntreAnos = <T extends { name: string }>(
  pergunta: string,
  tools: readonly T[],
): T[] =>
  lerUltimosMeses(pergunta) && !/\bano|20\d\d/i.test(pergunta)
    ? tools.filter((t) => t.name !== "comparar_anos")
    : [...tools];
