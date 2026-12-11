/**
 * Tipos LOCAIS do `visual-planner.mjs` — só o que o V2 usa.
 *
 * O `.mjs` ao lado é uma CÓPIA BYTE A BYTE de `dist/visual-planner.js` do pacote
 * `@softham/iris-ui@0.1.0-alpha.39` (SHA-256 do tarball 8fcebd22…f8248; SHA-256 deste arquivo
 * 4e63252a…7826). Um teste (`planoVisualVendor.test.ts`) trava o hash. Por que cópia e não
 * dependência npm: o servidor roda `npm ci` só com package.json + lock (sem a pasta vendor), e o
 * pacote tem peers de React e Framer Motion que o backend não usa — uma dependência `file:` ali
 * derrubaria o deploy no meio do swap. O módulo é puro (5,6 KB, nenhum import).
 *
 * Os tipos abaixo espelham `dist/core/planoVisual.d.ts` do mesmo pacote; o `Environment` e o
 * objeto vivo são declarados de forma mínima porque o V2 monta o seu próprio.
 */
export type ChartKind = "line" | "bar" | "bar-horizontal" | "pie" | "gauge" | "heatmap";
export declare const TIPOS_VISUAIS: readonly ["line", "bar", "bar-horizontal", "pie", "gauge", "heatmap"];
export declare const PAPEIS_VISUAIS: readonly ["principal", "complemento", "proximo_passo"];

export interface EscolhaVisual<T extends string> {
  choice: T;
  confidence: number;
}
export interface DecisaoVisual {
  objectId: string;
  eixo?: "tempo" | "categoria" | "matriz" | "indicador";
  totalCompleto?: boolean;
  pedidoExplicito?: ChartKind;
  grafico?: EscolhaVisual<ChartKind>;
  papel?: EscolhaVisual<(typeof PAPEIS_VISUAIS)[number]>;
}
export interface PlanoVisual {
  version: 1;
  mode: "sombra" | "ativo";
  objetos: DecisaoVisual[];
}
export interface AplicacaoVisual {
  objectId: string;
  original?: ChartKind;
  sugerido?: ChartKind;
  aplicado?: ChartKind;
  origem: "pedido" | "jev" | "fallback";
  motivo: string;
  papel: "legado" | "principal" | "complemento" | "proximo_passo";
}
export interface CandidatoVisual {
  objectId: string;
  finalidade: string;
  forma?: {
    eixo: NonNullable<DecisaoVisual["eixo"]>;
    pontos: number;
    series: number;
    rotulosLongos?: boolean;
    totalCompleto?: boolean;
  };
  pedidoExplicito?: ChartKind;
}

/** Objeto vivo mínimo para o resolver (o V2 monta os seus; o resolver só lê estes campos). */
export interface ObjetoVivoMin {
  id: string;
  kind?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  qualification?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  status?: any;
}
export interface EnvironmentMin {
  objects?: ObjetoVivoMin[];
  visualPlan?: PlanoVisual;
}

export declare function validarPlanoVisual(x: unknown): x is PlanoVisual;
export declare function resolverPlanoVisual(environment: EnvironmentMin): {
  objects: ObjetoVivoMin[];
  recolhidos: ObjetoVivoMin[];
  principalId: string | undefined;
  registros: AplicacaoVisual[];
};
export declare function prepararPerguntasVisuais(
  perguntaMascarada: string,
  candidatos: readonly CandidatoVisual[],
): {
  state: { pergunta: string; blocos: unknown[] };
  questions: Record<string, unknown>;
};
export declare function planoVisualDasRespostas(
  candidatos: readonly CandidatoVisual[],
  answers: unknown,
  mode?: PlanoVisual["mode"],
): PlanoVisual;
