export type Camada = "FATO" | "ESPECIALISTA" | "BATEDOR" | "ESCALA";
export type Fmt = "brl" | "num" | "pct" | "idx";
export type Tone = "cyan" | "teal" | "amber" | "ok" | "violet" | "orange" | "danger" | "muted";
/** Faixa de cor junto do número de um KPI (contrato em `rotinas/faixas.ts`; a casca só desenha). */
export interface FaixaDoKpi {
  cor: "verde" | "ambar" | "vermelho" | "neutro";
  /** "Âmbar abaixo de 100% · vermelho abaixo de 80%". */
  texto: string;
  /** Corte ainda não confirmado (histórico curto ou corte provisório): o selo "provisória" aparece. */
  provisoria: boolean;
  /** Como ler a cor, em linguagem de produto (vai ao ⓘ e ao tooltip). Nada de decisão interna nem calibração. */
  detalhe: string;
  /** Justificativa interna + calibração com os fechamentos reais. DIAGNÓSTICO: não é renderizado ao usuário. */
  diagnostico?: string;
}
export interface Series {
  key: string;
  name: string;
  tone: Tone;
  dashed?: boolean;
}

/** Campo do filtro global que o clique num item do gráfico liga. */
export type DimFiltravel = "industria" | "cliente" | "vendedor" | "uf";
/**
 * Gráfico em que o clique no item FILTRA (barra/ranking/rosca/curva). `chaves` tem um valor por item de `data`, na mesma
 * ordem: o ID do filtro (indústria/cliente/vendedor: número; UF: sigla) ou `null` quando o item não pode filtrar —
 * `semChave[i]` diz por quê (agrega 2+ cadastros, sem cadastro, "Outros").
 */
export interface Interativo {
  filtraPor: DimFiltravel;
  chaves: Array<number | string | null>;
  semChave?: Record<number, string>;
}

export type Widget =
  | {
      kind: "table";
      title: string;
      cols: { label: string; num?: boolean }[];
      rows: (string | { v: string; tone?: Tone })[][];
      total?: string[];
      footnote?: string;
      wide?: boolean;
    }
  | {
      kind: "line";
      title: string;
      data: Record<string, number | string | null>[];
      series: Series[];
      fmt: Fmt;
      area?: boolean;
      refY?: number;
      /**
       * Série TEMPORAL de uma medida só (a 1ª série do gráfico): passo do eixo. Presente = a UI mostra Piso/Teto/Amplitude
       * (e, se `aditiva`, o total e a média do período). Medida que não soma (ticket, pedidos) nunca ganha total.
       */
      passo?: "mês" | "trimestre" | "ano";
      aditiva?: boolean;
      /** Total do recorte como veio da consulta (não a soma dos pontos já arredondados). Só para medida que soma. */
      totalRecorte?: number;
    }
  | {
      kind: "bar";
      title: string;
      data: Record<string, number | string>[];
      series: Series[];
      fmt: Fmt;
      horizontal?: boolean;
      signed?: boolean;
      /** Camadas empilhadas (só para medida que soma). */
      stacked?: boolean;
      /** Rótulos (`label`) das barras desenhadas em cinza neutro (ex.: "Sem carteira"): não são categoria do recorte. */
      neutros?: string[];
      wide?: boolean;
      /** Total do recorte (de todas as categorias, inclusive as cortadas) e o plural da dimensão: base da "leitura dos números". */
      total?: number;
      /** `false` = a medida NÃO soma sobre o conjunto (ticket, distintos): sem "% do total". Ausente = comportamento histórico. */
      aditiva?: boolean;
      itens?: string;
      interativo?: Interativo;
    }
  | {
      kind: "kpi";
      title: string;
      value: string;
      delta?: number | null;
      deltaLabel?: string;
      sub?: string;
      /** Número por trás do `value` e da base de comparação: dão os mini-cartões "Média anterior" e "Variação". */
      medida?: string;
      fmt?: Fmt;
      valorNum?: number;
      anterior?: number;
      /** Quando a base é só um período: "6 meses anteriores (Ago/2025 – Jan/2026)". */
      refRotulo?: string;
      /** "Faturamento ÷ 88 pedidos" — só quando a medida é a razão de duas outras. */
      formula?: string;
      /**
       * Faixa verde/âmbar/vermelho junto do número (só indicador com direção própria: meta e variação). Com `delta`, a faixa
       * julga a VARIAÇÃO; sem `delta`, julga o próprio `value`.
       */
      faixa?: FaixaDoKpi;
    }
  | {
      kind: "kpis";
      title: string;
      items: { label: string; value: string; sub?: string; tone: Tone }[];
    }
  | {
      kind: "donut";
      title: string;
      data: { name: string; value: number }[];
      fmt?: Fmt;
      itens?: string;
      interativo?: Interativo;
    }
  | {
      kind: "pareto";
      title: string;
      data: { name: string; value: number; cum: number; cls: string }[];
      fmt?: Fmt;
      itens?: string;
      total?: number;
      interativo?: Interativo;
    }
  | {
      kind: "scatter";
      title: string;
      data: { name: string; x: number; y: number }[];
      xLabel: string;
      yLabel: string;
    }
  | {
      kind: "heatmap";
      title: string;
      rows: string[];
      cols: string[];
      values: number[][];
      wide?: boolean;
      /** Unidade do tooltip da célula (padrão: número). */
      fmt?: Fmt;
      /** "linha" = a intensidade de cada linha é relativa ao PRÓPRIO maior valor (sazonalidade); padrão = maior da matriz. */
      escala?: "linha" | "global";
      /** Falso = a célula é só cor (o valor mora no tooltip). Padrão: mostra o número. */
      valorNaCelula?: boolean;
      /** Como ler a cor, escrito ("mais escuro = mais vendas na indústria naquele mês"). */
      legenda?: string;
    }
  | {
      /** Ranking de variação (F8a): barra divergente por item + participação atual × base em p.p. Só desenha; o cálculo é de `rotinas/movimento.ts`. */
      kind: "movimento";
      title: string;
      linhas: Array<{
        nome: string;
        /** Variação % sobre a base; null = sem base de comparação (nada de percentual inventado). */
        variacao: number | null;
        tom: Tone;
        /** Participação atual (% do total) e na base; `mix` = diferença em p.p. (null sem base). */
        participacao: number;
        participacaoBase: number | null;
        mix: number | null;
      }>;
      legenda: string;
    }
  | {
      /** Ponte em cascata (waterfall) da variação por indústria: base → um delta por indústria → atual. Só desenha; o cálculo é de `rotinas/ponte.ts`. */
      kind: "waterfall";
      title: string;
      passos: Array<{
        /** Nome exibido ("Base: mesmos dias do ano anterior", "IMA (inativa)", "Outras (3 indústrias)", "Atual"). */
        rotulo: string;
        tipo: "base" | "delta" | "atual";
        /** O total (base/atual) ou o delta (atual − base) da indústria, na unidade do `fmt` (R$ quando ausente). */
        valor: number;
        tom: Tone;
        /** Parte do delta TOTAL (%) e participação da indústria na base (%); null quando não existem. */
        pctDoDelta: number | null;
        partBase: number | null;
        /** Nota do tooltip ("nova no recorte"). */
        nota?: string;
      }>;
      legenda: string;
      interativo?: Interativo;
      /** Unidade dos valores dos passos: ausente = R$ (brl); "num" = peças ou pedidos (inteiro, sem moeda). */
      fmt?: Fmt;
    }
  | { kind: "gauges"; title: string; items: { label: string; pct: number; sub: string }[] }
  | { kind: "radar"; title: string; data: { label: string; value: number }[] }
  | {
      kind: "list";
      title: string;
      items: { title: string; sub: string; right?: string; tone: Tone }[];
      badge?: string;
    }
  | {
      kind: "decision";
      title: string;
      text: string;
      items: { label: string; value: string; sub?: string }[];
      button: string;
    }
  | { kind: "rule"; title: string; id: string; text: string }
  | {
      kind: "summary";
      title: string;
      lines: { label: string; value: string }[];
      bullets: string[];
    }
  | {
      kind: "clientes_sem_comprar";
      title: string;
      itens: Array<{
        cliente_id: number;
        cliente: string;
        dias_sem_comprar: number;
        ultima_compra: string;
        valor_12m: number;
        /** Telefone normalizado (dígitos com 55) do botão Ligar (cli_fone1); null/ausente = sem número válido. */
        ligar?: string | null;
        /** Telefone normalizado (dígitos com 55) do botão WhatsApp (cli_fone3); null/ausente = sem número válido. */
        whats?: string | null;
      }>;
      totalClientes: number;
      valorTotal12m: number;
      /** "indisponivel" = o tenant não tem a view de contato (ou sem acesso): botões escondidos. Ausente = não lido. */
      contato?: "ok" | "indisponivel";
    };

/** Lentes do motor de descobertas (o que o representante não está vendo). Cada uma é um detector determinístico sobre a view de vendas. */
export type LenteId =
  | "comparacao_justa"
  | "quem_explica"
  | "dependencia"
  | "encolhendo_em_silencio"
  | "largou_marcas"
  | "relogio_de_recompra"
  | "oportunidade"
  | "conquista"
  | "qualidade_do_dado";

/** Uma descoberta relacionada ao pedido: SEMPRE com números, evidência e (quando cabe) a ação seguinte. Nunca uma causa inventada. */
export interface Descoberta {
  id: string;
  lente: LenteId;
  /** 0..1: surpresa × dinheiro × urgência × ligação com o pedido. Ordena a curadoria. */
  peso: number;
  tom: "alerta" | "info" | "celebra";
  /** Frase curta que já entrega o achado, só com números do resultado ("A IMA vendeu 4,4% menos que no mesmo período (28 × 28 dias)"). */
  titulo: string;
  /** Cartão(ões) de apoio (tabela/gráfico por trás). */
  widgets: Widget[];
  /** Frases da "leitura dos números" (derivadas só do resultado). */
  leitura: string[];
  /** "Fonte: banco do RepOne • período • filtros". */
  evidencia: string;
  /** O que fazer a seguir: abrir outro gráfico (a ChartSpec já validada) ou refinar a pergunta. */
  acao?: { rotulo: string; spec: import("../chart/spec").ChartSpec };
  /** O que a lente fez com o filtro global (pergunta livre): ancorada ao recorte ou de janela fixa, com o selo escrito. */
  aplicacao?: import("../rotinas/tipos").AplicacaoDoCartao;
}

export interface Resposta {
  camada: Camada;
  confianca: "alta" | "média" | "baixa";
  texto: string;
  analise?: string;
  widgets: Widget[];
  uses: { sistema: boolean; externa: boolean; inferencia: boolean };
  footnote?: string;
  externo?: boolean;
  limites?: string[];
  scriptTurno?: number;
  /** Conversa em português (modo real): o que o pipeline entendeu e o que ficou em dúvida, sempre escrito. */
  entendi?: string[];
  duvidas?: string[];
  /** A especificação que originou a resposta (modo real): é o FOCO do pedido para o motor de descobertas. */
  spec?: import("../chart/spec").ChartSpec;
  /** Descobertas relacionadas ao pedido, já curadas e ordenadas (modo real). O 1º cartão é o principal; estas são os complementares. */
  descobertas?: Descoberta[];
  /** Descobertas que não couberam nos cartões complementares (modo real): a casca as oferece recolhidas, em "Explorar dados relacionados". */
  explorar?: Descoberta[];
  /** A resposta está numa aba fixa: a casca troca para ela (se a aba estiver inativa, mostra a recusa com o motivo da aba). */
  abrirAba?: "metas";
  /** Resposta que NÃO traz número: o BI não responde isso (limite de dados ou de escopo), não é erro de sistema. */
  recusa?: boolean;
  /** O filtro global em vigor quando a pergunta foi respondida (a resposta guardada reabre com o filtro dela). */
  filtro?: import("../filtros/tipos").FiltroGlobal;
  /** O que a resposta fez com o filtro global (aplicou, ignorou, por quê). Ausente = nenhum filtro global. */
  aplicacao?: import("../filtros/pergunta").AplicacaoDaPergunta;
  /** A especificação EFETIVA: a do pedido já com o filtro global fundido. É a que "Fixar" guarda. */
  especEfetiva?: import("../chart/spec").ChartSpec;
}
export interface Ctx {
  cli: number;
  a: number;
  b: number;
}
