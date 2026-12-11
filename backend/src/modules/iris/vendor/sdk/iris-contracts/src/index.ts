/**
 * Contratos públicos da Plataforma IRIS.
 *
 * Estes tipos não concedem autorização. Identidade, tenant, papel e capability
 * são sempre revalidados pelo Gateway no servidor.
 */

export const IRIS_PROTOCOL_VERSION = "0.3" as const;
export type IrisProtocolVersion = typeof IRIS_PROTOCOL_VERSION;

/** Formatos numéricos aceitos por qualquer série ou escala de gráfico. */
export const IRIS_CHART_VALUE_FORMATS = ["currency_brl", "count", "number", "percent"] as const;
export type IrisChartValueFormat = typeof IRIS_CHART_VALUE_FORMATS[number];

export interface IrisAppIdentity {
  /** Identificador estático e allowlisted pelo produto/Gateway. */
  readonly appId: string;
  /** Rótulo de apresentação; não é usado para autorização. */
  readonly displayName?: string;
}

export interface IrisViewer {
  /** Uso de apresentação no cliente. A autoridade está no Gateway. */
  readonly id: string;
  readonly displayName: string;
  readonly roleLabel?: string;
}

export interface IrisThemeInput {
  /** Variáveis CSS semânticas fornecidas pelo aplicativo anfitrião. */
  readonly variables: Readonly<Record<`--iris-${string}`, string>>;
  readonly colorScheme?: "light" | "dark" | "system";
}

export interface IrisClientPolicy {
  readonly enabled: boolean;
  readonly disabledReason?: string;
  readonly features?: Readonly<Record<string, boolean>>;
}

/** Contexto mínimo, serializável e classificado. Nunca contém token ou dump de estado. */
export interface IrisClientContext {
  readonly surface: string;
  readonly route?: string;
  readonly references?: readonly IrisContextReference[];
}

export interface IrisContextReference {
  readonly kind: string;
  readonly id: string;
  readonly label?: string;
}

export interface IrisSessionRef {
  readonly sessionId: string;
  readonly resumeCursor?: string;
}

export interface IrisTurnInput {
  readonly protocolVersion: IrisProtocolVersion;
  readonly clientRequestId: string;
  readonly session?: IrisSessionRef;
  readonly message: string;
  readonly context?: IrisClientContext;
}

/**
 * Uma consulta escolhida pela cognição para o produto. É fronteira servidor a
 * servidor: `toolId` e `args` nunca vêm do navegador, e `args` jamais carrega
 * tenant, perfil, SQL, schema ou texto livre. Cada produto revalida a chamada
 * contra o próprio catálogo antes de consultar dados.
 */
export interface IrisToolCall {
  readonly toolId: string;
  readonly args: Readonly<Record<string, number>>;
}

/**
 * A resposta de uma tool ao Gateway. E uma fronteira servidor a servidor:
 * `dados` ainda e especifico de cada capability; a proveniencia e a parte
 * comum que torna possivel conferir que a resposta e da tool selecionada.
 *
 * O tenant e resolvido pelo produto a partir do token. Nunca e argumento da
 * tool nem valor que venha do navegador ou do modelo.
 */
export interface IrisToolResult {
  readonly dados: unknown;
  readonly proveniencia: IrisToolResultProveniencia;
}

export interface IrisToolResultProveniencia {
  /** Deve ser exatamente o `toolId` que o Gateway selecionou. */
  readonly capability: string;
  /** Tenant autenticado e afirmado pelo produto. */
  readonly tenant: string;
  /** Parametros efetivamente aplicados, inclusive defaults de negocio. */
  readonly parametros: Readonly<Record<string, number>>;
  /** Carimbo de observacao feito pelo produto. */
  readonly medido_em: string;
}

export type IrisMode = "fact" | "expert" | "scout" | "escalation";
export type IrisStatus =
  | "processing"
  | "streaming"
  | "waiting_confirmation"
  | "completed"
  | "cancelled";

export type IrisProvenance =
  | IrisSystemFactProvenance
  | IrisExternalSourceProvenance
  | IrisInferenceProvenance
  | IrisLimitationProvenance;

export interface IrisSystemFactProvenance {
  readonly kind: "system_fact";
  readonly label: string;
  readonly scope: string;
  readonly observedAt: string;
  readonly metricVersion?: string;
  readonly snapshotId?: string;
  readonly toolName: string;
  /** Liga um bloco factual visual à fonte exata deste turno. */
  readonly sourceId?: string;
}

export interface IrisExternalSourceProvenance {
  readonly kind: "external_source";
  readonly title: string;
  readonly url: string;
  readonly publishedAt?: string;
}

export interface IrisInferenceProvenance {
  readonly kind: "inference";
  readonly rationale: string;
  /** Classificação explicativa; não equivale a probabilidade estatística. */
  readonly confidence: "low" | "medium" | "high";
}

export interface IrisLimitationProvenance {
  readonly kind: "limitation";
  readonly reason: string;
}

export interface IrisActionProposal {
  readonly proposalId: string;
  readonly version: number;
  readonly summary: string;
  readonly impact: string;
  readonly scope: string;
  readonly expiresAt: string;
  readonly idempotencyKey: string;
  readonly risk: "low" | "medium" | "high";
}

export interface IrisQualification {
  /** Recorte declarado pela fonte: período, população ou régua. */
  readonly scope?: string;
  /** Ressalva que qualifica a confiabilidade do próprio resultado. */
  readonly caveat?: string;
}

export interface IrisBusinessStatus {
  readonly code: string;
  readonly label: string;
  readonly tone: "neutral" | "positive" | "attention" | "risk";
}

export type IrisContentBlock =
  | { readonly type: "markdown"; readonly markdown: string }
  | { readonly type: "metric"; readonly label: string; readonly value: string; readonly detail?: string; readonly qualification?: IrisQualification; readonly status?: IrisBusinessStatus }
  | IrisChartBlock
  | IrisRelationBlock
  | IrisGapBlock
  | { readonly type: "notice"; readonly tone: "info" | "success" | "warning" | "danger"; readonly text: string; readonly qualification?: IrisQualification }
  | { readonly type: "action"; readonly proposal: IrisActionProposal };

export type IrisChartKind = "line" | "bar" | "bar-horizontal" | "pie" | "gauge" | "heatmap";

export interface IrisGaugeSpec {
  readonly min: number;
  readonly max: number;
  readonly value: number;
  readonly target?: number;
    /** Percentual de atingimento; valores acima de max representam superação. */
    readonly valueFormat: IrisChartValueFormat;
}

export interface IrisChartBlock {
  readonly type: "chart";
  readonly sourceId: string;
  readonly title: string;
  readonly kind: IrisChartKind;
  readonly qualification?: IrisQualification;
  readonly status?: IrisBusinessStatus;
  readonly x: { readonly label: string; readonly values: readonly string[] };
  readonly series: readonly { readonly id: string; readonly label: string; readonly values: readonly number[]; readonly valueFormat: IrisChartValueFormat }[];
  /** Obrigatório apenas quando `kind` é `gauge`; ausente nos demais tipos. */
  readonly gauge?: IrisGaugeSpec;
}

export interface IrisRelationBlock {
  readonly type: "relation";
  readonly sourceId: string;
  readonly title: string;
  readonly qualification?: IrisQualification;
  readonly status?: IrisBusinessStatus;
  readonly columns: readonly { readonly key: string; readonly label: string; readonly format: "text" | "integer" | "currency_brl" | "date" }[];
  readonly rows: readonly Readonly<Record<string, string | number>>[];
  readonly totalRows: number;
  readonly displayedRows: number;
  readonly truncated: boolean;
}

export interface IrisGapBlock {
  readonly type: "gap";
  readonly sourceId: string;
  readonly title: string;
  readonly observed: string;
  readonly expected: string;
  readonly impact?: string;
  readonly qualification?: IrisQualification;
  readonly status?: IrisBusinessStatus;
}

export type IrisEvent =
  | { readonly type: "session.started"; readonly session: IrisSessionRef; readonly correlationId: string }
  | { readonly type: "assistant.status"; readonly status: IrisStatus }
  | { readonly type: "assistant.delta"; readonly delta: string }
  | { readonly type: "content.append"; readonly blocks: readonly IrisContentBlock[] }
  | { readonly type: "provenance.append"; readonly provenance: readonly IrisProvenance[] }
  | { readonly type: "action.proposed"; readonly proposal: IrisActionProposal }
  | { readonly type: "turn.completed"; readonly mode: IrisMode }
  | { readonly type: "turn.error"; readonly code: string; readonly message: string; readonly correlationId: string };

export interface IrisTransport {
  start(input: IrisTurnInput, signal?: AbortSignal): AsyncIterable<IrisEvent>;
  resume?(session: IrisSessionRef, signal?: AbortSignal): AsyncIterable<IrisEvent>;
}

export interface IrisNavigationIntent {
  readonly target: string;
  readonly params?: Readonly<Record<string, string>>;
}

export interface IrisHost {
  readonly app: IrisAppIdentity;
  getViewer(): Promise<IrisViewer>;
  getTheme(): IrisThemeInput;
  getPolicy(): IrisClientPolicy;
  getContext(): Promise<IrisClientContext>;
  readonly transport: IrisTransport;
  navigate(intent: IrisNavigationIntent): Promise<void> | void;
}

export * from "./blocos-v1.js";
