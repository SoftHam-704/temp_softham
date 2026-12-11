/**
 * Formatação PURA da identidade do Fechamento (`.fech-raiz`): só APRESENTA o número que o servidor mandou.
 * Nada aqui soma, divide, compara ou arredonda por conta própria — quem arredonda para exibir é o `Intl` (pt-BR).
 * Teste: `fechFormato.test.ts`.
 */
import { maskPhoneBR } from "@/lib/br-format";
import { normalizarTelefone } from "@/components/mdi/bi/painel/rotinas/contato";
import type { ContatoRef, ValorFormatavel } from "@/lib/fechamentoDocumento";

const INTEIRO = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const MOEDA = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});
const MOEDA_CURTA = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumSignificantDigits: 3,
});
const VARIACAO = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 0,
  signDisplay: "exceptZero",
});

const VAZIO = "—";
/** O Intl separa "R$" do número com espaço inquebrável; a casa mostra espaço comum (cópia para o Excel limpa). */
const espaco = (t: string) => t.replace(/[\u00a0\u202f]/g, " ");

export const fmtInteiro = (n: number | null | undefined) =>
  n == null ? VAZIO : espaco(INTEIRO.format(n));
export const fmtMoeda = (n: number | null | undefined) =>
  n == null ? VAZIO : espaco(MOEDA.format(n));
export const fmtMoedaCurta = (n: number | null | undefined) =>
  n == null ? VAZIO : espaco(MOEDA_CURTA.format(n));
/** Variação em pontos percentuais já calculada pelo servidor: 16 → "+16%", -12 → "-12%". */
export const fmtVariacao = (n: number | null | undefined) =>
  n == null ? VAZIO : `${espaco(VARIACAO.format(n))}%`;
const VARIACAO_1 = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
/** Variação com uma casa, como o servidor escreve nas frases: 19,0 → "+19,0%", -84,3 → "−84,3%" (|v| < 0,05 → "0,0%"). */
export const fmtVariacaoDecimal = (n: number | null | undefined) => {
  if (n == null) return VAZIO;
  const zero = Math.abs(n) < 0.05;
  const sinal = zero ? "" : n > 0 ? "+" : "−";
  return `${sinal}${VARIACAO_1.format(zero ? 0 : Math.abs(n))}%`;
};
export const fmtPct = (n: number | null | undefined) =>
  n == null ? VAZIO : `${espaco(INTEIRO.format(n))}%`;

export function fmtValor(v: ValorFormatavel): string {
  switch (v.formato) {
    case "moeda":
      return fmtMoeda(v.n);
    case "moeda_curta":
      return fmtMoedaCurta(v.n);
    case "variacao":
      return fmtVariacao(v.n);
    case "pct":
      return fmtPct(v.n);
    default:
      return fmtInteiro(v.n);
  }
}

/** "2026-11-24" → "24/11/2026". Já em DD/MM/AAAA passa direto; vazio → "—". Só troca a ordem do texto. */
export function fmtData(iso: string | null | undefined): string {
  if (!iso) return VAZIO;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** "CELINHO" + 171 → "CELINHO (171)" — o código sempre junto (lei da casa: o código identifica). */
export const comCodigo = (nome: string, codigo: number | string) => `${nome} (${codigo})`;

/** Links do contato: o texto mascarado (br-format) e os hrefs só com dígitos; número inválido = só texto, sem link. */
export interface LinksDoContato {
  /** o que a célula mostra: o telefone mascarado, ou o texto cru quando não é um número válido */
  texto: string;
  /** `tel:+55…` (só dígitos) ou null */
  ligar: string | null;
  /** `https://wa.me/55…` (só dígitos) ou null — vem do campo de WhatsApp, sem fallback do telefone */
  whatsapp: string | null;
}

/** Máscara a partir do número normalizado (55 + DDD + número). */
const mascarar = (n: string) => maskPhoneBR(n.slice(2));

export function linksDoContato(c: ContatoRef | null | undefined): LinksDoContato | null {
  if (!c) return null;
  const fone = normalizarTelefone(c.telefone);
  const whats = normalizarTelefone(c.whatsapp);
  const cru = (c.telefone ?? "").trim();
  const texto = fone ? mascarar(fone) : whats ? mascarar(whats) : /\d/.test(cru) ? cru : "";
  if (!texto) return null;
  return {
    texto,
    ligar: fone ? `tel:+${fone}` : null,
    whatsapp: whats ? `https://wa.me/${whats}` : null,
  };
}
