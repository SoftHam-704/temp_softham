/**
 * Penetração cliente × curva ABC e "Não compra" — PURO (a fonte entra por parâmetro). Decisões (PLANO, seção Penetração):
 * curva POR INDÚSTRIA ativa (A = 80%, B = 95%, sem classe D), SKU = (indústria, código), só A e B entram, "comprou" = no
 * MESMO recorte da curva, universo do cliente = SKUs A (ou B) das indústrias que ele comprou, unidade = cliente.
 * Filtro global: período e indústria restringem a curva; cliente/rede/UF/vendedor recortam as LINHAS, não a curva.
 */
import type { FiltroGlobal } from "../filtros/tipos";
import { aplicacaoNaoSeAplica } from "./aplicacao";
import { CORTE_ABC } from "./calculos";
import { LIMITE_NAO_COMPRA } from "./consultas";
import { escopoDe, type Escopo } from "./escopo";
import { janelasDe } from "./periodo";
import type {
  ClasseDePenetracao,
  FonteDePenetracao,
  LinhaBrutaDePenetracao,
  NaoCompra,
  Penetracao,
  PenetracaoDoCliente,
  ResumoDePenetracao,
  VendaDeItem,
} from "./penetracao.tipos";
import type { AplicacaoDoCartao } from "./tipos";

export const MOTIVO_CURVA_DA_INDUSTRIA =
  "recorta as linhas, não a curva: a curva é da indústria inteira";
export const MOTIVO_MESES_SALTEADOS_PEN = "não se aplica a meses salteados: exige série contínua";
export const MOTIVO_SEM_VENDAS = "Sem venda no recorte escolhido.";

/* ── Limite próprio (em memória, processo único, como os outros) ──────────────────────────────────────────────────── */
const JANELA_MS = 60_000;
export const LIMITE_DA_PENETRACAO = 20;
const pedidos = new Map<string, number[]>();
export function limiteDaPenetracao(chave: string, agora = Date.now()): boolean {
  const recentes = (pedidos.get(chave) ?? []).filter((t) => agora - t < JANELA_MS);
  if (recentes.length >= LIMITE_DA_PENETRACAO) {
    pedidos.set(chave, recentes);
    return false;
  }
  recentes.push(agora);
  pedidos.set(chave, recentes);
  return true;
}

/* ── Cálculo ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

const ordemDeBytes = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function mediana(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const o = [...xs].sort((a, b) => a - b);
  const m = o.length >> 1;
  return o.length % 2 ? o[m]! : (o[m - 1]! + o[m]!) / 2;
}

/** Penetração por cliente e o resumo por classe da carteira, a partir da matriz (cliente × classe) do banco. */
export function resumirPenetracao(brutas: readonly LinhaBrutaDePenetracao[]): {
  linhas: PenetracaoDoCliente[];
  resumo: ResumoDePenetracao[];
  clientes: number;
} {
  const linhas = brutas
    .filter((l) => l.universo > 0)
    .map((l): PenetracaoDoCliente => ({ ...l, pct: (l.comprados / l.universo) * 100 }))
    .sort((a, b) => a.clienteId - b.clienteId || ordemDeBytes(a.classe, b.classe));
  const resumo = (["A", "B"] as const).map((classe): ResumoDePenetracao => {
    const ls = linhas.filter((l) => l.classe === classe);
    const universo = ls.reduce((s, l) => s + l.universo, 0);
    const comprados = ls.reduce((s, l) => s + l.comprados, 0);
    return {
      classe,
      clientes: ls.length,
      universo,
      comprados,
      pctCarteira: universo ? (comprados / universo) * 100 : null,
      mediaDosClientes: ls.length ? ls.reduce((s, l) => s + l.pct, 0) / ls.length : null,
      mediana: mediana(ls.map((l) => l.pct)),
    };
  });
  return { linhas, resumo, clientes: new Set(linhas.map((l) => l.clienteId)).size };
}

/** Um item A/B da curva de uma indústria (referência em JS). */
export interface ItemDaCurva {
  ind: number;
  cod: string;
  v: number;
  cls: ClasseDePenetracao;
  pos: number;
}

/**
 * Curva por indústria sobre o SKU (indústria, código): valor decrescente, desempate por código (bytes); A = acumulado
 * ANTES do item < 80% do total, B < 95%, C o resto (C não sai). Referência em JS da CTE `ab` da consulta.
 */
export function curvaAbPorIndustria(vendas: readonly VendaDeItem[]): {
  itens: ItemDaCurva[];
  classe: Map<string, ClasseDePenetracao>;
  skusPorInd: Map<number, Record<ClasseDePenetracao, number>>;
} {
  const skuV = new Map<string, { ind: number; cod: string; v: number }>();
  for (const x of vendas) {
    const k = `${x.industriaId}|${x.codigo}`;
    const e = skuV.get(k) ?? { ind: x.industriaId, cod: x.codigo, v: 0 };
    e.v += x.valor;
    skuV.set(k, e);
  }
  const porInd = new Map<number, Array<{ ind: number; cod: string; v: number }>>();
  for (const e of skuV.values()) (porInd.get(e.ind) ?? porInd.set(e.ind, []).get(e.ind)!).push(e);
  const itens: ItemDaCurva[] = [];
  const classe = new Map<string, ClasseDePenetracao>();
  const skusPorInd = new Map<number, Record<ClasseDePenetracao, number>>();
  for (const [ind, lista] of porInd) {
    lista.sort((a, b) => b.v - a.v || ordemDeBytes(a.cod, b.cod));
    const tot = lista.reduce((s, x) => s + x.v, 0);
    const n = { A: 0, B: 0 };
    let acum = 0;
    lista.forEach((it, i) => {
      const cls =
        tot <= 0 || acum * 100 < tot * CORTE_ABC.a
          ? "A"
          : acum * 100 < tot * CORTE_ABC.b
            ? "B"
            : "C";
      acum += it.v;
      if (cls === "C") return;
      classe.set(`${ind}|${it.cod}`, cls);
      itens.push({ ind, cod: it.cod, v: it.v, cls, pos: i + 1 });
      n[cls]++;
    });
    skusPorInd.set(ind, n);
  }
  return { itens, classe, skusPorInd };
}

/**
 * Referência em JS PURO do que a consulta faz (a prova independente do SQL): recebe os itens vendidos no recorte
 * (indústrias ativas, curva já com o filtro de indústria e período; `sel` marca as linhas que passam nos filtros de linha).
 */
export function penetracaoDeVendas(vendas: readonly VendaDeItem[]): LinhaBrutaDePenetracao[] {
  const { classe, skusPorInd } = curvaAbPorIndustria(vendas);
  // Compras do cliente (linhas selecionadas, cliente ativo, soma do cliente × SKU > 0).
  const compra = new Map<
    string,
    { nome: string; v: number; ind: number; cod: string; cli: number }
  >();
  for (const x of vendas) {
    if (!x.sel || !x.clienteAtivo) continue;
    const k = `${x.clienteId}|${x.industriaId}|${x.codigo}`;
    const e = compra.get(k) ?? {
      nome: x.cliente,
      v: 0,
      ind: x.industriaId,
      cod: x.codigo,
      cli: x.clienteId,
    };
    e.v += x.valor;
    compra.set(k, e);
  }
  const fatura = new Map<number, number>();
  for (const x of vendas)
    if (x.sel && x.clienteAtivo) fatura.set(x.clienteId, (fatura.get(x.clienteId) ?? 0) + x.valor);
  const porCliente = new Map<
    number,
    { nome: string; inds: Set<number>; comprados: Record<ClasseDePenetracao, number> }
  >();
  for (const e of compra.values()) {
    if (e.v <= 0) continue;
    const c = porCliente.get(e.cli) ?? {
      nome: e.nome,
      inds: new Set<number>(),
      comprados: { A: 0, B: 0 },
    };
    c.inds.add(e.ind);
    const cls = classe.get(`${e.ind}|${e.cod}`);
    if (cls) c.comprados[cls]++;
    porCliente.set(e.cli, c);
  }
  const out: LinhaBrutaDePenetracao[] = [];
  for (const [clienteId, c] of [...porCliente].sort((a, b) => a[0] - b[0])) {
    for (const cls of ["A", "B"] as const) {
      let universo = 0;
      for (const ind of c.inds) universo += skusPorInd.get(ind)?.[cls] ?? 0;
      if (universo > 0)
        out.push({
          clienteId,
          cliente: c.nome,
          classe: cls,
          universo,
          comprados: c.comprados[cls],
          faturamento: fatura.get(clienteId) ?? 0,
        });
    }
  }
  return out;
}

/* ── Declaração do filtro global ──────────────────────────────────────────────────────────────────────────────────── */

/**
 * Período e indústria valem (restringem a curva); cliente/rede/UF/vendedor/linha valem para as linhas e ficam em `ignorados`
 * por escrito, porque NÃO recortam a curva.
 */
export function aplicacaoDaPenetracao(esc: Escopo): AplicacaoDoCartao {
  const f = esc.filtro;
  const aplicados: string[] = [];
  if (f.industria?.length) aplicados.push("industria");
  if (f.anos?.length) aplicados.push("anos");
  if (f.meses?.length) aplicados.push("meses");
  const ignorados = (["cliente", "rede", "uf", "vendedor", "linha"] as const)
    .filter((k) => f[k]?.length)
    .map((filtro) => ({ filtro: filtro as string, motivo: MOTIVO_CURVA_DA_INDUSTRIA }));
  return { aplicados, ignorados, periodo: "recorte", rotuloPeriodo: esc.rotulos.periodo };
}

/* ── Montagem ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

type Contexto =
  | { ok: true; esc: Escopo; j: ReturnType<typeof janelasDe> }
  | { ok: false; motivo: string; aplicacao: AplicacaoDoCartao };

const SEM_APLICACAO: AplicacaoDoCartao = { aplicados: [], ignorados: [], periodo: "não se aplica" };

async function contextoDe(fonte: FonteDePenetracao, filtro: FiltroGlobal): Promise<Contexto> {
  const k = await fonte.contexto();
  if (!k.ultimoDia) return { ok: false, motivo: MOTIVO_SEM_VENDAS, aplicacao: SEM_APLICACAO };
  const j = janelasDe(k.ultimoDia, k.hoje);
  const esc = escopoDe(filtro, j);
  if (esc.vazio)
    return {
      ok: false,
      motivo: MOTIVO_SEM_VENDAS,
      aplicacao: aplicacaoNaoSeAplica(esc, MOTIVO_SEM_VENDAS),
    };
  // R5: meses salteados não têm série contínua; a curva por período picotado não é a do V1.
  if (esc.recorte.mesesResiduais)
    return {
      ok: false,
      motivo: MOTIVO_MESES_SALTEADOS_PEN,
      aplicacao: aplicacaoNaoSeAplica(esc, MOTIVO_MESES_SALTEADOS_PEN),
    };
  return { ok: true, esc, j };
}

export async function montarPenetracao(
  fonte: FonteDePenetracao,
  filtro: FiltroGlobal = {},
): Promise<Penetracao> {
  const c = await contextoDe(fonte, filtro);
  if (!c.ok)
    return {
      linhas: [],
      resumo: resumirPenetracao([]).resumo,
      clientes: 0,
      rotuloPeriodo: "",
      avisos: [c.motivo],
      aplicacao: c.aplicacao,
    };
  const brutas = await fonte.penetracao(c.j, c.esc);
  const r = resumirPenetracao(brutas);
  const avisos = [
    `Curva ABC por indústria ativa (Pareto): A até ${CORTE_ABC.a}% do valor acumulado, B até ${CORTE_ABC.b}%; só A e B contam. Só clientes ativos; "comprou" = comprou o item no mesmo recorte (${c.esc.rotulos.periodo}).`,
  ];
  const ap = aplicacaoDaPenetracao(c.esc);
  if (ap.ignorados.length)
    avisos.push(
      `Cliente, rede, UF, vendedor e linha recortam as linhas (quem aparece e o que conta como compra), não a curva: ela é da indústria inteira.`,
    );
  if (!brutas.length) avisos.push(MOTIVO_SEM_VENDAS);
  return {
    ...r,
    rotuloPeriodo: c.esc.rotulos.periodo,
    avisos,
    aplicacao: ap,
  };
}

export async function montarNaoCompra(
  fonte: FonteDePenetracao,
  filtro: FiltroGlobal,
  clienteId: number,
): Promise<NaoCompra> {
  const c = await contextoDe(fonte, filtro);
  if (!c.ok)
    return {
      clienteId,
      linhas: [],
      cortou: false,
      limite: LIMITE_NAO_COMPRA,
      rotuloPeriodo: "",
      avisos: [c.motivo],
      aplicacao: c.aplicacao,
    };
  const todas = await fonte.naoCompra(c.j, c.esc, clienteId);
  const cortou = todas.length > LIMITE_NAO_COMPRA;
  const linhas = cortou ? todas.slice(0, LIMITE_NAO_COMPRA) : todas;
  const avisos = [
    `Itens A e B (curva por indústria, recorte ${c.esc.rotulos.periodo}) das indústrias que o cliente comprou no recorte e que ele não levou, do maior valor na curva para o menor.`,
  ];
  if (cortou)
    avisos.push(
      `Lista cortada nos ${LIMITE_NAO_COMPRA.toLocaleString("pt-BR")} itens de maior valor: há mais itens A/B que o cliente não leva.`,
    );
  if (!todas.length)
    avisos.push(
      "Nenhum item: o cliente leva todos os itens A/B das indústrias que compra, ou não comprou (ou não está ativo) no recorte.",
    );
  const ap = aplicacaoDaPenetracao(c.esc);
  if (ap.ignorados.length)
    avisos.push(
      "Cliente, rede, UF, vendedor e linha recortam as linhas, não a curva: ela é da indústria inteira.",
    );
  return {
    clienteId,
    linhas,
    cortou,
    limite: LIMITE_NAO_COMPRA,
    rotuloPeriodo: c.esc.rotulos.periodo,
    avisos,
    aplicacao: ap,
  };
}
