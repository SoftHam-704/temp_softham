/**
 * CONFERÊNCIA AUTOMÁTICA do cartão — PURA (zero consulta). Roda sobre o cartão já montado e confere, só com o que ele
 * mesmo mostra: (1) as partes somam o total; (2) os percentuais fecham 100%; (3) o período do título é o dos dados;
 * (4) cada campo do filtro global foi declarado (aplicado ou ignorado); (5) cada coluna fala uma unidade só.
 * Falha vira aviso escrito no cartão: nunca silêncio, nunca esconde o cartão.
 */
import { brl, int } from "../engine/format";
import type { Widget } from "../engine/types";
import type { FiltroGlobal } from "../filtros/tipos";
import { CHAVES_DO_FILTRO } from "../filtros/tipos";
import { PALAVRAS_PROIBIDAS } from "../descobertas/textos";
import { numerosNaoDerivados } from "./narrativas";
import { classificarSkus, MEDIDAS_DA_CURVA, ROTULO_DA_MEDIDA, type SkuBruto } from "./curva-sku";
import type { Cartao, ConferenciaDoCartao, Narrativa } from "./tipos";

const OUTROS = "Outros";
/** Colunas em R$ que NÃO somam (razão, saldo por linha): fora da checagem 1. */
const NAO_SOMA = /ticket|médio|medio|falta|saldo/i;
/** Lista PARCIAL por desenho (só traz quem passa de um corte): a coluna % dela não é partição e não fecha 100%. */
const COLUNA_PARCIAL = /varia[çc][ãa]o/i;
const DECLARA_CORTE = /só entra|so entra|pelo menos|\btop\b|limite|limiar/i;

type Unidade = "R$" | "%" | "num";
type Tabela = Extract<Widget, { kind: "table" }>;

const textoDe = (c: unknown): string =>
  typeof c === "object" && c != null && "v" in c
    ? String((c as { v: unknown }).v)
    : String(c ?? "");

/** Texto formatado pt-BR ("R$ 1.234,56", "−12,0%", "1.234") → unidade e valor; texto livre/"—" → null. */
function lerCelula(c: unknown): { u: Unidade; v: number } | null {
  const s = textoDe(c).replace(/\s+/g, " ").trim();
  if (!s || s === "—") return null;
  const u: Unidade | null = s.includes("R$")
    ? "R$"
    : s.endsWith("%")
      ? "%"
      : /^[+−-]?[\d.]+(,\d+)?$/.test(s)
        ? "num"
        : null;
  if (!u) return null;
  const n = Number(
    s
      .replace(/R\$|%|\s|\+/g, "")
      .replace(/−/g, "-")
      .replace(/\./g, "")
      .replace(",", "."),
  );
  return Number.isFinite(n) ? { u, v: n } : null;
}

const soma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const valor = (fmt: string | undefined, v: number) => (fmt === "int" ? int(v) : brl(v));

function conferirTabela(w: Tabela, contexto = ""): string[] {
  const f: string[] = [];
  const linhas = w.rows;
  if (!linhas.length) return f;
  const tol = 0.01 * linhas.length;
  // Cobertura completa: há "Outros" ou um "% …" com TOTAL 100% que fecha (a tabela não é um corte).
  let completa = linhas.some((r) => textoDe(r[0]) === OUTROS);
  const cortada = DECLARA_CORTE.test(`${w.title} ${w.footnote ?? ""} ${contexto}`);
  w.cols.forEach((col, i) => {
    const cels = linhas.map((r) => lerCelula(r[i])).filter((x) => x != null);
    const tot = w.total ? lerCelula(w.total[i]) : null;
    const us = new Set<Unidade>(cels.map((x) => x.u));
    if (tot) us.add(tot.u);
    // (5) uma coluna fala uma unidade só.
    if (us.size > 1)
      f.push(`Conferência: a coluna "${col.label}" mistura unidades (${[...us].join(" e ")})`);
    // (2) participação com TOTAL 100% fecha 100% (arredondamento de 1 casa por linha).
    if (
      tot &&
      cels.length &&
      col.label.startsWith("%") &&
      !COLUNA_PARCIAL.test(col.label) &&
      !cortada &&
      tot.u === "%" &&
      Math.abs(tot.v - 100) <= 0.01
    ) {
      const s = soma(cels.map((x) => x.v));
      if (Math.abs(s - 100) > Math.max(0.1, 0.05 * cels.length))
        f.push(
          `Conferência: a coluna "${col.label}" soma ${s.toFixed(1).replace(".", ",")}% e deveria fechar em 100%`,
        );
      else completa = true;
    }
  });
  f.push(...conferirAtivosInativos(w));
  // (1) colunas em R$ (ou em peças/pedidos, inteiros) somam o TOTAL (tabela cortada: Σ ≤ total). A tabela que declara que o
  // total "não é a soma das linhas" (pedidos por produto ou grupo: um pedido tem vários) é exceção declarada, não esquecimento.
  const declaraNaoSomar = /n[ãa]o (somam|é a soma)/i.test(w.footnote ?? "");
  w.cols.forEach((col, i) => {
    if (!w.total || NAO_SOMA.test(col.label)) return;
    const tot = lerCelula(w.total[i]);
    const cels = linhas.map((r) => lerCelula(r[i])).filter((x) => x != null);
    if (!tot || !cels.length || cels.some((x) => x.u !== tot.u)) return;
    // Em inteiros só as colunas da métrica (Peças e Pedidos) somam: "Clientes" e "SKUs" são contagens distintas.
    if (tot.u === "num" ? declaraNaoSomar || !/^(Peças|Pedidos)$/.test(col.label) : tot.u !== "R$")
      return;
    const dizer = (v: number) => (tot.u === "R$" ? brl(v) : int(v));
    const s = soma(cels.map((x) => x.v));
    if (completa ? Math.abs(s - tot.v) > tol : s > tot.v + tol)
      f.push(
        `Conferência: as partes somam ${dizer(s)}; o total diz ${dizer(tot.v)} (coluna "${col.label}")`,
      );
  });
  return f;
}

/** Tabela da carteira (colunas Ativos, Inativos e Base): ativos + inativos = base em cada linha e no TOTAL. */
function conferirAtivosInativos(w: Tabela): string[] {
  const i = (nome: string) => w.cols.findIndex((c) => c.label === nome);
  const [a, b, t] = [i("Ativos"), i("Inativos"), i("Base")];
  if (a < 0 || b < 0 || t < 0) return [];
  const f: string[] = [];
  const confere = (r: Array<unknown>, nome: string) => {
    const x = lerCelula(r[a]);
    const y = lerCelula(r[b]);
    const z = lerCelula(r[t]);
    if (x && y && z && x.v + y.v !== z.v)
      f.push(
        `Conferência: em "${nome}", ativos (${int(x.v)}) + inativos (${int(y.v)}) não dá a base (${int(z.v)})`,
      );
  };
  for (const r of w.rows) confere(r, textoDe(r[0]));
  if (w.total) confere(w.total, "TOTAL");
  // O TOTAL é a soma das linhas (a tabela da carteira lista todas as carteiras que as barras mostram).
  for (const [col, nome] of [
    [a, "ativos"],
    [b, "inativos"],
    [t, "base"],
  ] as const) {
    const tot = w.total ? lerCelula(w.total[col]) : null;
    const cels = w.rows.map((r) => lerCelula(r[col]));
    if (tot && cels.every((x) => x != null) && soma(cels.map((x) => x!.v)) !== tot.v)
      f.push(
        `Conferência: os ${nome} das carteiras somam ${int(soma(cels.map((x) => x!.v)))}; o total diz ${int(tot.v)}`,
      );
  }
  return f;
}

/** (1), (2) e (5) de um widget: as falhas, já escritas. */
function conferirWidget(w: Widget, contexto = ""): string[] {
  const f: string[] = [];
  if (w.kind === "bar" && w.total != null && !w.stacked && w.series.length === 1) {
    const k = w.series[0]!.key;
    const s = soma(w.data.map((d) => num(d[k]) ?? 0));
    const tol = 0.01 * Math.max(1, w.data.length);
    const temOutros = w.data.some((d) => d["label"] === OUTROS);
    if (temOutros ? Math.abs(s - w.total) > tol : s > w.total + tol)
      f.push(
        `Conferência: as partes somam ${valor(w.fmt, s)}; o total diz ${valor(w.fmt, w.total)}`,
      );
  }
  // Barras empilhadas: as camadas de todas as barras somam o total declarado (ativos + inativos = base).
  if (w.kind === "bar" && w.stacked && w.total != null) {
    const s = soma(w.series.flatMap((se) => w.data.map((d) => num(d[se.key]) ?? 0)));
    if (Math.abs(s - w.total) > 0.01 * Math.max(1, w.data.length))
      f.push(`Conferência: as camadas somam ${int(s)}; o total diz ${int(w.total)}`);
  }
  if (w.kind === "pareto" && w.total != null && w.data.length) {
    const s = soma(w.data.map((d) => d.value));
    const tol = 0.01 * w.data.length;
    const temOutros = w.data.some((d) => d.name === OUTROS);
    const fecha = Math.abs(s - w.total) <= tol;
    if (temOutros ? !fecha : s > w.total + tol)
      f.push(
        `Conferência: as partes somam ${valor(w.fmt, s)}; o total diz ${valor(w.fmt, w.total)}`,
      );
    const ult = w.data[w.data.length - 1]!.cum;
    if (w.total > 0 && (temOutros || fecha) && Math.abs(ult - 100) > 0.1)
      f.push(`Conferência: a curva acumulada termina em ${ult}% e deveria fechar em 100%`);
  }
  if (w.kind === "line" && w.aditiva && w.totalRecorte != null && w.series.length) {
    const k = w.series[0]!.key;
    const vs = w.data.map((d) => num(d[k])).filter((x) => x != null);
    const s = soma(vs);
    if (vs.length && Math.abs(s - w.totalRecorte) > 0.01 * vs.length)
      f.push(
        `Conferência: os pontos da série somam ${valor(w.fmt, s)}; o total diz ${valor(w.fmt, w.totalRecorte)}`,
      );
  }
  // A ponte fecha: base + Σ deltas = atual, em centavos exatos (falha vira aviso visível, nunca silêncio).
  if (w.kind === "waterfall") {
    const c = (v: number) => Math.round(v * 100);
    const base = w.passos.find((x) => x.tipo === "base");
    const atual = w.passos.find((x) => x.tipo === "atual");
    if (base && atual) {
      const passosDelta = w.passos.filter((x) => x.tipo === "delta");
      const deltas = passosDelta.reduce((s, x) => s + c(x.valor), 0);
      // Cada indústria chega arredondada ao centavo e os totais vêm de outra soma: a diferença aceitável é de
      // 1 centavo por barra (medido em dado real: 2 centavos com 9 barras). Acima disso a ponte está errada.
      if (Math.abs(c(base.valor) + deltas - c(atual.valor)) > passosDelta.length + 1)
        f.push(
          `Conferência: a ponte não fecha: a base ${brl(base.valor)} mais os deltas (${brl(deltas / 100)}) dá ${brl((c(base.valor) + deltas) / 100)}, mas o atual é ${brl(atual.valor)}`,
        );
    }
  }
  if (w.kind === "table") f.push(...conferirTabela(w, contexto));
  return f;
}

/** "Nov/2025 a Out/2026; o ano-base…" → só o recorte, que é o que a fonte repete. */
const recorteDe = (t: string) => t.split(/;| \(/)[0]!.trim();

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Meses ("2025-11") citados no texto, em "Mmm/AAAA" ou "dd/mm/aaaa" — separadores e caixa não importam. */
function mesesCitados(texto: string): Set<string> {
  const t = semAcento(texto);
  const r = new Set<string>();
  for (const m of t.matchAll(/\b([a-z]{3})\/(20\d\d)\b/g)) {
    const i = MESES.indexOf(m[1]!);
    if (i >= 0) r.add(`${m[2]}-${String(i + 1).padStart(2, "0")}`);
  }
  for (const m of t.matchAll(/\b\d{1,2}\/(\d{1,2})\/(20\d\d)\b/g))
    r.add(`${m[2]}-${m[1]!.padStart(2, "0")}`);
  return r;
}
const anosCitados = (texto: string) => new Set(texto.match(/\b20\d\d\b/g) ?? []);

/**
 * Conflito EXPLÍCITO de período: o cartão cita meses (ou, sem meses no rótulo, anos) e algum do rótulo não consta em
 * nenhum texto dele. Cartão que não cita período nenhum não é acusado.
 */
function periodoEmConflito(rotulo: string, c: Cartao): boolean {
  const textos = [
    c.evidencia,
    c.titulo,
    ...(c.leitura ?? []),
    ...c.widgets.map((w) => w.title),
  ].join(" | ");
  const pedidos = mesesCitados(recorteDe(rotulo));
  if (pedidos.size) {
    const citados = mesesCitados(textos);
    return citados.size > 0 && [...pedidos].some((m) => !citados.has(m));
  }
  const anos = anosCitados(recorteDe(rotulo));
  const citados = anosCitados(textos);
  return anos.size > 0 && citados.size > 0 && [...anos].some((a) => !citados.has(a));
}

/** Confere um cartão montado. `filtro` é o filtro global com que ele foi montado. */
export function conferirCartao(c: Cartao, filtro: FiltroGlobal = {}): ConferenciaDoCartao {
  const falhas: string[] = [];
  const contexto = [...(c.leitura ?? []), ...c.avisos].join(" ");
  for (const w of c.widgets) falhas.push(...conferirWidget(w, contexto));
  // (3) o período declarado no cartão é o que a fonte (evidência) diz.
  const a = c.aplicacao;
  if (a.periodo !== "não se aplica" && a.rotuloPeriodo && periodoEmConflito(a.rotuloPeriodo, c))
    falhas.push(
      `Conferência: o período do cartão (${a.rotuloPeriodo}) não aparece na fonte dos dados`,
    );
  // (4) cada campo do filtro foi declarado: aplicado ou ignorado.
  for (const k of CHAVES_DO_FILTRO)
    if (filtro[k]?.length && !a.aplicados.includes(k) && !a.ignorados.some((x) => x.filtro === k))
      falhas.push(`Conferência: o filtro "${k}" não foi declarado (nem aplicado nem ignorado)`);
  const unicas = [...new Set(falhas)];
  return { ok: unicas.length === 0, falhas: unicas };
}

/**
 * Conferência de uma NARRATIVA pronta (F10), sem consulta: tem origem e aplicação; cada campo do filtro global foi declarado
 * (aplicado OU ignorado, nunca os dois); os números do texto saem de `numeros` (nomes citados ficam de fora); os percentuais
 * citados cabem em 0..100%; a frase não usa palavra proibida. Não repete as checagens de partes×total dos cartões.
 */
export function conferirNarrativa(n: Narrativa, filtro: FiltroGlobal = {}): ConferenciaDoCartao {
  const falhas: string[] = [];
  if (!n.origem.trim()) falhas.push("Conferência: a narrativa não tem origem");
  const a = n.aplicacao;
  if (!a) falhas.push("Conferência: a narrativa não tem aplicação");
  else
    for (const k of CHAVES_DO_FILTRO) {
      const aplicado = a.aplicados.includes(k);
      const ignorado = a.ignorados.some((x) => x.filtro === k);
      if (filtro[k]?.length && !aplicado && !ignorado)
        falhas.push(`Conferência: o filtro "${k}" não foi declarado (nem aplicado nem ignorado)`);
      if (aplicado && ignorado)
        falhas.push(`Conferência: o filtro "${k}" consta aplicado e ignorado`);
    }
  if (n.numeros.some((x) => !Number.isFinite(x)))
    falhas.push("Conferência: a narrativa cita número que não é finito");
  const soltos = numerosNaoDerivados(n);
  if (soltos.length)
    falhas.push(
      `Conferência: o texto cita ${soltos.join(", ")}, que não saem do dado da narrativa`,
    );
  // O ticket compara com a média e pode passar de 100% acima; as demais frases falam de uma parte do todo.
  const percentuais =
    n.id === "narrativa.ticket" ? [] : [...n.texto.matchAll(/(\d[\d.]*(?:,\d+)?)%/g)];
  for (const p of percentuais) {
    const v = Number(p[1]!.replace(/\./g, "").replace(",", "."));
    if (v > 100.05) falhas.push(`Conferência: o texto cita ${p[1]}%, acima de 100%`);
  }
  const t = (n.nomes ?? []).reduce((x, nome) => x.split(nome).join(" "), n.texto).toLowerCase();
  for (const w of PALAVRAS_PROIBIDAS)
    if (t.includes(w)) falhas.push(`Conferência: o texto usa a palavra proibida "${w}"`);
  const unicas = [...new Set(falhas)];
  return { ok: unicas.length === 0, falhas: unicas };
}

/**
 * Conferência da CURVA ABC DE SKUs (grid), PURA, para as DUAS medidas (Valor e Quantidade): (1) a soma da medida das três
 * classes é o total e a de SKUs é o nº de SKUs; (2) o acumulado do último SKU fecha 100% (total positivo); (3) as posições
 * vão de 1 a N sem buraco, o acumulado nunca passa de 100% antes de uma devolução e as classes só descem (A → B → C);
 * (4) nenhuma chave de SKU se repete. Falha vira aviso escrito, nunca silêncio.
 */
export function conferirCurvaSku(skus: readonly SkuBruto[]): ConferenciaDoCartao {
  const falhas: string[] = [];
  const chaves = new Set(skus.map((s) => s.chave));
  if (chaves.size !== skus.length)
    falhas.push(`Conferência: há ${int(skus.length - chaves.size)} SKU(s) repetido(s) na curva`);
  for (const m of MEDIDAS_DA_CURVA) {
    const rotulo = ROTULO_DA_MEDIDA[m];
    const c = classificarSkus(skus, m);
    const itens = soma(c.classes.map((x) => x.itens));
    if (itens !== c.n)
      falhas.push(
        `Conferência (${rotulo}): as classes somam ${int(itens)} SKUs; a curva tem ${int(c.n)}`,
      );
    const partes = soma(c.classes.map((x) => x.valor));
    if (Math.abs(partes - c.total) > 1e-6 * Math.max(1, Math.abs(c.total)))
      falhas.push(`Conferência (${rotulo}): as classes somam ${partes}; o total diz ${c.total}`);
    const ult = c.linhas[c.linhas.length - 1];
    if (ult && !c.semSeparacao && Math.abs(ult.acumulado - 100) > 1e-6)
      falhas.push(
        `Conferência (${rotulo}): o acumulado termina em ${ult.acumulado}% e deveria fechar em 100%`,
      );
    if (c.linhas.some((l, i) => l.posicao !== i + 1))
      falhas.push(`Conferência (${rotulo}): as posições da curva não vão de 1 a ${int(c.n)}`);
    const ordem = { A: 0, B: 1, C: 2 } as const;
    if (c.linhas.some((l, i) => i > 0 && ordem[l.classe] < ordem[c.linhas[i - 1]!.classe]))
      falhas.push(`Conferência (${rotulo}): uma classe melhor aparece depois de uma pior`);
  }
  const unicas = [...new Set(falhas)];
  return { ok: unicas.length === 0, falhas: unicas };
}
