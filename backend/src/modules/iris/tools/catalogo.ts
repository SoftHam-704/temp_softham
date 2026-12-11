/**
 * catalogo — tool NOMEADA (F4, ver F2-spec-conversa.md §4). SQL FIXA e
 * PARAMETRIZADA sobre `v_iris_produtos` (catálogo global do tenant, sem escopo
 * de vendedor — todo REP vê o mesmo catálogo).
 *
 * `linha` é um ENUM fechado mapeado por `switch` pra uma das 6 SQLs ESTÁTICAS
 * abaixo (mesmo princípio de `minhas_vendas`: nome de coluna nunca vem do
 * input do usuário, só a chave do switch decide qual string fixa roda; valor
 * fora da whitelist é recusado antes de montar SQL).
 *
 * SQL final por caso (auditar aqui):
 *
 * [sem linha]:
 *   SELECT produto_id, industria_id, industria, codigo, nome, ativo, lancamento
 *   FROM v_iris_produtos
 *   WHERE ($1::int IS NULL OR industria_id = $1)
 *   ORDER BY industria, nome LIMIT 300
 *
 * [leve|pesada|agricola|utilitarios|offroad|motocicletas] — mesma SQL, trocando
 * só o nome da coluna booleana (linha_leve / linha_pesada / linha_agricola /
 * linha_utilitarios / linha_offroad / linha_motocicletas):
 *   SELECT produto_id, industria_id, industria, codigo, nome, ativo, lancamento
 *   FROM v_iris_produtos
 *   WHERE ($1::int IS NULL OR industria_id = $1) AND <linha_coluna> = true
 *   ORDER BY industria, nome LIMIT 300
 *
 * `$1` (industria_id) é o único valor do usuário que entra na query, sempre bind.
 *
 * D-08 (teto de linhas pro MODELO, ver `_limite-linhas.ts`): o SQL continua
 * com o LIMIT 300 de sempre. Sem `COUNT(*) OVER ()`, não há total REAL além
 * do LIMIT — `total_linhas` vira o nº de linhas vindas do banco (honesto), e
 * o corte pro modelo (`MAX_LINHAS_MODELO`) acontece só no payload.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { checkContext, ToolContext } from "./ctx";
import { recortarPraModelo } from "./_limite-linhas";

const LINHAS = [
  "leve",
  "pesada",
  "agricola",
  "utilitarios",
  "offroad",
  "motocicletas",
] as const;
type Linha = (typeof LINHAS)[number];

/** Whitelist FECHADA linha→coluna — nunca o texto do usuário vira nome de coluna. */
const LINHA_COLUNA: Record<Linha, string> = {
  leve: "linha_leve",
  pesada: "linha_pesada",
  agricola: "linha_agricola",
  utilitarios: "linha_utilitarios",
  offroad: "linha_offroad",
  motocicletas: "linha_motocicletas",
};

export const CATALOGO_TOOL = {
  name: "catalogo",
  description:
    "Lista produtos do catálogo (global do tenant, não é a carteira do REP). Use pra " +
    '"quais produtos a indústria X tem", "produtos de linha pesada", "catálogo da marca Y".',
  input_schema: {
    type: "object",
    properties: {
      industria_id: {
        type: "integer",
        description: "Filtra por uma indústria específica.",
      },
      linha: {
        type: "string",
        enum: [...LINHAS],
        description: "Filtra pela linha de aplicação do produto.",
      },
    },
    required: [],
  },
} as const;

export interface CatalogoInput {
  industria_id?: unknown;
  linha?: unknown;
}

export type CatalogoResult =
  | {
      colunas: string[];
      linhas: any[];
      total_linhas: number;
      mostrando: number;
      truncado: boolean;
    }
  | { erro: string; mensagem: string; dica: string };

const DICA =
  "Use linha apenas leve/pesada/agricola/utilitarios/offroad/motocicletas.";

function buildSql(linhaColuna: string | null): string {
  const base = `
    SELECT produto_id, industria_id, industria, codigo, nome, ativo, lancamento
    FROM v_iris_produtos
    WHERE ($1::int IS NULL OR industria_id = $1)
  `;
  if (!linhaColuna) return `${base} ORDER BY industria, nome LIMIT 300`;
  // `linhaColuna` só pode ser um dos 6 literais fixos de LINHA_COLUNA (validado
  // antes de chegar aqui) — nunca o texto bruto do input do usuário.
  return `${base} AND ${linhaColuna} = true ORDER BY industria, nome LIMIT 300`;
}

export async function catalogo(
  input: CatalogoInput,
  ctx: ToolContext,
): Promise<CatalogoResult> {
  const ctxErr = checkContext(ctx, DICA);
  if (ctxErr) return ctxErr;

  let industriaId: number | null = null;
  if (input?.industria_id !== undefined && input.industria_id !== null) {
    const n = Number(input.industria_id);
    if (!Number.isInteger(n) || n <= 0) {
      return {
        erro: "parametro_invalido",
        mensagem: "industria_id precisa ser um número inteiro positivo.",
        dica: DICA,
      };
    }
    industriaId = n;
  }

  let linhaColuna: string | null = null;
  if (
    input?.linha !== undefined &&
    input.linha !== null &&
    input.linha !== ""
  ) {
    const raw = String(input.linha);
    if (!(LINHAS as readonly string[]).includes(raw)) {
      // ── prova anti-injeção: valor fora da whitelist é recusado AQUI, nunca vira
      // nome de coluna concatenado (ex.: "leve; DROP TABLE x" cai neste ramo). ──
      return {
        erro: "parametro_invalido",
        mensagem: `linha inválida: "${raw}". Use leve, pesada, agricola, utilitarios, offroad ou motocicletas.`,
        dica: DICA,
      };
    }
    linhaColuna = LINHA_COLUNA[raw as Linha];
  }

  const sql = buildSql(linhaColuna);
  const params = [industriaId];

  const resultado = await runScopedQuery({
    sql,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });

  if (resultado.ok === false) {
    return { erro: resultado.reason, mensagem: resultado.detail, dica: DICA };
  }

  // D-08: recorta pro teto do MODELO — sem total real conhecido, o total é
  // o que veio do banco (linhas.length pré-corte, já limitado pelo LIMIT 300).
  const recorte = recortarPraModelo(resultado.rows);

  return {
    colunas: recorte.linhas.length > 0 ? Object.keys(recorte.linhas[0]) : [],
    linhas: recorte.linhas,
    total_linhas: recorte.total,
    mostrando: recorte.mostrando,
    truncado: recorte.truncado,
  };
}
