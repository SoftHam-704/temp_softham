/**
 * A camada que traduz o contrato do motor (Rotina / Cartao / Resposta) em props da casca Canvas.
 * PURA: sem React, sem rede, sem relógio — por isso se testa sozinha (`mapeamento.test.ts`).
 * A casca desenha o que esta camada entrega; nada aqui calcula número de negócio.
 */
import type { Resposta, Widget } from "../engine/types";
import type { Cartao, ResumoDaAba } from "../rotinas/tipos";
import type { ChartSpec } from "../chart/spec";
import type { FiltroGlobal } from "../filtros/tipos";
import type { EstadoTela } from "./apresentacao";

/* ───────────────────────────── Abas ───────────────────────────────────── */

export interface AbaView {
  id: string;
  rotulo: string;
  ativa: boolean;
  /** Só quando `ativa` é falso: vai para o tooltip do cadeado. */
  motivo?: string;
  /** A métrica viva do botão ("Faturamento 12m" · "R$ 75,2 mi"). */
  metrica?: { rotulo: string; valor: string };
}

export const abasDoResumo = (resumo: ResumoDaAba[]): AbaView[] =>
  resumo.map((a) => ({
    id: a.id,
    rotulo: a.titulo,
    ativa: a.ativa,
    ...(a.ativa ? {} : { motivo: a.motivo ?? "indisponível" }),
    ...(a.metrica ? { metrica: a.metrica } : {}),
  }));

/** A aba que abre sozinha: a primeira ligada (a ordem é a do motor). */
export const primeiraAbaAtiva = (abas: AbaView[]): string | null =>
  abas.find((a) => a.ativa)?.id ?? null;

/* ───────────────────────────── Grade ──────────────────────────────────── */

/** `tamanho` do cartão → colunas da grade de 12: kpi 3, médio 6, grande 12. */
export const COLUNAS: Record<Cartao["tamanho"], number> = { kpi: 3, medio: 6, grande: 12 };

export const colunasDoCartao = (c: Pick<Cartao, "tamanho">): number => COLUNAS[c.tamanho] ?? 6;

/**
 * Colunas de uma fila de `n` indicadores consecutivos. Até 4 cabem na dica do contrato (3 cada); acima disso a fila se
 * divide em linhas de tamanho parecido (maiores primeiro) e cada linha ocupa as 12 colunas por igual: 5 → 3+2 (4,4,4,6,6).
 */
export function distribuirKpis(n: number): number[] {
  if (n <= 0) return [];
  if (n <= 4) return Array<number>(n).fill(COLUNAS.kpi);
  const linhas = Math.ceil(n / 4);
  const base = Math.floor(n / linhas);
  const extras = n % linhas;
  const spans: number[] = [];
  for (let l = 0; l < linhas; l++) {
    const qtd = base + (l < extras ? 1 : 0);
    spans.push(...Array<number>(qtd).fill(12 / qtd));
  }
  return spans;
}

/** Colunas de cada cartão da aba, na ordem: filas de indicadores consecutivos fluem por igual; o resto segue o `tamanho`. */
export function colunasDosCartoes(cartoes: Pick<Cartao, "tamanho" | "colunas">[]): number[] {
  const out: number[] = [];
  let i = 0;
  // Indicador que pede colunas próprias sai da fila e ocupa o que pediu (1 a 12).
  const comColunas = (c: Pick<Cartao, "tamanho" | "colunas">) =>
    c.colunas != null && c.colunas >= 1 && c.colunas <= 12;
  while (i < cartoes.length) {
    if (cartoes[i]!.tamanho !== "kpi" || comColunas(cartoes[i]!)) {
      out.push(comColunas(cartoes[i]!) ? cartoes[i]!.colunas! : colunasDoCartao(cartoes[i]!));
      i++;
      continue;
    }
    let fim = i;
    while (fim < cartoes.length && cartoes[fim]!.tamanho === "kpi" && !comColunas(cartoes[fim]!))
      fim++;
    out.push(...distribuirKpis(fim - i));
    i = fim;
  }
  return out;
}

/**
 * Gráficos precisam de uma altura DEFINIDA (o Recharts mede o contêiner): cada tipo tem a sua. O resto (tabela, ranking,
 * lista, indicadores…) cresce com o conteúdo e, passando do teto, rola por dentro (sem trilho). O cartão nunca tem altura
 * fixa: ele é o que cabe, e os cartões da mesma linha da grade se igualam pelo próprio grid.
 */
const ALTURA_DO_GRAFICO: Partial<Record<Widget["kind"], number>> = {
  line: 224,
  bar: 224,
  donut: 196,
  pareto: 252,
  scatter: 224,
  radar: 224,
};

/** Teto do corpo que cresce com o conteúdo (acima disso rola por dentro). */
export const TETO_DO_CORPO = 300;

export interface CorpoDoWidget {
  /** Altura fixa (gráfico). */
  altura?: number;
  /** Teto de crescimento (tabela, ranking, lista…). */
  teto?: number;
}

export function corpoDoWidget(w: Widget | undefined): CorpoDoWidget {
  if (!w) return { teto: TETO_DO_CORPO };
  // Ranking horizontal de uma série é HTML (uma linha por item): cresce com o conteúdo.
  if (w.kind === "bar" && w.horizontal && w.series.length === 1) return { teto: TETO_DO_CORPO };
  const altura = ALTURA_DO_GRAFICO[w.kind];
  return altura ? { altura } : { teto: TETO_DO_CORPO };
}

/* ───────────────────────────── Avisos ─────────────────────────────────── */

export interface AvisosView {
  /** Limites do dado: "Dados até…", "Inclui R$ … com data posterior a hoje…", promotores fora, cortes. */
  dado: string[];
  /** O que o pipeline entendeu e as dúvidas de interpretação. */
  pedido: Array<{ tipo: "entendi" | "duvida"; texto: string }>;
}

const SEM_AVISOS: AvisosView = { dado: [], pedido: [] };
const unicos = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

/**
 * Os avisos de uma resposta, na ordem em que o motor os escreveu. O "Dados até …" que o pipeline põe entre as dúvidas é
 * um aviso de DADO, não de interpretação: vai para o grupo do dado. "Entendi: …" junta os fragmentos do pipeline.
 */
export function avisosDaResposta(
  r: Pick<Resposta, "limites" | "entendi" | "duvidas" | "recusa">,
): AvisosView {
  // Na recusa os limites são o corpo da explicação (viram a lista da tela de recusa), não aviso.
  const limites = r.recusa ? [] : (r.limites ?? []);
  const duvidas = r.duvidas ?? [];
  const dadoDasDuvidas = duvidas.filter((d) => d.startsWith("Dados até"));
  const entendi = unicos(r.entendi ?? []);
  return {
    dado: unicos([...limites, ...dadoDasDuvidas]),
    pedido: [
      ...(entendi.length
        ? [{ tipo: "entendi" as const, texto: `Entendi: ${entendi.join(" · ")}.` }]
        : []),
      ...duvidas
        .filter((d) => !d.startsWith("Dados até"))
        .map((texto) => ({ tipo: "duvida" as const, texto })),
    ],
  };
}

/** Os avisos de uma aba: a união (sem repetir) dos avisos dos cartões, na ordem em que aparecem. */
export function avisosDaRotina(cartoes: Pick<Cartao, "avisos">[]): AvisosView {
  const dado = unicos(cartoes.flatMap((c) => c.avisos));
  return dado.length ? { dado, pedido: [] } : SEM_AVISOS;
}

export const temAvisos = (a: AvisosView) => a.dado.length + a.pedido.length > 0;

/** Uma linha de aviso já classificada para a casca. */
export type LinhaDeAviso = { tipo: "dado" | "entendi" | "duvida"; texto: string };

/**
 * Regra EXPLÍCITA dos avisos que MUDAM O NÚMERO ou o recorte (ficam inline, curtos). Cada padrão cobre um texto real escrito
 * por `rotinas/montar.ts`, `chart/run.ts` ou `chart/interpretar.ts`; o que não casa vai para o popover (nada some).
 */
const MUDA_O_NUMERO: RegExp[] = [
  /\bcom data posterior a hoje\b/i, // "Inclui R$ … em N pedido(s) com data posterior a hoje (…)."
  /^O último mês .*(vai só até|é parcial)/i, // mês corrente incompleto nos cartões
  /^Dados até .*: o mês corrente pode estar incompleto/i, // dúvida do pipeline
  /fora do ranking/i, // "Promotores/coringas/vendedores fora do ranking: R$ …"
  /^As janelas de comparação têm \d/i, // dias diferentes entre os períodos
  /\bficaram de fora\b/i, // "N clientes de carteiras que não cumprem metas ficaram de fora das barras"
  /\bficam fora\b/i, // "Metas de … inativa(s) … ficam fora…", "… ficam FORA do atingimento"
  /^Não há vendas no mesmo período/i,
  /^Nenhuma venda neste recorte/i,
  /valores distintos/i, // total do recorte não é a soma das linhas
  /^Não consegui carregar este cartão/i,
];

export const ehAvisoQueMudaONumero = (texto: string): boolean =>
  MUDA_O_NUMERO.some((r) => r.test(texto));

/** "Dados até 22/10/2026." sozinho repete o cabeçalho. */
const SO_DADOS_ATE = /^Dados até \d{2}\/\d{2}\/\d{4}\.?$/;
const PREFIXO_DADOS_ATE = /^Dados até \d{2}\/\d{2}\/\d{4}\.\s+(?=\S)/;

export interface AvisosSeparados {
  /** Faixa fina sob as abas: o que muda o número/recorte + o que o pipeline entendeu e as dúvidas. */
  inline: LinhaDeAviso[];
  /** Popover do cabeçalho: metodologia e legendas de corte. */
  popover: LinhaDeAviso[];
  /** "Dados até dd/mm/aaaa" puro: já está no cabeçalho (único aviso que deixa de ser listado). */
  noCabecalho: LinhaDeAviso[];
}

/** Reposiciona CADA aviso em exatamente um dos três lugares: inline + popover + noCabecalho = todos. */
export function separarAvisos(a: AvisosView): AvisosSeparados {
  const out: AvisosSeparados = { inline: [], popover: [], noCabecalho: [] };
  for (const texto of a.dado) {
    if (SO_DADOS_ATE.test(texto)) {
      out.noCabecalho.push({ tipo: "dado", texto });
      continue;
    }
    // "Dados até X. Só meses fechados…": a data já está no cabeçalho; o resto é metodologia.
    const resto = texto.replace(PREFIXO_DADOS_ATE, "");
    const linha: LinhaDeAviso = { tipo: "dado", texto: resto };
    (ehAvisoQueMudaONumero(resto) ? out.inline : out.popover).push(linha);
  }
  out.inline.push(...a.pedido);
  return out;
}

/* ───────────────────────────── Resposta ───────────────────────────────── */

/** Título do cartão principal: a frase do motor ("Faturamento por indústria — Out/2026."), sem o ponto final. */
export const tituloDaResposta = (r: Pick<Resposta, "texto">): string =>
  r.texto.trim().replace(/\.$/, "");

/**
 * Os indicadores (kpi) vão em fila no topo do cartão; o resto são visões do mesmo dado (gráfico, tabela). Quando o pedido
 * só devolveu indicadores + a tabela por trás (sem gráfico), a tabela vira uma visão alternativa dos indicadores.
 */
export function partesDaResposta(widgets: Widget[]): {
  kpis: Widget[];
  visoes: Widget[];
  soIndicadores: boolean;
} {
  const kpis = widgets.filter((w) => w.kind === "kpi");
  const visoes = widgets.filter((w) => w.kind !== "kpi");
  return {
    kpis,
    visoes,
    soIndicadores: kpis.length > 0 && visoes.every((w) => w.kind === "table"),
  };
}

/** Rótulo da visão no seletor "Gráfico | Tabela". */
export const rotuloDaVisao = (w: Widget, soIndicadores = false): string =>
  w.kind === "table" ? "Tabela" : soIndicadores ? "Indicadores" : "Gráfico";

/** "Fonte: …" sem repetir o prefixo quando o motor já o escreveu. */
export const fonteComPrefixo = (evidencia: string): string => evidencia.replace(/^Fonte:\s*/i, "");

/** "Pedir variação": a frase que preenche a barra, sem repetir o recorte do título. */
export function fraseDeVariacao(assunto: string): string {
  const limpo = assunto
    .replace(/\s*·.*$/, "")
    .replace(/\s*:.*$/, "")
    .replace(/\s*—.*$/, "")
    .replace(/\s+(contra|vs\.?)\s+o\s+ano\s+anterior.*$/i, "")
    .trim();
  if (!limpo) return "";
  return `Qual a variação de ${limpo.charAt(0).toLowerCase()}${limpo.slice(1)} contra o ano anterior?`;
}

/* ───────────────────────────── Histórico ──────────────────────────────── */

/** Uma pergunta da sessão: guarda a própria Resposta e reabre sem nova consulta. */
export interface Entrada {
  id: number;
  pergunta: string;
  /** Especificação direta (ação sugerida, ação de descoberta): roda sem passar pelo Jev. */
  origem?: ChartSpec;
  /** O filtro global em vigor quando a pergunta foi feita: "Tentar de novo" repete a pergunta com ELE. */
  filtro?: FiltroGlobal;
  estado: EstadoTela;
  resposta?: Resposta;
  erro?: string;
  /** Id do gráfico salvo em "Meus gráficos" (quando o usuário fixou esta tela). */
  salvoId?: string;
}

export const MAX_HISTORICO = 30;

const mesmaPergunta = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Entrada nova no topo; repetir a pergunta troca a antiga (a lista não acumula duplicatas). */
export function registrar(lista: Entrada[], nova: Entrada): Entrada[] {
  return [nova, ...lista.filter((e) => !mesmaPergunta(e.pergunta, nova.pergunta))].slice(
    0,
    MAX_HISTORICO,
  );
}

export const concluir = (lista: Entrada[], id: number, resposta: Resposta): Entrada[] =>
  lista.map((e) => {
    if (e.id !== id) return e;
    const { erro: _erro, ...resto } = e;
    return { ...resto, estado: "pronto", resposta };
  });

export const falhar = (lista: Entrada[], id: number, erro: string): Entrada[] =>
  lista.map((e) => {
    if (e.id !== id) return e;
    const { resposta: _resposta, ...resto } = e;
    return { ...resto, estado: "erro", erro };
  });

export const recarregar = (lista: Entrada[], id: number): Entrada[] =>
  lista.map((e) => {
    if (e.id !== id) return e;
    const { erro: _erro, resposta: _resposta, ...resto } = e;
    return { ...resto, estado: "carregando" };
  });

export const marcarSalvo = (lista: Entrada[], id: number, salvoId: string | undefined): Entrada[] =>
  lista.map((e) => {
    if (e.id !== id) return e;
    const { salvoId: _antigo, ...resto } = e;
    return salvoId ? { ...resto, salvoId } : resto;
  });

/** Só dá para guardar em "Meus gráficos" a resposta que nasceu de uma especificação. */
export const specParaFixar = (e: Entrada | undefined): ChartSpec | null =>
  e?.estado === "pronto" && e.resposta?.spec && !e.resposta.recusa
    ? // Com filtro global, o que se guarda é a spec EFETIVA (filtros já fundidos): o gráfico salvo é o que foi visto.
      (e.resposta.especEfetiva ?? e.resposta.spec)
    : null;

/** A resposta usou filtro global (aplicou ao menos um campo): o gráfico fixado carrega o recorte e diz isso. */
const comFiltroGlobal = (e: Entrada) => (e.resposta?.aplicacao?.aplicados.length ?? 0) > 0;
const SUFIXO_COM_FILTRO = " · com filtros globais";

/** Nome sugerido para o gráfico fixado: a frase do motor, curta (e, com filtro global, dizendo que o guarda). */
export const nomeParaFixar = (e: Entrada): string => {
  const base = e.resposta ? tituloDaResposta(e.resposta) : e.pergunta;
  const sufixo = comFiltroGlobal(e) ? SUFIXO_COM_FILTRO : "";
  const max = 70 - sufixo.length;
  return `${base.length > max ? `${base.slice(0, max - 1)}…` : base}${sufixo}`;
};

/** Descrição do gráfico fixado quando ele nasceu de uma resposta com filtro global; senão, nada. */
export const descricaoParaFixar = (e: Entrada): string | undefined => {
  const a = e.resposta?.aplicacao;
  if (!a || !comFiltroGlobal(e)) return undefined;
  return `Guardado com os filtros globais em vigor na pergunta (${a.filtrosTxt}). O recorte fica no gráfico: mudar o filtro global depois não o altera.`;
};

/* ───────────────────────────── Aba indicada ───────────────────────────── */

export type DestinoDaAba =
  { tipo: "abrir"; id: string } | { tipo: "recusa"; resposta: Resposta } | null;

/**
 * O que fazer com uma resposta que aponta para uma aba (`abrirAba`): abrir a aba, ou — se ela estiver inativa — trocar a
 * resposta por uma recusa honesta com o motivo da aba. Sem a lista de abas (resumo ainda não chegou) ou sem `abrirAba`: nada.
 */
export function destinoDaAba(r: Resposta | undefined, abas: AbaView[]): DestinoDaAba {
  if (!r?.abrirAba || r.recusa) return null;
  const aba = abas.find((a) => a.id === r.abrirAba);
  if (!aba) return null;
  if (aba.ativa) return { tipo: "abrir", id: aba.id };
  return {
    tipo: "recusa",
    resposta: {
      camada: "FATO",
      confianca: "baixa",
      texto: `A aba ${aba.rotulo} está indisponível: ${aba.motivo ?? "indisponível"}.`,
      widgets: [],
      uses: { sistema: true, externa: false, inferencia: false },
      limites: ["Isso é um limite dos dados que o BI lê hoje, não um erro."],
      recusa: true,
    },
  };
}

/* ───────────────────────────── Falhas ─────────────────────────────────── */

/** Recusas do orquestrador que NÃO são limite de dado, e sim falha do sistema: viram o estado de erro (com "Tentar de novo"). */
export const MOTIVOS_DE_FALHA = new Set(["falha_do_jev", "falha_na_consulta"]);

/**
 * Avisos que mudam o número e que SÓ este cartão tem na aba. O que se repete em vários cartões aparece UMA vez, no selo ⚠
 * do rodapé (que lista a união de toda a aba); o ⓘ do cartão guarda o que é só dele, para o ponto âmbar apontar o cartão certo.
 */
export function avisosExclusivosDoCartao(
  cartoes: Pick<Cartao, "avisos">[],
  c: Pick<Cartao, "avisos">,
): LinhaDeAviso[] {
  const vezes = new Map<string, number>();
  for (const x of cartoes)
    for (const t of new Set(x.avisos.map((a) => a.trim()).filter(Boolean)))
      vezes.set(t, (vezes.get(t) ?? 0) + 1);
  const proprios = unicos(c.avisos).filter((t) => vezes.get(t) === 1);
  return separarAvisos({ dado: proprios, pedido: [] }).inline;
}
