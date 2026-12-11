/**
 * DESPESAS DE VIAGEM — regras puras (sem banco). Porte do V1 (`RepOne/backend/src/modules/despesas/despesas.controller.ts`
 * + `src/shared/lib/despesasCategorias.ts`), com as estranhezas do Rito ajustadas (ver `corpus/referencia/modulo-despesas.md`):
 *  - a lista de categorias passa a morar NO SERVIDOR (no V1 era só do front: o backend aceitava qualquer texto);
 *  - o valor é lido no servidor (`1.234,56`) e validado (o front nunca calcula dinheiro);
 *  - data com ano fora de 2000–2100 é recusada (a mesma guarda que o V1 pôs nas campanhas depois do "ano 6").
 */
import { ErroDeEntrada } from "../../shared/entrada";

/** As 18 categorias do V1, na MESMA ordem e grafia (dado gravado no V1 continua casando). Teto da coluna: varchar(50). */
export const CATEGORIAS_DESPESA = [
  "Café",
  "Uber/Taxi",
  "Almoço",
  "Cesta Básica",
  "Jantar",
  "Despesa com Hospedagem",
  "Happy Hour com Cliente/Fornecedor",
  "Estacionamento",
  "Pedágios",
  "Combustível",
  "Correios",
  "Presente para Clientes",
  "Amostras",
  "Materiais para Escritório",
  "Campanhas de Vendas",
  "Revisão Veículo",
  "Lavagem Veículo",
  "Aluguel Veículo",
] as const;

/** Teto do `numeric(12,2)`: 9.999.999.999,99. */
const VALOR_MAXIMO = 9_999_999_999.99;
const ANO_MIN = 2000;
const ANO_MAX = 2100;
const DESCRICAO_MAX = 1000;
const KM_MAX = 999_999;

/**
 * Valor monetário pt-BR → número (centavos exatos). Aceita `1.234,56`, `1234,56`, `1234.56`, `1234` e número.
 * Com vírgula, ela é o decimal e os pontos são milhar (regra do V1). Mais de 2 casas = inválido (não arredonda calado).
 */
export function lerValorBR(bruto: unknown): number | null {
  if (typeof bruto === "number")
    return Number.isFinite(bruto) &&
      Math.abs(Math.round(bruto * 100) - bruto * 100) < 1e-6
      ? Math.round(bruto * 100) / 100
      : null;
  let s = String(bruto ?? "").trim();
  if (!/^[\d.,]+$/.test(s)) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if ((s.match(/\./g) ?? []).length > 1) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** `AAAA-MM-DD` existente e com ano 2000–2100. */
export function lerData(bruto: unknown, rotulo: string): string {
  const s = String(bruto ?? "").trim();
  const d = new Date(`${s}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
    Number.isNaN(d.getTime()) ||
    d.toISOString().slice(0, 10) !== s
  )
    throw new ErroDeEntrada(`${rotulo}: informe uma data válida.`);
  const ano = d.getUTCFullYear();
  if (ano < ANO_MIN || ano > ANO_MAX)
    throw new ErroDeEntrada(
      `${rotulo}: confira o ano — precisa estar entre ${ANO_MIN} e ${ANO_MAX}.`,
    );
  return s;
}

export interface DespesaEntrada {
  desp_data?: string;
  desp_categoria?: string;
  desp_valor?: number;
  desp_descricao?: string | null;
  desp_km?: number | null;
}

/**
 * Valida o corpo. `completo` (inclusão): data, categoria e valor obrigatórios. Na edição só o que VEIO é validado e
 * devolvido (EM BRANCO PRESERVA: chave ausente ou vazia não entra no UPDATE). Para apagar a descrição/km de propósito
 * o front manda `null` explícito.
 */
export function validarDespesa(
  corpo: Record<string, unknown>,
  completo: boolean,
): DespesaEntrada {
  const veio = (k: string): boolean =>
    Object.prototype.hasOwnProperty.call(corpo, k) &&
    corpo[k] !== undefined &&
    corpo[k] !== "";
  const out: DespesaEntrada = {};

  if (completo || veio("desp_data")) {
    if (!veio("desp_data")) throw new ErroDeEntrada("Informe a data.");
    out.desp_data = lerData(corpo["desp_data"], "Data");
  }
  if (completo || veio("desp_categoria")) {
    const c = String(corpo["desp_categoria"] ?? "").trim();
    if (!(CATEGORIAS_DESPESA as readonly string[]).includes(c))
      throw new ErroDeEntrada("Escolha uma categoria da lista.");
    out.desp_categoria = c;
  }
  if (completo || veio("desp_valor")) {
    const v = lerValorBR(corpo["desp_valor"]);
    if (v === null || v <= 0 || v > VALOR_MAXIMO)
      throw new ErroDeEntrada("Informe um valor maior que zero.");
    out.desp_valor = v;
  }
  if (corpo["desp_descricao"] === null) out.desp_descricao = null;
  else if (veio("desp_descricao")) {
    const t = String(corpo["desp_descricao"]).trim();
    if (t.length > DESCRICAO_MAX)
      throw new ErroDeEntrada(
        `A descrição passa de ${DESCRICAO_MAX} caracteres.`,
      );
    if (t !== "") out.desp_descricao = t;
  }
  if (corpo["desp_km"] === null) out.desp_km = null;
  else if (veio("desp_km")) {
    const s = String(corpo["desp_km"]).replace(/\./g, "").trim();
    if (!/^\d{1,6}$/.test(s) || Number(s) > KM_MAX)
      throw new ErroDeEntrada("Km: informe um número inteiro (sem casas).");
    out.desp_km = Number(s);
  }
  return out;
}
