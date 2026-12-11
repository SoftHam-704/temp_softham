/**
 * ASCENSÃO × DECLÍNIO e VARIAÇÃO DE MIX por indústria (F8a) — PURO e SEM consulta nova: deriva da tabela de indústrias que a
 * aba já monta (realizado atual × os mesmos dias da base). Regras:
 *  - variação % = atual sobre a base; só existe quando a indústria tem BASE: vendeu na base e a base pesa pelo menos
 *    `CONTRIBUINTE_MINIMO` (1%) do faturamento da base (`pisos.ts`). Sem base = "sem base de comparação", nunca um
 *    percentual inventado (nem +∞ para quem não vendia);
 *  - mix = participação atual − participação na base, em PONTOS PERCENTUAIS (soma zero entre as indústrias: não é "bom" nem
 *    "ruim", por isso não ganha cor); só para quem tem base;
 *  - tom da variação: alta = ok, queda ≥ `LIMIAR_DE_TOM` (10%) = danger, |v| < 0,05 ponto = neutro; queda menor que 10% fica
 *    neutra (âmbar é só aviso, e o sinal negativo já está no número). Terracota nunca é "ruim".
 */
import { CONTRIBUINTE_MINIMO, LIMIAR_DE_TOM } from "../descobertas/pisos";
import type { Tone } from "../engine/types";
import { DO_DA_METRICA } from "./metrica";
import type { Metrica, TabelaComVariacao } from "./tipos";

export interface LinhaDoMovimento {
  nome: string;
  ativa: boolean;
  atual: number;
  anterior: number;
  /** Participação atual e na base (% do total de cada lado); a da base é null sem total na base. */
  partAtual: number;
  partBase: number | null;
  /** A indústria tem base de comparação (vendeu na base e a base passa do piso). */
  comBase: boolean;
  /** Variação % sobre a base; null sem base. */
  variacao: number | null;
  /** Diferença de participação em p.p.; null sem base. */
  mix: number | null;
  tom: Tone;
}

export interface Movimento {
  /** Primeiro quem tem base (maior variação primeiro), depois quem não tem (maior venda primeiro). */
  linhas: LinhaDoMovimento[];
  totalAtual: number;
  totalAnterior: number;
  /** A tabela de origem devolveu só as maiores (há mais indústrias do que linhas). */
  cortada: boolean;
  /** Base mínima, na unidade da tabela (R$, peças ou pedidos): `CONTRIBUINTE_MINIMO` da base. */
  pisoDaBase: number;
}

/** Variação (em %) que arredonda a 0,0 é neutra. */
export const LIMITE_DO_NEUTRO = 0.05;

export function tomDaVariacao(v: number | null): Tone {
  if (v == null || Math.abs(v) < LIMITE_DO_NEUTRO) return "muted";
  if (v > 0) return "ok";
  return v <= -LIMIAR_DE_TOM * 100 ? "danger" : "muted";
}

const porNome = (a: string, b: string) => a.localeCompare(b, "pt-BR");

export function calcularMovimento(t: TabelaComVariacao): Movimento {
  const pisoDaBase = CONTRIBUINTE_MINIMO * t.totalAnterior;
  const linhas = t.linhas.map((x): LinhaDoMovimento => {
    const comBase = t.totalAnterior > 0 && x.anterior > 0 && x.anterior >= pisoDaBase;
    const partAtual = t.totalAtual > 0 ? (x.atual / t.totalAtual) * 100 : 0;
    const partBase = t.totalAnterior > 0 ? (x.anterior / t.totalAnterior) * 100 : null;
    const variacao = comBase ? ((x.atual - x.anterior) / x.anterior) * 100 : null;
    return {
      nome: x.l,
      ativa: x.ativa,
      atual: x.atual,
      anterior: x.anterior,
      partAtual,
      partBase,
      comBase,
      variacao,
      mix: comBase && partBase != null ? partAtual - partBase : null,
      tom: tomDaVariacao(variacao),
    };
  });
  const com = linhas
    .filter((x) => x.comBase)
    .sort((a, b) => b.variacao! - a.variacao! || b.atual - a.atual || porNome(a.nome, b.nome));
  // Quem não vendeu agora e não tem base não tem o que mostrar; quem vende agora sem base entra como "sem base".
  const sem = linhas
    .filter((x) => !x.comBase && x.atual > 0)
    .sort((a, b) => b.atual - a.atual || porNome(a.nome, b.nome));
  return {
    linhas: [...com, ...sem],
    totalAtual: t.totalAtual,
    totalAnterior: t.totalAnterior,
    cortada: t.linhas.length < t.n,
    pisoDaBase,
  };
}

/** "+4,1 p.p." / "−0,3 p.p." / "0,0 p.p."; menos U+2212 como no resto do BI. */
const pF = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export function pontos(v: number, comSinal = true): string {
  const zero = Math.abs(v) < LIMITE_DO_NEUTRO;
  const sinal = zero ? "" : v > 0 ? (comSinal ? "+" : "") : "−";
  return `${sinal}${pF.format(zero ? 0 : Math.abs(v))} p.p.`;
}

/** Quantas linhas por lado quando há mais indústrias com base do que cabem: as maiores altas e as maiores quedas. */
export const LADO_DO_RANKING = 5;
/** Indústrias sem base que o cartão lista (as de maior venda); as outras são contadas na legenda. */
export const SEM_BASE_LISTADAS = 3;

export interface Recorte {
  visiveis: LinhaDoMovimento[];
  /** Com base mas fora do cartão (o meio do ranking) e sem base não listadas. */
  omitidasComBase: number;
  omitidasSemBase: number;
  totalComBase: number;
  totalSemBase: number;
}

export function recortarMovimento(m: Movimento): Recorte {
  const com = m.linhas.filter((x) => x.comBase);
  const sem = m.linhas.filter((x) => !x.comBase);
  const corta = com.length > 2 * LADO_DO_RANKING;
  const mostradasCom = corta
    ? [...com.slice(0, LADO_DO_RANKING), ...com.slice(com.length - LADO_DO_RANKING)]
    : com;
  const mostradasSem = sem.slice(0, SEM_BASE_LISTADAS);
  return {
    visiveis: [...mostradasCom, ...mostradasSem],
    omitidasComBase: com.length - mostradasCom.length,
    omitidasSemBase: sem.length - mostradasSem.length,
    totalComBase: com.length,
    totalSemBase: sem.length,
  };
}

/** A legenda do cartão: o que a barra e a coluna de participação significam, o corte e quem ficou sem base. */
export function legendaDoMovimento(
  r: Recorte,
  rotuloBase: string,
  metrica: Metrica = "valores",
): string {
  const partes = [
    `Barra: variação sobre os ${rotuloBase}.`,
    "Participação: atual × base, e a diferença em p.p. (pontos percentuais).",
  ];
  if (r.omitidasComBase > 0)
    partes.push(
      `Mostra as ${LADO_DO_RANKING} maiores altas e as ${LADO_DO_RANKING} maiores quedas de ${r.totalComBase} indústrias com base.`,
    );
  if (r.totalSemBase > 0)
    partes.push(
      `${r.totalSemBase} ${r.totalSemBase === 1 ? "indústria sem base de comparação" : "indústrias sem base de comparação"} (base zero ou abaixo de ${(CONTRIBUINTE_MINIMO * 100).toFixed(0)}% ${DO_DA_METRICA[metrica]} da base)${r.omitidasSemBase > 0 ? `; listadas as ${SEM_BASE_LISTADAS} maiores` : ""}.`,
    );
  return partes.join(" ");
}

/** A leitura dos números: só contagem e a diferença de participação. */
export function leituraDoMovimento(m: Movimento): string[] {
  const com = m.linhas.filter((x) => x.comBase);
  if (!com.length) return ["Nenhuma indústria tem base de comparação neste recorte."];
  const cresce = com.filter((x) => x.variacao! >= LIMITE_DO_NEUTRO).length;
  const cai = com.filter((x) => x.variacao! <= -LIMITE_DO_NEUTRO).length;
  const estaveis = com.length - cresce - cai;
  const ind = (n: number) => (n === 1 ? "indústria" : "indústrias");
  const linhas = [
    `Entre ${com.length} ${ind(com.length)} com base: ${cresce} ${cresce === 1 ? "cresce" : "crescem"}, ${cai} ${cai === 1 ? "cai" : "caem"}${
      estaveis > 0 ? ` e ${estaveis} ${estaveis === 1 ? "fica estável" : "ficam estáveis"}` : ""
    } sobre a base.`,
  ];
  const ordem = com.filter((x) => x.mix != null).sort((a, b) => b.mix! - a.mix!);
  const ganha = ordem[0];
  const perde = ordem[ordem.length - 1];
  if (ganha && ganha.mix! >= LIMITE_DO_NEUTRO)
    linhas.push(`Maior ganho de participação: ${ganha.nome} (${pontos(ganha.mix!)}).`);
  if (perde && perde !== ganha && perde.mix! <= -LIMITE_DO_NEUTRO)
    linhas.push(`Maior perda de participação: ${perde.nome} (${pontos(perde.mix!)}).`);
  return linhas;
}
