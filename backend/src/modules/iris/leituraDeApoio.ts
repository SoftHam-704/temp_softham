/**
 * IRIS-LEITURA-001 — o texto ao lado dos cartões.
 *
 * Regra do servidor (não do prompt): quando o painel já mostra os números, a prosa não os repete; ela diz o que eles
 * QUEREM DIZER. Só entra quando a ferramenta de apoio está ligada, a guarda do texto está ativa, o turno tem `blocos_v1` e a
 * única ferramenta de dados é `panorama_vendas` ou `minhas_vendas` agrupado por mês.
 *
 * Aqui ficam só as DECISÕES PURAS: qual é a fonte do turno, se o texto do modelo repete cartão/é relatório e quais
 * frases o payload sustenta. A validação com `conferirTexto` fica em `guardaDoTexto.ts`, que já é o dono do conferidor.
 */
import { decimalBR } from "../../shared/formatoBR";
import {
  CANDIDATO,
  ESCALA,
  chave,
  dinheiroConfere,
  paraNumero,
  valorPorExtenso,
} from "./guardaDaSerie";
import {
  calculosDaSerieMensal,
  type CalculosDaSerie,
} from "./tools/_calculos-da-serie";
import {
  destaquesDaSerieMensal,
  MESES_DO_ANO,
  variacaoPct,
  type DestaquesDaSerie,
  type LeituraDaTendencia,
} from "./tools/_destaques-da-serie";

export interface ChamadaDaTool {
  nome: string;
  args?: unknown;
}

export type TipoDeApoio = "panorama" | "mes";

export interface FonteDeApoio {
  tipo: TipoDeApoio;
  dados: Record<string, unknown>;
}

export interface LeituraGerada {
  texto: string;
  /** Percentuais que o servidor calculou: entram no conferidor como derivados do payload. */
  derivados: number[];
}

/** As frases de tendência da régua D-50 (donas únicas: a leitura antiga e a leitura de apoio usam as mesmas). */
export const FRASES_DE_TENDENCIA: Record<LeituraDaTendencia, string> = {
  alta: "As vendas estão em alta nos últimos meses completos: três variações seguidas para cima.",
  queda:
    "As vendas estão em queda nos últimos meses completos: três variações seguidas para baixo.",
  estavel:
    "As vendas estão estáveis: os últimos meses completos ficaram próximos da média deles.",
  sem_direcao:
    "Os últimos meses completos não mostram uma direção clara (nem alta, nem queda, nem estabilidade).",
  sem_leitura: "",
};

const ehObjeto = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

const numero = (v: unknown): number | undefined => {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

const umaCasa = (v: number) => Math.round(v * 10) / 10;
const pctDe = (parte: number, total: number) =>
  total > 0 ? umaCasa((parte / total) * 100) : undefined;

/** `2026-11` → `Novembro`. Só o mês, sem ano: a frase fala do mês, não da janela. */
const nomeCurto = (rotulo: string): string => {
  const mes = Number(rotulo.slice(5, 7));
  const nome = MESES_DO_ANO[mes - 1] ?? "";
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};

/* ── R1.3: a única ferramenta de dados do turno ─────────────────────────── */

/**
 * Só vale com UMA chamada e UM resultado de sucesso no turno.Qualquer outra tool — inclusive uma que falhou —
 * desarma a troca: o texto pode estar falando dela, e a leitura de apoio não a conhece.
 */
export function fonteDeApoio(
  chamadas: readonly ChamadaDaTool[],
  resultados: readonly unknown[],
): FonteDeApoio | undefined {
  if (chamadas.length !== 1 || resultados.length !== 1) return undefined;
  const chamada = chamadas[0];
  const dados = resultados[0];
  if (!ehObjeto(dados)) return undefined;
  if (chamada.nome === "panorama_vendas") {
    if (!Array.isArray(dados.mes_a_mes) || numero(dados.total) === undefined)
      return undefined;
    return { tipo: "panorama", dados };
  }
  if (chamada.nome === "minhas_vendas") {
    if (!ehObjeto(chamada.args) || chamada.args.agrupar_por !== "mes")
      return undefined;
    if (
      dados.agrupado_por !== "mês" ||
      !Array.isArray(dados.grupos) ||
      !ehObjeto(dados.calculos)
    )
      return undefined;
    return { tipo: "mes", dados };
  }
  return undefined;
}

/* ── R1.4: o texto do modelo ────────────────────────────────────────────── */

interface Dinheiro {
  escrito: string;
  base: number;
  mult: number;
}

/** Os valores em reais que o texto cita — mesma leitura de `CANDIDATO` do conferidor. */
function dinheirosDe(texto: string): Dinheiro[] {
  const r: Dinheiro[] = [];
  for (const m of texto.matchAll(CANDIDATO)) {
    const g = m.groups as { moeda?: string; n: string; suf?: string };
    const suf = g.suf?.toLowerCase();
    if (g.moeda === "US$" || (suf && /^d[óo]lar/.test(suf))) continue;
    const base = /^\p{L}/u.test(g.n) ? valorPorExtenso(g.n) : paraNumero(g.n);
    if (!Number.isFinite(base)) continue;
    const escala = suf ? ESCALA.find(([re]) => re.test(suf)) : undefined;
    const moeda =
      g.moeda === "R$" || (suf && /^real|^reais/.test(suf)) || !!escala;
    if (!moeda) continue;
    r.push({ escrito: g.n, base, mult: escala ? escala[1] : 1 });
  }
  return r;
}

/** Inteiros soltos e contagens com separador de milhar (`400`, `1.204`, `38`). */
function contagensDe(texto: string): number[] {
  const r: number[] = [];
  for (const m of texto.matchAll(
    /(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d+)(?![\d,])/gu,
  )) {
    const bruto = m[1];
    const n = bruto.includes(".")
      ? Number(bruto.replace(/\./g, ""))
      : Number(bruto);
    if (Number.isFinite(n)) r.push(n);
  }
  return r;
}

function citaDinheiro(texto: string, alvo: number): boolean {
  const permitidos = new Set([chave(alvo)]);
  return dinheirosDe(texto).some((d) =>
    dinheiroConfere(permitidos, d.escrito, d.base, d.mult),
  );
}

function citaContagem(texto: string, alvo: number): boolean {
  return Number.isInteger(alvo) && contagensDe(texto).includes(alvo);
}

/** Os cartões que esta fonte desenha e cujos valores podem estar sendo repetidos. */
function cartoesDaFonte(fonte: FonteDeApoio): Array<{
  valor: number;
  tipo: "dinheiro" | "contagem";
}> {
  const d = fonte.dados;
  const cartoes: Array<{ valor: number; tipo: "dinheiro" | "contagem" }> = [];
  const add = (v: unknown, tipo: "dinheiro" | "contagem") => {
    const n = numero(v);
    if (n !== undefined && n > 0) cartoes.push({ valor: n, tipo });
  };
  if (fonte.tipo === "panorama") {
    add(d.total, "dinheiro");
    add(d.pedidos, "contagem");
    add(d.clientes, "contagem");
    add(d.ticket_medio, "dinheiro");
    add(d.total_dos_listados, "dinheiro");
  } else {
    const total = ehObjeto(d.total) ? d.total : {};
    add(total.valor, "dinheiro");
    add(total.pedidos, "contagem");
  }
  return cartoes;
}

/** Gatilho 1 de R1: dois ou mais valores de cartão citados no texto. */
export function repeteCartao(texto: string, fonte: FonteDeApoio): boolean {
  const citados = new Set<string>();
  for (const c of cartoesDaFonte(fonte)) {
    const bate =
      c.tipo === "dinheiro"
        ? citaDinheiro(texto, c.valor)
        : citaContagem(texto, c.valor);
    if (bate) citados.add(`${c.tipo}:${chave(c.valor)}`);
  }
  return citados.size >= 2;
}

/** Gatilho 2 de R1: três ou mais linhas «Rótulo: valor». */
export function ehRelatorio(texto: string): boolean {
  return (
    texto
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^(?:[-*•]\s*)?[^:\n]{1,80}:\s*\S/.test(l)).length >= 3
  );
}

export function deveTrocarPorApoio(
  texto: string,
  fonte: FonteDeApoio,
): boolean {
  return repeteCartao(texto, fonte) || ehRelatorio(texto);
}

/**
 * A troca só vale para PERGUNTA GERAL (panorama, resumo, mês a mês, «como foram as vendas»). Sem isto, «quantos pedidos
 * e clientes tive?» seria respondida com a concentração por indústria: a resposta certa cita os cartões. Lista fechada
 * de propósito — na dúvida, o texto do modelo fica.
 */
export function perguntaEhGeral(pergunta: string | undefined): boolean {
  const p = (pergunta ?? "").toLowerCase();
  if (!p) return false;
  if (
    /(?<!\p{L})(quant[oa]s?|qual|quais|quem|top|maior(?:es)?|menor(?:es)?|melhor(?:es)?|pior(?:es)?)(?!\p{L})/u.test(
      p,
    )
  )
    return false;
  return /panorama|vis[ãa]o geral|resumo|m[êe]s (?:a|por) m[êe]s|evolu[çc][ãa]o|como (?:foi|foram|est[áa]|est[ãa]o|vai|v[ãa]o|andam?)\b[^?]*vendas|como (?:foi|est[áa]) o ano/u.test(
    p,
  );
}

/* ── R2: as frases que o payload sustenta ───────────────────────────────── */

interface Grupo {
  rotulo: string;
  valor: number;
}

function gruposDaFonte(fonte: FonteDeApoio): Grupo[] {
  const d = fonte.dados;
  const brutos = fonte.tipo === "panorama" ? d.mes_a_mes : d.grupos;
  if (!Array.isArray(brutos)) return [];
  return brutos.flatMap((g): Grupo[] => {
    if (!ehObjeto(g)) return [];
    const rotulo =
      fonte.tipo === "panorama" ? String(g.mes ?? "") : String(g.rotulo ?? "");
    const valor = numero(g.valor);
    return rotulo && valor !== undefined ? [{ rotulo, valor }] : [];
  });
}

function totalDaFonte(fonte: FonteDeApoio): number | undefined {
  const d = fonte.dados;
  const bruto =
    fonte.tipo === "panorama"
      ? d.total
      : ehObjeto(d.total)
        ? d.total.valor
        : undefined;
  const n = numero(bruto);
  return n !== undefined && n > 0 ? n : undefined;
}

interface DestaquesCalculados {
  destaques: DestaquesDaSerie;
  calculos: CalculosDaSerie | undefined;
}

/**
 * Reusa as contas da ferramenta (`destaques` e `calculos`) quando elas vêm no payload. Se o chamador as omitiu, chama
 * as MESMAS funções do servidor — nunca uma segunda conta de mês completo.
 */
function contasDaFonte(
  fonte: FonteDeApoio,
  grupos: Grupo[],
  hoje: string,
): DestaquesCalculados | undefined {
  const d = fonte.dados;
  const periodo = ehObjeto(d.periodo) ? d.periodo : undefined;
  const de = typeof periodo?.de === "string" ? periodo.de : "";
  const ate = typeof periodo?.ate === "string" ? periodo.ate : "";
  if (!de || !ate) return undefined;
  const total = totalDaFonte(fonte) ?? 0;
  return {
    destaques: ehObjeto(d.destaques)
      ? (d.destaques as unknown as DestaquesDaSerie)
      : destaquesDaSerieMensal(grupos, { de, ate }, hoje),
    calculos: ehObjeto(d.calculos)
      ? (d.calculos as unknown as CalculosDaSerie)
      : calculosDaSerieMensal(grupos, total, { de, ate }, hoje),
  };
}

/** Frase 3 (panorama e mês a mês): o último mês fechado contra a média dos meses fechados. */
function fraseDaMedia(
  contas: DestaquesCalculados,
  derivados: number[],
): string | undefined {
  if (contas.destaques.meses_completos < 3) return undefined;
  const ultimo = contas.destaques.ultimo_mes_completo;
  const media = contas.calculos?.media_por_mes_completo_com_venda;
  if (!ultimo || media === undefined || !(media > 0)) return undefined;
  const dif = variacaoPct(media, ultimo.valor);
  if (dif === null) return undefined;
  const arred = umaCasa(dif);
  derivados.push(arred);
  return `${nomeCurto(ultimo.rotulo)} ficou ${decimalBR(Math.abs(arred))}% ${
    arred >= 0 ? "acima" : "abaixo"
  } da média dos meses fechados.`;
}

function frasesDoPanorama(
  fonte: FonteDeApoio,
  contas: DestaquesCalculados | undefined,
  derivados: number[],
): string[] {
  const d = fonte.dados;
  const total = totalDaFonte(fonte);
  const partes: string[] = [];
  const industrias = (Array.isArray(d.por_industria) ? d.por_industria : [])
    .flatMap((i): Array<{ nome: string; valor: number }> => {
      if (!ehObjeto(i)) return [];
      const nome = String(i.nome ?? "").trim();
      const valor = numero(i.valor);
      return nome && valor !== undefined && valor > 0 ? [{ nome, valor }] : [];
    })
    .sort((a, b) => b.valor - a.valor);

  if (total !== undefined && industrias.length >= 2) {
    const maior = pctDe(industrias[0].valor, total);
    if (maior !== undefined) {
      const somaTop2 =
        industrias.length >= 3
          ? pctDe(industrias[0].valor + industrias[1].valor, total)
          : undefined;
      if (somaTop2 !== undefined && somaTop2 >= 50) {
        derivados.push(somaTop2);
        partes.push(
          `${industrias[0].nome} e ${industrias[1].nome} respondem por ${decimalBR(
            somaTop2,
          )}% das vendas.`,
        );
      } else {
        derivados.push(maior);
        partes.push(
          `${industrias[0].nome} é a maior indústria, com ${decimalBR(maior)}% das vendas.`,
        );
      }
    }
  }

  /* O campo só existe fora do recorte de carteira; conferir os dois sinais não custa nada e fecha o caso. */
  const listados = numero(d.total_dos_listados);
  if (
    total !== undefined &&
    listados !== undefined &&
    listados > 0 &&
    d.recorte !== "carteira_propria"
  ) {
    const pct = pctDe(listados, total);
    if (pct !== undefined) {
      derivados.push(pct);
      partes.push(
        `Os 10 maiores clientes somam ${decimalBR(pct)}% das vendas.`,
      );
    }
  }

  if (contas) {
    const media = fraseDaMedia(contas, derivados);
    if (media) partes.push(media);
  }
  return partes.slice(0, 3);
}

function frasesDoMes(
  contas: DestaquesCalculados | undefined,
  derivados: number[],
): string[] {
  if (!contas) return [];
  const { destaques } = contas;
  const partes: string[] = [];
  if (
    destaques.meses_completos >= 2 &&
    destaques.melhor_mes &&
    destaques.pior_mes
  ) {
    partes.push(
      `${nomeCurto(destaques.melhor_mes.rotulo)} foi o melhor mês fechado e ${nomeCurto(
        destaques.pior_mes.rotulo,
      ).toLowerCase()}, o pior.`,
    );
  }
  const media = fraseDaMedia(contas, derivados);
  if (media) partes.push(media);
  const leitura = destaques.tendencia?.leitura;
  if (leitura === "alta" || leitura === "queda" || leitura === "estavel") {
    const frase = FRASES_DE_TENDENCIA[leitura];
    if (frase) partes.push(frase);
  }
  return partes.slice(0, 3);
}

/** A leitura de apoio, já limitada a três frases. Nenhuma delas fala em reais. */
export function gerarLeituraDeApoio(
  fonte: FonteDeApoio,
  hoje: string,
): LeituraGerada | undefined {
  const grupos = gruposDaFonte(fonte);
  const contas = contasDaFonte(fonte, grupos, hoje);
  const derivados: number[] = [];
  const partes =
    fonte.tipo === "panorama"
      ? frasesDoPanorama(fonte, contas, derivados)
      : frasesDoMes(contas, derivados);
  return partes.length > 0 ? { texto: partes.join(" "), derivados } : undefined;
}
