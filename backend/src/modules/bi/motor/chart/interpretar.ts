/**
 * "Peça em português": a frase vira a MESMA `ChartSpec` do construtor — nunca SQL, nunca texto livre do modelo.
 *
 * O Jev não escreve: ele ESCOLHE entre opções que nós descrevemos, e devolve a confiança (formato `systemone`, o mesmo
 * que o RepOne V2 já usa). Por isso o pedido vira uma lista de perguntas de escolha (tipo, medida, eixo, período…).
 *
 * O que sai para o Jev: a frase, com os NOMES de indústria e de cliente trocados por marcadores (reconhecidos aqui,
 * localmente) e os documentos mascarados. Nenhum dado de venda sai. O que volta é só a escolha entre as opções.
 *
 * A saída NÃO é executada às cegas: ela preenche o construtor, que mostra o que foi entendido e o gráfico, e o usuário
 * confirma ou corrige. Dúvida do modelo vira aviso escrito, nunca palpite calado.
 */
import type { Ym } from "../data/load";
import { ym, ymY } from "../data/load";
import { monthLabel, norm } from "../engine/format";
import {
  DIMENSOES,
  MEDIDAS,
  ROTULO_TIPO,
  type ChartKind,
  type DimId,
  type MeasureId,
} from "./catalog";
import type { Futuros } from "./run";
import type { ChartSpec } from "./spec";

/* ── 1. As perguntas ─────────────────────────────────────────────────────────────────────────────────────────────── */

export const LIMIAR_CHOICE = 0.5;
export const LIMIAR_NOUL = 0.5;
/** Recusar é caro (barra o usuário); por isso pede mais certeza que os outros. */
export const LIMIAR_FORA = 0.6;
/** Piso para aceitar uma segunda dimensão que o tipo de gráfico exige. */
export const LIMIAR_EXIGIDA = 0.15;

const TIPOS: Record<ChartKind, string> = {
  line: "O pedido quer ver a evolução ao longo do tempo, mês a mês, ano a ano ou a tendência.",
  bar: "O pedido quer comparar valores entre categorias ou entre períodos, em colunas.",
  hbar: "O pedido quer um ranking, os maiores, os melhores ou os piores, em ordem.",
  stacked:
    "O pedido quer ver a composição ao longo do tempo ou dentro de cada categoria, empilhando partes.",
  donut:
    "O pedido quer a participação de cada parte no total, a fatia de cada um, o percentual do todo.",
  pareto: "O pedido fala em curva ABC, Pareto, 80 20 ou quem concentra a maior parte.",
  heatmap: "O pedido quer cruzar duas dimensões em uma grade de intensidade, um mapa de calor.",
  scatter: "O pedido quer relacionar duas medidas entre si, dispersão, uma contra a outra.",
  table: "O pedido quer os números em tabela, lista ou planilha, sem gráfico.",
  kpi: "O pedido quer só um total ou um indicador, um número único do período.",
};
const MEDIDAS_TXT: Record<MeasureId, string> = {
  faturamento: "Valor vendido em reais, faturamento, vendas, quanto se vendeu.",
  quantidade: "Quantidade de peças ou unidades vendidas.",
  pedidos: "Número de pedidos.",
  clientes: "Quantos clientes diferentes compraram.",
  produtos: "Quantos produtos ou SKUs diferentes foram vendidos.",
  ticket: "Ticket médio, o valor médio de cada pedido.",
};
const DIMS_TXT: Record<DimId, string> = {
  mes: "O tempo mês a mês, por mês.",
  trimestre: "O tempo por trimestre.",
  ano: "O tempo por ano.",
  industria: "Por indústria, por marca ou por fábrica.",
  produto: "Por produto ou por item.",
  grupo: "Por grupo ou categoria de produto.",
  cliente: "Por cliente.",
  vendedor: "Por vendedor.",
  segmento: "Por área de atuação do cliente.",
  uf: "Por estado ou UF.",
  cidade: "Por cidade.",
};
const PERIODOS_TXT = {
  mes_atual: "O mês corrente, as vendas do mês, este mês, o mês atual.",
  mes_passado: "O mês passado, o mês anterior.",
  ultimos_3: "Os últimos 3 meses.",
  ultimos_6: "Os últimos 6 meses, o semestre.",
  ultimos_12: "Os últimos 12 meses, o último ano.",
  ano_atual: "O ano corrente até agora.",
  ano_passado: "O ano passado inteiro.",
  todo: "Todo o período disponível, o histórico completo.",
  nao_informado: "O pedido não menciona período nenhum.",
} as const;
export type PeriodoId = keyof typeof PERIODOS_TXT;
const TOPS_TXT = {
  top_5: "Pede os 5 maiores ou os 5 melhores.",
  top_10: "Pede os 10 maiores ou os 10 melhores.",
  top_20: "Pede os 20 maiores ou os 20 melhores.",
  nao_informado: "Não pede uma quantidade de itens.",
} as const;

const tipoDe = (inst: string, criterios: Record<string, string>) => ({
  type: "choice" as const,
  instructions: inst,
  criteria: criterios,
});
const dimsComNenhuma = (nenhuma: string) => ({ ...DIMS_TXT, nenhuma });

/** As perguntas ao Jev. Nada daqui carrega dado do cliente: só o catálogo, que é igual para todo mundo. */
export function perguntasDoJev(): Record<string, unknown> {
  return {
    tipo: tipoDe("Escolha o tipo de gráfico que melhor atende o pedido.", TIPOS),
    medida: tipoDe("Escolha a medida principal que o pedido quer ver.", MEDIDAS_TXT),
    eixo: tipoDe(
      "Escolha a dimensão principal pela qual o pedido quer abrir os números. Se for evolução no tempo, é o tempo.",
      dimsComNenhuma("O pedido não abre por nenhuma dimensão, é só um total."),
    ),
    camada: tipoDe(
      "Se o pedido cruza uma segunda dimensão, escolha qual é. Senão, escolha nenhuma.",
      dimsComNenhuma("Não há uma segunda dimensão."),
    ),
    periodo: tipoDe("Escolha o período a que o pedido se refere.", PERIODOS_TXT),
    quantos: tipoDe("Escolha quantos itens o pedido quer ver.", TOPS_TXT),
    fora_do_escopo: {
      type: "noul" as const,
      instructions:
        "O pedido pede algo que não é consultar vendas que já aconteceram, como previsão, projeção, recomendação, opinião, ou alterar, enviar ou escrever alguma coisa?",
      criteria: {
        true: "Pede previsão do futuro, recomendação do que fazer, opinião, ou uma ação como alterar, enviar ou escrever.",
        false: "Pede para ver, comparar ou somar vendas que já aconteceram.",
      },
    },
    comparar: {
      type: "noul" as const,
      instructions: "O pedido compara com o mesmo período do ano anterior?",
      criteria: {
        true: "Pede comparação com o ano passado ou o mesmo período do ano anterior.",
        false: "Não pede essa comparação.",
      },
    },
  };
}

/* ── 2. Entidades: reconhecidas AQUI, nunca enviadas ─────────────────────────────────────────────────────────────── */

export interface Entidades {
  industrias: string[];
  clientes: number[];
  /** A frase como pode SAIR: nomes viram marcadores, documentos são mascarados. */
  fraseParaEnvio: string;
  /** Nomes reconhecidos, para mostrar ao usuário ("Entendi: indústria Amortex"). */
  rotulos: string[];
}

/** Cliente: 4+ letras (nomes curtos colidem com palavras comuns). Indústria: 3+ (a lista é pequena e fechada: IMA, ZUPAN…), sempre como palavra inteira. */
const MIN_NOME = 4;
const MIN_NOME_INDUSTRIA = 3;
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** CPF e CNPJ (com ou sem pontuação) viram "DOCUMENTO" — mesma ideia da máscara do V2. */
export function mascararDocumentos(t: string): string {
  return t
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, "DOCUMENTO")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "DOCUMENTO");
}

/** O que se precisa saber dos nomes para reconhecê-los na frase: vem da planilha ou do banco (as listas dos seletores). */
export interface CatalogoDeNomes {
  industrias: string[];
  clients: Array<{ cod: number; nome: string }>;
}

export function extrairEntidades(d: CatalogoDeNomes, frase: string): Entidades {
  let texto = mascararDocumentos(frase);
  const alvo = norm(texto);
  const industrias: string[] = [];
  const clientes: number[] = [];
  const rotulos: string[] = [];
  const cortes: Array<{ ini: number; fim: number; marca: string }> = [];

  const acha = (nome: string, minimo = MIN_NOME): { ini: number; fim: number } | null => {
    const n = norm(nome).trim();
    if (n.length < minimo) return null;
    const m = new RegExp(`(?<![a-z0-9])${escapar(n)}(?![a-z0-9])`).exec(alvo);
    return m ? { ini: m.index, fim: m.index + n.length } : null;
  };
  // Nomes mais longos primeiro: "Auto Peças 2000" antes de "Auto".
  const porTamanho = <T>(xs: T[], nome: (x: T) => string) =>
    [...xs].sort((a, b) => nome(b).length - nome(a).length);

  let i = 0;
  for (const ind of porTamanho(d.industrias, (x) => x)) {
    const r = acha(ind, MIN_NOME_INDUSTRIA);
    if (r && !cortes.some((c) => r.ini < c.fim && r.fim > c.ini)) {
      industrias.push(ind);
      rotulos.push(`indústria ${ind}`);
      cortes.push({ ...r, marca: `INDUSTRIA${++i}` });
    }
  }
  let j = 0;
  for (const c of porTamanho(d.clients, (x) => x.nome)) {
    const r = acha(c.nome);
    if (r && !cortes.some((k) => r.ini < k.fim && r.fim > k.ini)) {
      clientes.push(c.cod);
      rotulos.push(`cliente ${c.nome}`);
      cortes.push({ ...r, marca: `CLIENTE${++j}` });
    }
  }
  // O texto normalizado (norm) preserva os índices do original porque só remove acentos combinantes de caracteres já
  // decompostos pelo NFD; por segurança, só trocamos no original se os comprimentos baterem.
  if (alvo.length === texto.length) {
    for (const c of [...cortes].sort((a, b) => b.ini - a.ini))
      texto = texto.slice(0, c.ini) + c.marca + texto.slice(c.fim);
  } else if (cortes.length) {
    texto = alvo;
    for (const c of [...cortes].sort((a, b) => b.ini - a.ini))
      texto = texto.slice(0, c.ini) + c.marca + texto.slice(c.fim);
  }
  return { industrias, clientes, fraseParaEnvio: texto.trim().slice(0, 300), rotulos };
}

/* ── 3. As respostas viram especificação ─────────────────────────────────────────────────────────────────────────── */

export interface RespostaChoice {
  choice?: string;
  confidence?: number;
  /** Probabilidade de cada opção (o Jev devolve): serve para achar a 2ª melhor quando o tipo exige. */
  probabilities?: Record<string, number>;
}
export interface RespostaNoul {
  noul?: number;
}
export type RespostasDoJev = Record<string, RespostaChoice & RespostaNoul>;

export interface ContextoDoDado {
  /** Primeiro e último mês com venda REALIZADA (data <= hoje): venda de data futura não define o mês corrente. */
  min: Ym;
  max: Ym;
  /** Data da última venda realizada (dd/mm/aaaa): o mês corrente pode estar incompleto até ali. */
  ultimoDia?: string;
  /** Vendas com data posterior a hoje (contam no mês em que a data cai). */
  futuros?: Futuros;
  /** De onde o "dados até" foi lido: tabelas de resumo (último refresh) ou a view. Ausente em memória. */
  fonteDosDados?: "resumo" | "view";
  /** Último refresh dos resumos (ISO UTC), quando o servidor consegue ler o carimbo. Ausente = não mostrar nada. */
  atualizadoEm?: string;
  /** Minutos desde `atualizadoEm` no momento em que o contexto foi lido. */
  idadeMin?: number;
}
export interface Interpretacao {
  /** Quando preenchido, o pedido NÃO é uma consulta ao que já aconteceu: nada deve ser aplicado aos seletores. */
  recusa?: string;
  spec: ChartSpec;
  /** O que foi entendido, em português, para mostrar ao usuário. */
  entendi: string[];
  /** O que o modelo não soube dizer ou que foi descartado: sempre escrito, nunca calado. */
  duvidas: string[];
  /** O usuário DISSE o período (vence o do filtro global); senão `spec.filtros.de/ate` é só o padrão do BI. */
  periodoFalado: boolean;
}

const ehTipo = (x: unknown): x is ChartKind => typeof x === "string" && x in ROTULO_TIPO;
const ehDim = (x: unknown): x is DimId => typeof x === "string" && x in DIMENSOES;
const ehMedida = (x: unknown): x is MeasureId => typeof x === "string" && x in MEDIDAS;
const ehPeriodo = (x: unknown): x is PeriodoId => typeof x === "string" && x in PERIODOS_TXT;
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);

/** Lê uma escolha; abaixo do limiar de confiança conta como "sem resposta" (e vira dúvida escrita). */
function escolha<T>(
  r: RespostaChoice | undefined,
  ok: (x: unknown) => x is T,
): { valor: T | null; conf: number; prob: Record<string, number> } {
  const conf = num(r?.confidence);
  const prob = r?.probabilities && typeof r.probabilities === "object" ? r.probabilities : {};
  return r && ok(r.choice) ? { valor: r.choice, conf, prob } : { valor: null, conf, prob };
}

const DIM_ROTULO = (d: DimId) => DIMENSOES[d].rotulo.toLowerCase();

export function especDasRespostas(
  r: RespostasDoJev,
  ent: Pick<Entidades, "industrias" | "clientes"> & { fraseParaEnvio?: string },
  ctx: ContextoDoDado,
  /** `periodoGlobal`: rótulo do período do filtro global, quando ele existe (ocupa o lugar do padrão no "Entendi"). */
  opc: { periodoGlobal?: string } = {},
): Interpretacao {
  const entendi: string[] = [];
  const duvidas: string[] = [];

  if (num(r["fora_do_escopo"]?.noul) >= LIMIAR_FORA) {
    return {
      recusa:
        "Isso o BI ainda não faz: ele mostra o que já aconteceu nas vendas, não prevê o futuro nem recomenda o que fazer. Posso montar o histórico para você analisar: diga o que quer ver, por exemplo, vendas por mês ou por indústria.",
      spec: { kind: "bar", dims: [], measures: ["faturamento"], filtros: {} },
      entendi: [],
      duvidas: [],
      periodoFalado: false,
    };
  }

  const t = escolha(r["tipo"], ehTipo);
  const m = escolha(r["medida"], ehMedida);
  const e = escolha(r["eixo"], (x): x is DimId | "nenhuma" => x === "nenhuma" || ehDim(x));
  const c = escolha(r["camada"], (x): x is DimId | "nenhuma" => x === "nenhuma" || ehDim(x));
  const p = escolha(r["periodo"], ehPeriodo);
  const q = escolha(
    r["quantos"],
    (x): x is keyof typeof TOPS_TXT => typeof x === "string" && x in TOPS_TXT,
  );

  const firme = <T>(x: { valor: T | null; conf: number }, nome: string): T | null => {
    if (x.valor === null) {
      duvidas.push(`Não entendi ${nome}.`);
      return null;
    }
    if (x.conf < LIMIAR_CHOICE) {
      duvidas.push(`Não tenho certeza ${nome} (${Math.round(x.conf * 100)}% de confiança).`);
      return null;
    }
    return x.valor;
  };

  let tipo: ChartKind = firme(t, "do tipo de gráfico") ?? "bar";
  const medida = ((): MeasureId => {
    if (m.valor !== null && m.conf >= LIMIAR_CHOICE) return m.valor;
    const duas = Object.entries(m.prob)
      .filter(([k]) => ehMedida(k))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([k]) => MEDIDAS[k as MeasureId].rotulo.toLowerCase());
    duvidas.push(
      duas.length === 2
        ? `Não sei se você quer ${duas[0]} ou ${duas[1]} (${Math.round(m.conf * 100)}% de certeza); usei faturamento.`
        : "Não entendi a medida; usei faturamento.",
    );
    return "faturamento";
  })();
  const eixoBruto = e.valor === "nenhuma" ? "nenhuma" : firme(e, "da dimensão principal");
  // "Sem segunda dimensão" é o padrão: dúvida sobre ela só importa quando ela existe.
  let camadaBruta: DimId | "nenhuma" | null = c.valor === "nenhuma" ? "nenhuma" : null;
  if (c.valor && c.valor !== "nenhuma") {
    // Mesma dimensão do eixo, ou outra de tempo com o tempo já no eixo: não há o que separar, então não é dúvida.
    const repete =
      c.valor === eixoBruto ||
      (eixoBruto != null &&
        eixoBruto !== "nenhuma" &&
        DIMENSOES[eixoBruto].tempo &&
        DIMENSOES[c.valor].tempo);
    if (c.conf >= LIMIAR_CHOICE) camadaBruta = c.valor;
    else if (!repete)
      duvidas.push(
        `Não tenho certeza se você quer separar também por ${DIM_ROTULO(c.valor)} (${Math.round(c.conf * 100)}%): deixei de fora.`,
      );
  }
  const eixoDim = eixoBruto && eixoBruto !== "nenhuma" ? eixoBruto : null;
  const eixoEhTempo = eixoDim ? DIMENSOES[eixoDim].tempo : false;

  // Tempo no eixo e outra dimensão de tempo como "camada" (ex.: "ano" por causa de "ano anterior"): o tempo já está no
  // eixo e a comparação com o ano anterior é outra coisa. Descarta e avisa.
  if (camadaBruta && camadaBruta !== "nenhuma" && eixoEhTempo && DIMENSOES[camadaBruta].tempo) {
    duvidas.push(
      `Ignorei ${DIM_ROTULO(camadaBruta)} como segunda dimensão: o tempo já está no eixo.`,
    );
    camadaBruta = "nenhuma";
  }

  // Mapa de calor e empilhado EXIGEM duas dimensões diferentes. Se faltou, procura a melhor alternativa pelas
  // probabilidades que o Jev devolveu (a escolha direta, mesmo fraca, entra na disputa) e avisa para conferir.
  if (
    (tipo === "heatmap" || tipo === "stacked") &&
    eixoDim &&
    (!camadaBruta || camadaBruta === "nenhuma" || camadaBruta === eixoDim)
  ) {
    const candidatos: Array<[string, number]> = Object.entries(c.prob);
    if (c.valor && c.valor !== "nenhuma") candidatos.push([c.valor, c.conf]);
    const melhor = candidatos
      .filter(
        ([k, v]) =>
          ehDim(k) && k !== eixoDim && !(eixoEhTempo && DIMENSOES[k].tempo) && v >= LIMIAR_EXIGIDA,
      )
      .sort((a, b) => b[1] - a[1])[0];
    if (melhor) {
      camadaBruta = melhor[0] as DimId;
      duvidas.push(
        `Usei ${DIM_ROTULO(camadaBruta)} como segunda dimensão, mas não tenho certeza (${Math.round(melhor[1] * 100)}%): confira.`,
      );
    }
  }
  const dims: DimId[] = [];
  if (eixoBruto && eixoBruto !== "nenhuma") dims.push(eixoBruto);
  if (camadaBruta && camadaBruta !== "nenhuma" && camadaBruta !== eixoBruto) dims.push(camadaBruta);
  // A dimensão de TEMPO vai sempre primeiro (é o eixo); o resto fica na ordem dita.
  dims.sort((a, b) => Number(DIMENSOES[b].tempo) - Number(DIMENSOES[a].tempo));
  if (!dims.length && !["kpi", "table"].includes(tipo)) {
    dims.push("mes");
    duvidas.push("Não encontrei por quê abrir os números; usei mês a mês.");
  }

  // Indicador (um número só) não tem dimensão. Se o Jev apontou as duas coisas, decide pelo que o pedido diz:
  //  · só tempo na dimensão ("quantos pedidos no ANO passado"): a palavra do período vazou para o eixo, o indicador vence;
  //  · uma categoria ("ticket médio POR CLIENTE"): o "por" é explícito, a dimensão vence e vira ranking.
  if (tipo === "kpi" && dims.length) {
    if (dims.every((d) => DIMENSOES[d].tempo)) {
      duvidas.push("Indicador mostra um total só: deixei o tempo de fora e usei o período.");
      dims.length = 0;
    } else {
      const categoria = dims.find((d) => !DIMENSOES[d].tempo)!;
      dims.length = 0;
      dims.push(categoria);
      tipo = "hbar";
      duvidas.push(`Indicador não abre por ${DIM_ROTULO(categoria)}: mostrei como ranking.`);
    }
  }

  // Ranking de um item só: o pedido fixa UMA indústria (ou UM cliente) e o Jev abriu justamente por ela — a "lista" teria
  // uma barra. Tira a dimensão (a resposta vira o indicador do recorte) e escreve a dúvida.
  const unica: Array<[DimId, boolean, string]> = [
    [
      "industria",
      ent.industrias.length === 1,
      "Você falou de uma indústria só; mostrei o total dela.",
    ],
    ["cliente", ent.clientes.length === 1, "Você falou de um cliente só; mostrei o total dele."],
  ];
  for (const [dim, fixa, aviso] of unica) {
    if (!fixa || !dims.includes(dim)) continue;
    dims.splice(dims.indexOf(dim), 1);
    duvidas.push(aviso);
  }
  if (!dims.length && !["kpi", "table"].includes(tipo)) tipo = "kpi";
  else if ((tipo === "heatmap" || tipo === "stacked") && dims.length < 2) tipo = "bar";

  // Período, sempre relativo ao dado. PADRÃO (Hamilton, 21/10/2026): o MÊS CORRENTE.
  // Única exceção: gráfico com o TEMPO no eixo (evolução, comparação mês a mês) — um mês só não desenha tendência.
  const ano = ymY(ctx.max);
  const periodo = firme(p, "do período") ?? "nao_informado";
  const periodoFalado = periodo !== "nao_informado";
  // Sem período falado, o período do filtro global (se houver) ocupa o lugar do padrão: o servidor faz a troca.
  const usaGlobal = !!opc.periodoGlobal && !periodoFalado;
  const temTempo = dims.some((d) => DIMENSOES[d].tempo);
  let de: Ym;
  let ate: Ym = ctx.max;
  let ehMesCorrente = false;
  switch (periodo) {
    case "mes_atual":
      de = ctx.max;
      ehMesCorrente = true;
      break;
    case "mes_passado":
      de = ctx.max - 1;
      ate = ctx.max - 1;
      break;
    case "ultimos_3":
      de = ctx.max - 2;
      break;
    case "ultimos_6":
      de = ctx.max - 5;
      break;
    case "ultimos_12":
      de = ctx.max - 11;
      break;
    case "ano_atual":
      de = ym(ano, 1);
      break;
    case "ano_passado":
      de = ym(ano - 1, 1);
      ate = ym(ano - 1, 12);
      break;
    case "todo":
      de = ctx.min;
      break;
    default:
      if (temTempo) {
        de = ctx.max - 11;
      } else {
        de = ctx.max;
        ehMesCorrente = true;
      }
  }
  de = Math.max(de, ctx.min);
  if (usaGlobal) ehMesCorrente = false;

  let top: number | undefined;
  const quantos = firme(q, "de quantos itens mostrar");
  if (quantos && quantos !== "nao_informado") top = Number(quantos.replace("top_", ""));

  let comparar: "ano_anterior" | undefined;
  const cmp = num(r["comparar"]?.noul);
  if (cmp >= LIMIAR_NOUL) {
    if ((tipo === "line" || tipo === "bar") && dims.length === 1 && dims[0] === "mes")
      comparar = "ano_anterior";
    else
      duvidas.push(
        "Você pediu comparação com o ano anterior, mas ela só vale para Linha ou Barras por mês; deixei de fora.",
      );
  }

  // "da indústria" sem dizer qual: não adivinha — mostra de todas e manda escolher.
  if (
    !ent.industrias.length &&
    ent.fraseParaEnvio &&
    /\b(da|de|na|das|do|dos|nas)\s+industrias?\b/.test(norm(ent.fraseParaEnvio))
  )
    duvidas.push(
      "Você falou de uma indústria, mas não disse qual: mostrei de todas. Escolha em “Só da indústria” para filtrar.",
    );

  const filtros: ChartSpec["filtros"] = { de, ate };
  if (ent.industrias.length) filtros.industria = ent.industrias;
  if (ent.clientes.length) filtros.cliente = ent.clientes;

  entendi.push(ROTULO_TIPO[tipo]);
  entendi.push(MEDIDAS[medida].rotulo.toLowerCase());
  if (dims.length) entendi.push(`por ${dims.map(DIM_ROTULO).join(" e ")}`);
  const mesRotulo = monthLabel(ctx.max);
  entendi.push(
    usaGlobal
      ? `o período do filtro global, ${opc.periodoGlobal} (você não disse o período)`
      : periodo === "nao_informado"
        ? ehMesCorrente
          ? `o mês corrente, ${mesRotulo} (você não disse o período)`
          : "últimos 12 meses (você não disse o período; uma evolução precisa de vários meses)"
        : periodo === "mes_atual"
          ? `o mês corrente, ${mesRotulo}`
          : periodo === "mes_passado"
            ? `o mês passado, ${monthLabel(ctx.max - 1)}`
            : PERIODOS_TXT[periodo].replace(/\.$/, "").toLowerCase(),
  );
  if (ehMesCorrente && ctx.ultimoDia)
    duvidas.push(`Dados até ${ctx.ultimoDia}: o mês corrente pode estar incompleto.`);
  if (ent.industrias.length) entendi.push(`só da indústria ${ent.industrias.join(", ")}`);
  if (ent.clientes.length) entendi.push(`só de ${ent.clientes.length} cliente(s) citado(s)`);
  if (top) entendi.push(`os ${top} maiores`);
  if (comparar) entendi.push("contra o ano anterior");

  const spec: ChartSpec = {
    kind: tipo,
    dims,
    measures: [medida],
    filtros,
    ...(top ? { top } : {}),
    ...(comparar ? { comparar } : {}),
  };
  // Dispersão pede 2 medidas: o Jev escolhe uma só; completa com pedidos (e avisa).
  if (tipo === "scatter" && spec.measures.length === 1) {
    spec.measures = [medida, medida === "pedidos" ? "faturamento" : "pedidos"];
    duvidas.push(
      "Dispersão compara duas medidas; completei com " +
        MEDIDAS[spec.measures[1]!].rotulo.toLowerCase() +
        ".",
    );
  }
  return { spec, entendi, duvidas, periodoFalado };
}
