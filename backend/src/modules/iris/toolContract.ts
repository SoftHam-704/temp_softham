/**
 * Contrato neutro entre o catálogo da IRIS e os adaptadores de provedor.
 * Nenhum provedor decide o executor: todos recebem a mesma definição e a
 * resposta é validada antes de chegar ao handler.
 */

export type JsonSchemaType =
  "string" | "number" | "integer" | "boolean" | "object" | "array";

export interface IrisToolPropertySchema {
  readonly type: JsonSchemaType;
  readonly description?: string;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly enum?: readonly unknown[];
}

export interface IrisToolInputSchema {
  readonly type: "object";
  readonly properties: Readonly<Record<string, IrisToolPropertySchema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean;
}

export interface IrisToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: IrisToolInputSchema;
}

export type ValidacaoDeArgs =
  | { readonly ok: true; readonly args: Record<string, unknown> }
  | { readonly ok: false; readonly motivo: string };

/** Converte o formato legado dos módulos (`input_schema`) para o contrato comum. */
export function definirTool(entrada: {
  readonly name: string;
  readonly description: string;
  readonly input_schema: Record<string, unknown>;
}): IrisToolDefinition {
  const schema = entrada.input_schema;
  const properties = schema.properties;
  if (
    !properties ||
    typeof properties !== "object" ||
    Array.isArray(properties)
  ) {
    throw new Error(`schema inválido para a tool ${entrada.name}`);
  }
  const normalizadas: Record<string, IrisToolPropertySchema> = {};
  for (const [nome, bruto] of Object.entries(properties)) {
    if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
      throw new Error(`propriedade inválida em ${entrada.name}.${nome}`);
    }
    const tipo = (bruto as Record<string, unknown>).type;
    if (
      tipo !== "string" &&
      tipo !== "number" &&
      tipo !== "integer" &&
      tipo !== "boolean" &&
      tipo !== "object" &&
      tipo !== "array"
    ) {
      throw new Error(`tipo inválido em ${entrada.name}.${nome}`);
    }
    const propriedade = bruto as Record<string, unknown>;
    normalizadas[nome] = {
      type: tipo,
      ...(typeof propriedade.description === "string"
        ? { description: propriedade.description }
        : {}),
      ...(typeof propriedade.minimum === "number"
        ? { minimum: propriedade.minimum }
        : {}),
      ...(typeof propriedade.maximum === "number"
        ? { maximum: propriedade.maximum }
        : {}),
      ...(Array.isArray(propriedade.enum) ? { enum: propriedade.enum } : {}),
    };
  }
  const required = schema.required;
  return {
    name: entrada.name,
    description: entrada.description,
    inputSchema: {
      type: "object",
      properties: normalizadas,
      ...(Array.isArray(required)
        ? {
            required: required.filter(
              (item): item is string => typeof item === "string",
            ),
          }
        : {}),
      additionalProperties: schema.additionalProperties !== false,
    },
  };
}

function tipoCompativel(valor: unknown, tipo: JsonSchemaType): boolean {
  if (tipo === "string") return typeof valor === "string";
  if (tipo === "boolean") return typeof valor === "boolean";
  if (tipo === "number")
    return typeof valor === "number" && Number.isFinite(valor);
  if (tipo === "integer")
    return typeof valor === "number" && Number.isSafeInteger(valor);
  if (tipo === "array") return Array.isArray(valor);
  return Boolean(valor) && typeof valor === "object" && !Array.isArray(valor);
}

/** Validação server-side comum aos três provedores. Sem coerção silenciosa. */
export function validarArgsDaTool(
  definicao: IrisToolDefinition,
  entrada: unknown,
): ValidacaoDeArgs {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) {
    return { ok: false, motivo: "args precisa ser um objeto" };
  }
  const args = entrada as Record<string, unknown>;
  const schema = definicao.inputSchema;
  for (const nome of schema.required ?? []) {
    if (!Object.hasOwn(args, nome))
      return { ok: false, motivo: `args.${nome} é obrigatório` };
  }
  for (const [nome, valor] of Object.entries(args)) {
    const regra = schema.properties[nome];
    if (!regra) {
      if (schema.additionalProperties === false)
        return { ok: false, motivo: `args.${nome} não é permitido` };
      continue;
    }
    if (!tipoCompativel(valor, regra.type))
      return { ok: false, motivo: `args.${nome} tem tipo inválido` };
    if (typeof valor === "number") {
      if (regra.minimum !== undefined && valor < regra.minimum)
        return { ok: false, motivo: `args.${nome} abaixo do mínimo` };
      if (regra.maximum !== undefined && valor > regra.maximum)
        return { ok: false, motivo: `args.${nome} acima do máximo` };
    }
    if (
      regra.enum &&
      !regra.enum.some((permitido) => Object.is(permitido, valor))
    ) {
      return { ok: false, motivo: `args.${nome} fora do enum` };
    }
  }
  return { ok: true, args: { ...args } };
}

/** Converte para o envelope Anthropic legado usado pelos streams atuais. */
export function paraAnthropicTool(definicao: IrisToolDefinition): {
  readonly name: string;
  readonly description: string;
  readonly input_schema: IrisToolInputSchema;
} {
  return {
    name: definicao.name,
    description: definicao.description,
    input_schema: definicao.inputSchema,
  };
}
