import { casaBusca } from "@/lib/buscaLocal";
import { dataISO } from "@/lib/silencio";
import type { RadarVendasItem } from "@/components/mdi/bi/radarVendasShared";

/* ============================================================
   Lógica PURA de EXIBIÇÃO do Radar de Vendas (janela e painel lateral): barra do ritmo,
   filtros, agrupamento por cidade e leitura defensiva das rotas aditivas. Sem React, sem
   rede — tudo testável.

   Regra da casa: a tela nunca calcula, o servidor calcula. A posição na fila, a razão do
   ritmo, o ticket estimado, a frase da IRIS e os golpes do plano de ataque vêm prontos de
   `GET /bi/radar-vendas` (backend: `radarVendas.derivados.ts`); aqui só se escolhe cor,
   texto de apresentação e quais linhas já recebidas aparecem.
   Regra da casa (Art. 17): nada aqui inventa número; as rotas novas só entram se vierem no contrato inteiro.
   ============================================================ */

type Item = RadarVendasItem;

const nz = (v: unknown): number => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

/** Mesmo teto de ciclos do detector (`CAP_CICLOS` do backend): a pontuação nunca passa de 3 ciclos perdidos. */
export const TETO_DO_RITMO = 3;
/** Limiar visual de urgência — o mesmo de `urgenciaTone` (240 dias). Não altera elegibilidade (essa é do backend). */
export const LIMIAR_CRITICO_DIAS = 240;

/* ── ritmo ─────────────────────────────────────────────────────────────── */

export type TomDoRitmo = "ok" | "attention" | "risk" | "none";
export type BarraDoRitmo = {
  razao: number | null;
  /** 0..1 — quanto da barra encher (cheia = TETO_DO_RITMO vezes o ritmo ou mais) */
  pct: number;
  /** onde fica o marco do "1× o ritmo", em 0..1 */
  marco: number;
  tom: TomDoRitmo;
  texto: string;
};

const fmt1 = (n: number) =>
  n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** A barra do ritmo a partir da `razao_ritmo` que o SERVIDOR mediu (dias parado ÷ intervalo médio; `null` = comprou só 1×).
 *  Aqui só se escolhe cor, preenchimento e texto. */
export function barraDoRitmo(razao: number | null | undefined): BarraDoRitmo {
  const marco = 1 / TETO_DO_RITMO;
  if (razao == null) return { razao: null, pct: 0, marco, tom: "none", texto: "comprou só 1×" };
  const tom: TomDoRitmo = razao < 1 ? "ok" : razao < 2 ? "attention" : "risk";
  return {
    razao,
    pct: Math.min(1, razao / TETO_DO_RITMO),
    marco,
    tom,
    texto: `${fmt1(razao)}× o ritmo`,
  };
}

/** Frase completa do ritmo (balão da célula, leitor de tela e painel). */
export function frasePorExtenso(
  dias: number,
  freq: number | null | undefined,
  razao: number | null | undefined,
): string {
  const b = barraDoRitmo(razao);
  if (b.razao == null)
    return `${dias} dias sem pedir esta marca. Ele comprou só uma vez: não há ritmo para comparar.`;
  return `${dias} dias sem pedir esta marca. Ele costumava pedir a cada ${Math.round(Number(freq))} dias: já são ${b.texto}.`;
}

/** Dinheiro em reais inteiros (a grade não mostra centavos de uma estimativa). */
export const brlInteiro = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export type FaixaUrgencia = "critico" | "atencao";
export function faixaUrgencia(dias: number): FaixaUrgencia {
  return nz(dias) >= LIMIAR_CRITICO_DIAS ? "critico" : "atencao";
}

/* ── identidade e prioridade ───────────────────────────────────────────── */

/** Um par cliente × marca é a linha da fila. */
export function chaveDoPar(it: Pick<Item, "cli_codigo" | "for_codigo" | "industria_nome">): string {
  return `${it.cli_codigo}-${it.for_codigo ?? it.industria_nome}`;
}

/* ── filtros ───────────────────────────────────────────────────────────── */

export type AtalhoDaFila = { tipo: "marca"; industria: string } | { tipo: "unica" } | null;
export type FiltrosDaFila = {
  busca: string;
  /** `for_codigo` da indústria, ou null = todas */
  industria: string | null;
  /** "Cidade|UF", ou null = todas */
  cidade: string | null;
  urgencia: "todas" | FaixaUrgencia;
  atalho: AtalhoDaFila;
};
export const SEM_FILTROS: FiltrosDaFila = {
  busca: "",
  industria: null,
  cidade: null,
  urgencia: "todas",
  atalho: null,
};

export function chaveDaCidade(it: Pick<Item, "cli_cidade" | "cli_uf">): string {
  const c = (it.cli_cidade ?? "").trim();
  const u = (it.cli_uf ?? "").trim();
  return c || u ? `${c}|${u}` : "";
}
export function rotuloDaCidade(chave: string): string {
  const [c, u] = chave.split("|");
  return c && u ? `${c} · ${u}` : c || u || "Sem cidade";
}

export function temFiltro(f: FiltrosDaFila): boolean {
  return (
    f.busca.trim() !== "" ||
    f.industria !== null ||
    f.cidade !== null ||
    f.urgencia !== "todas" ||
    f.atalho !== null
  );
}

export function filtrarFila(items: Item[], f: FiltrosDaFila): Item[] {
  return items.filter((it) => {
    if (f.industria !== null && String(it.for_codigo ?? "") !== f.industria) return false;
    if (f.cidade !== null && chaveDaCidade(it) !== f.cidade) return false;
    if (f.urgencia !== "todas" && faixaUrgencia(it.dias_parado) !== f.urgencia) return false;
    if (f.atalho?.tipo === "marca" && it.industria_nome !== f.atalho.industria) return false;
    if (f.atalho?.tipo === "unica" && nz(it.qtd_ped_marca) > 1) return false;
    return casaBusca(f.busca, [
      it.cli_nomred,
      it.cli_nome,
      it.industria_nome,
      it.cli_cidade,
      String(it.cli_codigo),
    ]);
  });
}

export type OpcoesDosFiltros = {
  industrias: { codigo: string; nome: string; qtd: number }[];
  cidades: { chave: string; rotulo: string; qtd: number }[];
};
/** As opções dos seletores nascem da própria fila (nunca de lista fixa), com a contagem de cada uma. */
export function opcoesDosFiltros(items: Item[]): OpcoesDosFiltros {
  const ind = new Map<string, { codigo: string; nome: string; qtd: number }>();
  const cid = new Map<string, { chave: string; rotulo: string; qtd: number }>();
  for (const it of items) {
    const codigo = String(it.for_codigo ?? "");
    const i = ind.get(codigo) ?? { codigo, nome: it.industria_nome, qtd: 0 };
    i.qtd++;
    ind.set(codigo, i);
    const chave = chaveDaCidade(it);
    const c = cid.get(chave) ?? { chave, rotulo: rotuloDaCidade(chave), qtd: 0 };
    c.qtd++;
    cid.set(chave, c);
  }
  return {
    industrias: [...ind.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    cidades: [...cid.values()].sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR")),
  };
}

/** Agrupa por cidade: ordena por cidade/UF (sem cidade por último) mantendo a prioridade dentro de cada uma, e
 *  devolve as chaves das linhas que ABREM um grupo (para a grade desenhar a divisória). */
export function agruparPorCidade(rows: Item[]): { rows: Item[]; inicios: Set<string> } {
  const ord = rows
    .map((r, i) => ({ r, i, c: chaveDaCidade(r) }))
    .sort((a, b) => {
      if (a.c === "" && b.c !== "") return 1;
      if (b.c === "" && a.c !== "") return -1;
      return a.c.localeCompare(b.c, "pt-BR") || a.i - b.i;
    });
  const inicios = new Set<string>();
  let anterior: string | null = null;
  for (const { r, c } of ord) {
    if (c !== anterior) inicios.add(chaveDoPar(r));
    anterior = c;
  }
  return { rows: ord.map((o) => o.r), inicios };
}

/* ── leitura defensiva das rotas aditivas ──────────────────────────────── */

export type ProdutoDaMarca = {
  codigo: string;
  nome: string;
  pedidos: number;
  quantidade: number;
  valor: number;
  ultimaCompra: string | null;
};
export type ProdutosDaMarca = {
  produtos: ProdutoDaMarca[];
  totalProdutos: number;
  valorMarca: number;
  truncado: boolean;
};

/** `GET /bi/radar-vendas/produtos` → modelo da tela; só aceita o contrato inteiro (senão `null`). */
export function lerProdutos(raw: unknown): ProdutosDaMarca | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || !Array.isArray(r.produtos) || typeof r.total_produtos !== "number") return null;
  const produtos: ProdutoDaMarca[] = [];
  for (const x of r.produtos) {
    const o = x as Record<string, unknown>;
    if (typeof o.valor !== "number") return null;
    produtos.push({
      codigo: String(o.codigo ?? "").trim(),
      nome: String(o.nome ?? "").trim(),
      pedidos: nz(o.pedidos),
      quantidade: nz(o.quantidade),
      valor: o.valor,
      ultimaCompra: dataISO(o.ultima_compra),
    });
  }
  return {
    produtos,
    totalProdutos: r.total_produtos,
    valorMarca: nz(r.valor_marca),
    truncado: r.truncado === true,
  };
}

export type PlacarDoMes = {
  paresInicio: number;
  paresVoltaram: number;
  clientesVoltaram: number;
  pedidos: number;
  /** Peças do reconquistado (J1); `null` se o servidor ainda não manda. */
  pecas: number | null;
  rendeu: number;
  /** AAAA-MM-01 */
  mesInicio: string;
};

/** `GET /bi/radar-vendas/placar` → modelo da tela; `null` se faltar qualquer campo do contrato. */
export function lerPlacar(raw: unknown): PlacarDoMes | null {
  const r = raw as Record<string, unknown> | null;
  if (!r) return null;
  for (const k of ["pares_inicio", "pares_voltaram", "clientes_voltaram", "pedidos", "rendeu"])
    if (typeof r[k] !== "number") return null;
  if (typeof r.mes_inicio !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.mes_inicio)) return null;
  return {
    paresInicio: r.pares_inicio as number,
    paresVoltaram: r.pares_voltaram as number,
    clientesVoltaram: r.clientes_voltaram as number,
    pedidos: r.pedidos as number,
    pecas: typeof r.pecas === "number" && Number.isFinite(r.pecas) ? r.pecas : null,
    rendeu: r.rendeu as number,
    mesInicio: r.mes_inicio,
  };
}

const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
export function nomeDoMes(mesInicio: string): string {
  const m = Number(mesInicio.slice(5, 7));
  return MESES[m - 1] ?? "";
}

/** O placar em duas partes: o destaque (o que voltou) e o contexto (de quantas). Sem fila no dia 1º, não há placar. */
export function textoDoPlacar(
  p: PlacarDoMes,
  fmt: (n: number) => string,
): { destaque: string; contexto: string; volume?: string } | null {
  if (p.paresInicio <= 0) return null;
  const mes = nomeDoMes(p.mesInicio);
  const contexto = `de ${p.paresInicio} marcas paradas no dia 1º de ${mes}`;
  if (p.paresVoltaram === 0) return { destaque: "Nenhuma voltou", contexto };
  // o volume do reconquistado: pedidos (e peças, quando o servidor manda) — D-BI-12, sempre visível, sem seletor
  const partes = [`${p.pedidos} ${p.pedidos === 1 ? "pedido" : "pedidos"}`];
  if (p.pecas != null) partes.push(`${p.pecas.toLocaleString("pt-BR")} peças`);
  return {
    destaque: `${p.paresVoltaram} ${p.paresVoltaram === 1 ? "voltou" : "voltaram"} · ${fmt(p.rendeu)}`,
    contexto,
    volume: partes.join(" · "),
  };
}

/** Quando vence a promessa de retorno: `atraso` positivo = atrasada, 0 = hoje, negativo = no futuro. */
export function fraseDaPromessa(atraso: number): string {
  const n = Math.abs(Math.trunc(nz(atraso)));
  if (atraso > 0) return `atrasada há ${n} ${n === 1 ? "dia" : "dias"}`;
  if (atraso === 0) return "vence hoje";
  return `retorno em ${n} ${n === 1 ? "dia" : "dias"}`;
}

export type VisitaDoCliente = {
  id: string;
  data: string;
  /** rótulo na língua do REP */
  resultado: string;
  motivo: string | null;
  nota: string | null;
};
const ROTULO_RESULTADO: Record<string, string> = {
  positivou: "Positivou",
  nao_positivou: "Não positivou",
  reagendou: "Reagendou",
  ausente: "Cliente ausente",
};
/** `GET /crm/visitas?cli_codigo=` → as visitas mais recentes (descarta linha sem data válida). */
export function lerVisitas(raw: unknown, max = 3): VisitaDoCliente[] {
  const r = raw as { data?: unknown } | null;
  const out: VisitaDoCliente[] = [];
  for (const x of Array.isArray(r?.data) ? (r!.data as unknown[]) : []) {
    const o = x as Record<string, unknown>;
    const d = dataISO(o.data);
    if (!d) continue;
    const res = String(o.resultado ?? "");
    out.push({
      id: String(o.id ?? o.crm_visita_id ?? `${d}-${out.length}`),
      data: d,
      resultado: ROTULO_RESULTADO[res] ?? (res || "Visita"),
      motivo: o.motivo_nao_positivo ? String(o.motivo_nao_positivo) : null,
      nota: o.notas ? String(o.notas) : null,
    });
  }
  out.sort((a, b) => (a.data < b.data ? 1 : -1));
  return out.slice(0, max);
}
