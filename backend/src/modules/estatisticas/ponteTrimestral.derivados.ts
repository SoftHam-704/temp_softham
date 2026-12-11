/**
 * PONTE TRIMESTRAL — as contas que saíram da tela (21/11/2026, E2 dos Mapas): a decomposição de um trimestre para o
 * seguinte, a frase de abertura, a ajuda de cada barra e a cascata desenhada. Funções PURAS, portadas literalmente de
 * `frontend/src/lib/ponteTrimestral.ts` e do `Cascata` de `PonteTrimestralWindow.tsx`; o oráculo de paridade
 * (`__tests__/ponteTrimestral.derivados.test.ts`) é a cópia congelada do código antigo. A tela só exibe (lei da casa:
 * a tela nunca calcula).
 *
 * Entrada: as células cliente × trimestre do cubo de Vendas (valor = soma dos ITENS, venda = P+F — as regras do cubo
 * valem sem exceção; nada é recalculado por outro caminho). A ponte decompõe a variação total, SEM limiar inventado,
 * em categorias exaustivas e exclusivas por cliente:
 *   · Entraram   — não compravam no trimestre anterior e compraram neste (novos OU que voltaram);
 *   · Cresceram  — compraram nos dois, e mais agora;
 *   · Diminuíram — compraram nos dois, e menos agora;
 *   · Saíram     — compravam e agora não (valor ≤ 0);
 *   · Ajustes    — nenhum dos dois trimestres teve compra positiva mas o saldo mudou (devolução/estorno).
 * Soma das categorias == variação total (`fecha`). É decomposição CONTÁBIL, não causa.
 *
 * AS 3 MÉTRICAS (E3a dos Mapas, 21/11/2026): a MESMA decomposição vale em Valores (R$), Peças (soma das quantidades) e
 * Pedidos (pedidos DISTINTOS do cliente no trimestre). A célula cliente × trimestre é a unidade: um pedido pertence a
 * um cliente e a uma data, então a soma das células de um trimestre é o total DISTINTO de pedidos (sem dupla contagem).
 * Em Peças e Pedidos a conta é em inteiros (escala 1); em Valores, em centavos (escala 100, como sempre). Em Pedidos não
 * existe estorno (não há pedido negativo): a categoria Ajustes fica vazia, e a nota da métrica diz isso.
 */

export interface CelulaClienteTrimestre {
  cliente: string | number;
  nome: string;
  /** Início do trimestre em ISO ("2026-07-01"), ou qualquer outra coisa (ex.: "(data inválida)") → descartada. */
  trimestre: string;
  valor: number;
}

export type Categoria =
  "entraram" | "cresceram" | "diminuiram" | "sairam" | "ajustes";
export const CATEGORIAS: Categoria[] = [
  "entraram",
  "cresceram",
  "diminuiram",
  "sairam",
  "ajustes",
];

export interface ClienteNaPonte {
  cliente: string | number;
  nome: string;
  antes: number;
  depois: number;
  delta: number;
}

export interface Transicao {
  de: string;
  para: string;
  rotuloDe: string;
  rotuloPara: string;
  valorDe: number;
  valorPara: number;
  delta: number;
  /** Soma de R$ e nº de clientes por categoria. */
  partes: Record<Categoria, { valor: number; n: number }>;
  /** Clientes por categoria, do maior |delta| para o menor (para o drill). */
  clientes: Record<Categoria, ClienteNaPonte[]>;
  /** `true` se a soma das categorias bate com a variação total (tolerância zero: centavos inteiros). */
  fecha: boolean;
  /** O trimestre-alvo ainda não terminou: a variação mede um trimestre incompleto (ver `ate`). */
  parcial: { ate: string } | null;
}

export interface Ponte {
  transicoes: Transicao[];
  /** Células descartadas por trimestre inválido (data fora do mundo). */
  descartadas: number;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Limites ISO do trimestre que começa em `ini` ("2026-07-01" → 2026-07-01 a 2026-09-30). */
export function limitesDoTrimestre(
  ini: string,
): { ini: string; fim: string } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ini);
  if (!m) return null;
  const inicio = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  return {
    ini: iso(inicio),
    fim: iso(
      new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth() + 3, 0)),
    ),
  };
}

export const rotuloDoTrimestre = (ini: string): string => {
  const m = /^(\d{4})-(\d{2})/.exec(ini);
  return m ? `${m[1]}-T${Math.floor((Number(m[2]) - 1) / 3) + 1}` : ini;
};

/** As métricas da ponte (as mesmas do BI): a tela escolhe qual das três mostrar; o servidor entrega as três. */
export type MetricaPonte = "valores" | "pecas" | "pedidos";
export const METRICAS_DA_PONTE: MetricaPonte[] = [
  "valores",
  "pecas",
  "pedidos",
];

/** Aritmética em CENTAVOS INTEIROS: somar floats arredondados célula a célula faz a ponte "não fechar" por 1 centavo.
 *  Em peças e pedidos a escala é 1 (já são inteiros). */
const ESCALA: Record<MetricaPonte, number> = {
  valores: 100,
  pecas: 1,
  pedidos: 1,
};

/**
 * Monta a ponte entre trimestres CONSECUTIVOS presentes nos dados (ordenados). `fimPeriodo` (ISO) é o último dia do
 * filtro: se cair DENTRO do último trimestre, a transição final é marcada `parcial`.
 */
export function montarPonte(
  celulas: CelulaClienteTrimestre[],
  fimPeriodo?: string,
  metrica: MetricaPonte = "valores",
): Ponte {
  const escala = ESCALA[metrica];
  const emCent = (n: number) => Math.round(n * escala);
  const deCent = (n: number) => n / escala;
  let descartadas = 0;
  const porTri = new Map<
    string,
    Map<string, { nome: string; cliente: string | number; v: number }>
  >();
  for (const c of celulas) {
    if (!limitesDoTrimestre(c.trimestre) || !Number.isFinite(c.valor)) {
      descartadas++;
      continue;
    }
    const tri = c.trimestre.slice(0, 10);
    const mapa = porTri.get(tri) ?? new Map();
    const chave = String(c.cliente);
    const atual = mapa.get(chave);
    if (atual) atual.v += emCent(c.valor);
    else
      mapa.set(chave, {
        nome: c.nome,
        cliente: c.cliente,
        v: emCent(c.valor),
      });
    porTri.set(tri, mapa);
  }
  const tris = [...porTri.keys()].sort();
  const totalCent = (t: string) =>
    [...(porTri.get(t)?.values() ?? [])].reduce((s, x) => s + x.v, 0);

  const transicoes: Transicao[] = [];
  for (let i = 1; i < tris.length; i++) {
    const de = tris[i - 1]!;
    const para = tris[i]!;
    const A = porTri.get(de)!;
    const B = porTri.get(para)!;
    const partes = Object.fromEntries(
      CATEGORIAS.map((k) => [k, { valor: 0, n: 0 }]),
    ) as Transicao["partes"];
    const clientes = Object.fromEntries(
      CATEGORIAS.map((k) => [k, [] as ClienteNaPonte[]]),
    ) as Transicao["clientes"];

    for (const chave of new Set([...A.keys(), ...B.keys()])) {
      const a = A.get(chave);
      const b = B.get(chave);
      const antes = a?.v ?? 0;
      const depois = b?.v ?? 0;
      const delta = depois - antes;
      let cat: Categoria;
      if (antes <= 0 && depois > 0) cat = "entraram";
      else if (antes > 0 && depois <= 0) cat = "sairam";
      else if (antes > 0 && depois > 0) {
        if (delta === 0) continue; // manteve igual: não move a ponte
        cat = delta > 0 ? "cresceram" : "diminuiram";
      } else {
        if (delta === 0) continue;
        cat = "ajustes";
      }
      partes[cat].valor += delta;
      partes[cat].n += 1;
      clientes[cat].push({
        cliente: (b ?? a)!.cliente,
        nome: (b ?? a)!.nome,
        antes: deCent(antes),
        depois: deCent(depois),
        delta: deCent(delta),
      });
    }
    // a conferência é em CENTAVOS INTEIROS (exata); só depois os valores voltam a reais
    const somaCent = CATEGORIAS.reduce((s, k) => s + partes[k].valor, 0);
    const deltaCent = totalCent(para) - totalCent(de);
    for (const k of CATEGORIAS) {
      partes[k].valor = deCent(partes[k].valor);
      clientes[k].sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
    }
    const valorDe = deCent(totalCent(de));
    const valorPara = deCent(totalCent(para));
    const delta = deCent(deltaCent);
    const lim = limitesDoTrimestre(para)!;
    transicoes.push({
      de,
      para,
      rotuloDe: rotuloDoTrimestre(de),
      rotuloPara: rotuloDoTrimestre(para),
      valorDe,
      valorPara,
      delta,
      partes,
      clientes,
      fecha: somaCent === deltaCent,
      parcial:
        fimPeriodo && fimPeriodo >= lim.ini && fimPeriodo < lim.fim
          ? { ate: `${fimPeriodo.slice(8, 10)}/${fimPeriodo.slice(5, 7)}` }
          : null,
    });
  }
  return { transicoes, descartadas };
}

/** Quanto vale um número em cada métrica, escrito para a frase: R$ compacto, "1,2 mil peças", "40 pedidos". */
const compacto = new Intl.NumberFormat("pt-BR", {
  notation: "compact",
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});
const unidadeDaContagem = (n: number, m: MetricaPonte) =>
  m === "pecas" ? "peças" : Math.abs(n) === 1 ? "pedido" : "pedidos";

/** A frase de abertura: o fato mais importante da transição, medido, sem causa nem projeção. */
export function leituraDaTransicao(
  t: Transicao,
  metrica: MetricaPonte = "valores",
): string {
  const fmtBrlCompacto = (n: number) =>
    new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      notation: "compact",
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    }).format(Math.abs(n));
  const fmt = (n: number) =>
    metrica === "valores"
      ? fmtBrlCompacto(n)
      : `${compacto.format(Math.abs(n))} ${unidadeDaContagem(n, metrica)}`;
  const sinal = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "");
  const verbo =
    t.delta > 0 ? "cresceram" : t.delta < 0 ? "caíram" : "ficaram iguais";
  const variacao = t.delta === 0 ? "" : ` ${sinal(t.delta)}${fmt(t.delta)}`;
  const abertura =
    metrica === "valores"
      ? `De ${t.rotuloDe} para ${t.rotuloPara} as vendas ${verbo}${variacao}.`
      : metrica === "pecas"
        ? `De ${t.rotuloDe} para ${t.rotuloPara} as vendas em peças ${verbo}${variacao}.`
        : `De ${t.rotuloDe} para ${t.rotuloPara} o número de pedidos ${t.delta > 0 ? "cresceu" : t.delta < 0 ? "caiu" : "ficou igual"}${variacao}.`;
  const partes = [abertura];
  const sairam = t.partes.sairam;
  const entraram = t.partes.entraram;
  if (sairam.n > 0)
    partes.push(
      `${sairam.n} cliente${sairam.n > 1 ? "s" : ""} que compravam pararam (−${fmt(sairam.valor)}).`,
    );
  if (entraram.n > 0)
    partes.push(
      `${entraram.n} entraram ou voltaram (+${fmt(entraram.valor)}).`,
    );
  if (t.parcial)
    partes.push(
      `⚠ ${t.rotuloPara} está incompleto (só até ${t.parcial.ate}): parte da queda pode ser só o trimestre que ainda não terminou.`,
    );
  return partes.join(" ");
}

const fmtBrl = (n: number) =>
  Math.abs(n).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  });
/** O número inteiro de cada métrica, para a ajuda das barras: "R$ 1.234", "12.345 peças", "340 pedidos". */
const fmtMed = (n: number, m: MetricaPonte) =>
  m === "valores"
    ? fmtBrl(n)
    : `${Math.abs(n).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} ${unidadeDaContagem(n, m)}`;
const s = (n: number, um: string, varios: string) =>
  `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

export const NOME_CATEGORIA: Record<Categoria, string> = {
  entraram: "Entraram",
  cresceram: "Cresceram",
  diminuiram: "Diminuíram",
  sairam: "Saíram",
  ajustes: "Ajustes",
};

/** Tooltip de uma barra da cascata, com os números da transição escolhida. */
export function explicacaoDaBarra(
  t: Transicao,
  barra: "de" | "para" | Categoria,
  metrica: MetricaPonte = "valores",
): string {
  const f = (n: number) => fmtMed(n, metrica);
  const verboDoTrimestre = metrica === "pedidos" ? "teve" : "vendeu";
  if (barra === "de")
    return `${t.rotuloDe} ${verboDoTrimestre} ${f(t.valorDe)}. É o ponto de partida: as barras do meio mostram o que mudou até chegar em ${t.rotuloPara}.`;
  if (barra === "para") {
    const sinal = t.delta >= 0 ? "mais" : "menos";
    return `${t.rotuloPara} ${verboDoTrimestre} ${f(t.valorPara)}: ${f(t.delta)} ${sinal} que ${t.rotuloDe}. Este valor é a primeira barra mais as barras do meio, somadas.`;
  }
  const p = t.partes[barra];
  const sinal = p.valor >= 0 ? "+" : "−";
  const quem: Record<Categoria, string> = {
    entraram: `${s(p.n, "cliente", "clientes")} que não compraram em ${t.rotuloDe} e compraram em ${t.rotuloPara}`,
    cresceram: `${s(p.n, "cliente", "clientes")} que compraram nos dois trimestres e compraram mais em ${t.rotuloPara}`,
    diminuiram: `${s(p.n, "cliente", "clientes")} que compraram nos dois trimestres e compraram menos em ${t.rotuloPara}`,
    sairam: `${s(p.n, "cliente", "clientes")} que compravam em ${t.rotuloDe} e em ${t.rotuloPara} não compraram nada`,
    ajustes: `${s(p.n, "cliente", "clientes")} com devolução ou estorno e sem compra nos dois trimestres`,
  };
  return `${quem[barra]}: ${sinal}${f(p.valor)}. Clique em "${NOME_CATEGORIA[barra]}" à direita para ver quem são.`;
}

/** Uma barra da cascata: o trimestre anterior, cada parte e o trimestre atual. `de`/`ate` são o acumulado na métrica. */
export interface BarraDaCascata {
  rotulo: string;
  de: number;
  ate: number;
  tipo: "total" | Categoria;
  dica: string;
}

/** A cascata (antes feita dentro do SVG da janela): trimestre anterior → partes acumuladas → trimestre atual. */
export function barrasDaCascata(
  t: Transicao,
  metrica: MetricaPonte = "valores",
): BarraDaCascata[] {
  const barras: BarraDaCascata[] = [];
  let acc = t.valorDe;
  barras.push({
    rotulo: t.rotuloDe,
    de: 0,
    ate: t.valorDe,
    tipo: "total",
    dica: explicacaoDaBarra(t, "de", metrica),
  });
  for (const k of CATEGORIAS) {
    if (k === "ajustes" && t.partes.ajustes.n === 0) continue;
    const v = t.partes[k].valor;
    barras.push({
      rotulo: NOME_CATEGORIA[k],
      de: acc,
      ate: acc + v,
      tipo: k,
      dica: explicacaoDaBarra(t, k, metrica),
    });
    acc += v;
  }
  barras.push({
    rotulo: t.rotuloPara,
    de: 0,
    ate: t.valorPara,
    tipo: "total",
    dica: explicacaoDaBarra(t, "para", metrica),
  });
  return barras;
}

/** Linha do cubo (formato do `mapearLinhas`) — só o que a ponte lê. */
export interface LinhaDoCubo {
  d: Record<string, string | number | null>;
  g: number;
  m: Record<string, number | string | null>;
  r?: Record<string, string | null>;
}

/** A medida do cubo que cada métrica lê (o cubo já calcula as três: `valor`, `qtd`, `pedidos`). */
const MEDIDA_DO_CUBO: Record<MetricaPonte, string> = {
  valores: "valor",
  pecas: "qtd",
  pedidos: "pedidos",
};

/** Do cubo (cliente × trimestre, folhas g = 0) às células da ponte e à última venda presente nos dados. */
export function celulasDoCubo(
  linhas: LinhaDoCubo[],
  metrica: MetricaPonte = "valores",
): {
  celulas: CelulaClienteTrimestre[];
  ultimaVenda: string | null;
} {
  const folhas = linhas.filter((l) => l.g === 0);
  const campo = MEDIDA_DO_CUBO[metrica];
  const celulas: CelulaClienteTrimestre[] = folhas.map((l) => ({
    cliente: (l.d["cliente"] ?? "") as string | number,
    nome: String(l.r?.["cliente"] ?? l.d["cliente"] ?? ""),
    trimestre: String(l.d["trimestre"] ?? ""),
    // peças e pedidos são inteiros: a célula entra arredondada (a ponte inteira roda em escala 1)
    valor:
      metrica === "valores"
        ? Number(l.m[campo] ?? 0)
        : Math.round(Number(l.m[campo] ?? 0)),
  }));
  const ultimaVenda =
    folhas
      .map((l) => String(l.m["ultimaCompra"] ?? "").slice(0, 10))
      .filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x))
      .sort()
      .at(-1) ?? null;
  return { celulas, ultimaVenda };
}

export type TransicaoComTexto = Transicao & {
  /** A frase de abertura desta transição. */
  leitura: string;
  /** A cascata pronta (barras com o acumulado e a ajuda de cada uma). */
  barras: BarraDaCascata[];
};

/** A ponte de UMA métrica (Peças ou Pedidos): mesma forma da ponte em Valores; os números estão na unidade da métrica. */
export interface PonteDaMetrica {
  transicoes: TransicaoComTexto[];
  descartadas: number;
  /** O que a métrica significa nesta janela (e o que ela NÃO tem), em uma frase para a tela mostrar. */
  nota: string;
}

/** Como cada métrica se lê na ponte (a tela só mostra; nada é interpretado lá). */
export const NOTA_DA_METRICA: Record<MetricaPonte, string> = {
  valores: "",
  pecas:
    "Em peças: a soma das quantidades dos itens vendidos (pedidos P e F) por cliente em cada trimestre. A decomposição é a mesma, medida em peças.",
  pedidos:
    "Em pedidos: quantos pedidos (P e F) cada cliente fez em cada trimestre; um pedido conta uma vez, qualquer que seja o número de itens. Não existe pedido negativo, então não há Ajustes nesta métrica.",
};

export interface PonteDoServidor {
  transicoes: TransicaoComTexto[];
  descartadas: number;
  /** Última venda presente nos dados (ISO): o "parcial" mede contra ELA, não contra o relógio. */
  ultima_venda: string | null;
  /** O último dia contra o qual o "parcial" foi medido (o menor entre a última venda e o fim do filtro). */
  fim_periodo: string;
  /** A mesma ponte em Peças e em Pedidos (E3a): campo ADITIVO; o resto desta resposta segue em Valores. */
  metricas: { pecas: PonteDaMetrica; pedidos: PonteDaMetrica };
}

function pontePorMetrica(
  linhas: LinhaDoCubo[],
  fimParcial: string,
  metrica: MetricaPonte,
) {
  const { celulas } = celulasDoCubo(linhas, metrica);
  const ponte = montarPonte(celulas, fimParcial, metrica);
  return {
    transicoes: ponte.transicoes.map((t) => ({
      ...t,
      leitura: leituraDaTransicao(t, metrica),
      barras: barrasDaCascata(t, metrica),
    })),
    descartadas: ponte.descartadas,
  };
}

/** Tudo o que a janela mostra, a partir das linhas do cubo e do último dia do filtro. */
export function derivadosDaPonte(
  linhas: LinhaDoCubo[],
  fim: string,
): PonteDoServidor {
  const { ultimaVenda } = celulasDoCubo(linhas);
  const fimParcial = ultimaVenda && ultimaVenda < fim ? ultimaVenda : fim;
  return {
    ...pontePorMetrica(linhas, fimParcial, "valores"),
    ultima_venda: ultimaVenda,
    fim_periodo: fimParcial,
    metricas: {
      pecas: {
        ...pontePorMetrica(linhas, fimParcial, "pecas"),
        nota: NOTA_DA_METRICA.pecas,
      },
      pedidos: {
        ...pontePorMetrica(linhas, fimParcial, "pedidos"),
        nota: NOTA_DA_METRICA.pedidos,
      },
    },
  };
}
