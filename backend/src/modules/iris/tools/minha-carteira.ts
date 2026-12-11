/**
 * minha_carteira — tool NOMEADA (F4, ver F2-spec-conversa.md §4). SQL FIXA e
 * PARAMETRIZADA sobre `v_iris_clientes` — o modelo só passa parâmetros, nunca
 * gera SQL (mais barato e mais seguro que `consultar_dados_livre`). A view já
 * filtra a carteira pelo vendedor (`current_setting('app.vendedor_id')`), então
 * esta query não repete o filtro — só refina com cidade/rede/telefone.
 *
 * SQL final (auditar aqui, não precisa ir no banco pra ler):
 *   SELECT cliente_id, razao_social, nome_reduzido, cnpj, cidade, uf,
 *          rede_lojas, telefone, atuacao, data_cadastro,
 *          COUNT(*) OVER () AS total_carteira
 *   FROM v_iris_clientes
 *   WHERE ($1::text IS NULL OR cidade ILIKE $1)
 *     AND ($2::text IS NULL OR rede_lojas ILIKE $2)
 *     AND ($3::boolean IS NOT TRUE OR (telefone IS NOT NULL AND telefone <> ''))
 *   ORDER BY razao_social
 *   LIMIT 500
 * O `COUNT(*) OVER ()` dá o TOTAL real (antes do LIMIT) → o retorno traz
 * `total_clientes` (número verdadeiro) + `truncado` (lista cortada?). Corrige o bug
 * do "200" (o antigo `total_linhas` era o nº truncado pelo LIMIT).
 * `cidade`/`rede` do usuário só entram como VALOR do bind `$1`/`$2` (com `%`
 * acrescentado em código, não na string SQL) — nunca concatenados na consulta.
 *
 * D-08 (teto de linhas pro MODELO, ver `_limite-linhas.ts`): o SQL acima
 * continua com o LIMIT 500 de sempre (o total real e a amostra ampla vêm do
 * banco, intactos) — o corte pra `MAX_LINHAS_MODELO` (default 100) acontece
 * só no payload de resposta, DEPOIS da query. `total_clientes` continua o
 * número REAL (o `COUNT(*) OVER ()`), nunca o recortado.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { checkContext, ToolContext } from "./ctx";
import { recortarPraModelo } from "./_limite-linhas";

export const MINHA_CARTEIRA_TOOL = {
  name: "minha_carteira",
  description:
    "Lista os clientes da carteira do REP logado (escopo automático — nunca pergunte " +
    'de quem é a carteira). Use pra "quais são meus clientes", "clientes em Curitiba", ' +
    '"clientes da rede X", "quais tem telefone cadastrado".',
  input_schema: {
    type: "object",
    properties: {
      cidade: {
        type: "string",
        description:
          "Filtra por cidade (busca parcial, sem acento/maiúscula não importa).",
      },
      rede: {
        type: "string",
        description: "Filtra por rede de lojas (busca parcial).",
      },
      so_com_telefone: {
        type: "boolean",
        description: "Se true, só devolve clientes com telefone cadastrado.",
      },
    },
    required: [],
  },
} as const;

export interface MinhaCarteiraInput {
  cidade?: unknown;
  rede?: unknown;
  so_com_telefone?: unknown;
}

export type MinhaCarteiraResult =
  | {
      colunas: string[];
      linhas: any[];
      total_clientes: number;
      mostrando: number;
      truncado: boolean;
    }
  | { erro: string; mensagem: string; dica: string };

const DICA = "Peça a carteira sem filtro, ou tente outra cidade/rede.";

export async function minhaCarteira(
  input: MinhaCarteiraInput,
  ctx: ToolContext,
): Promise<MinhaCarteiraResult> {
  const ctxErr = checkContext(ctx, DICA);
  if (ctxErr) return ctxErr;

  const cidade =
    typeof input?.cidade === "string" && input.cidade.trim()
      ? input.cidade.trim()
      : null;
  const rede =
    typeof input?.rede === "string" && input.rede.trim()
      ? input.rede.trim()
      : null;
  const soComTelefone = input?.so_com_telefone === true;

  // `COUNT(*) OVER ()` devolve o TOTAL de clientes que casam o filtro ANTES do LIMIT —
  // a janela é calculada antes do LIMIT, então o total é o REAL (ex.: 281), mesmo que
  // só as primeiras `LIMIT` linhas voltem. Corrige o bug do "200" (era `rows.length`,
  // que é o nº truncado). Teto 500 (mesma régua da consulta livre); acima disso a lista
  // vem cortada e `truncado=true` avisa — nunca mentimos o número.
  const sql = `
    SELECT cliente_id, razao_social, nome_reduzido, cnpj, cidade, uf,
           rede_lojas, telefone, atuacao, data_cadastro,
           COUNT(*) OVER () AS total_carteira
    FROM v_iris_clientes
    WHERE ($1::text IS NULL OR cidade ILIKE $1)
      AND ($2::text IS NULL OR rede_lojas ILIKE $2)
      AND ($3::boolean IS NOT TRUE OR (telefone IS NOT NULL AND telefone <> ''))
    ORDER BY razao_social
    LIMIT 500
  `;
  const params = [
    cidade ? `%${cidade}%` : null,
    rede ? `%${rede}%` : null,
    soComTelefone,
  ];

  const resultado = await runScopedQuery({
    sql,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });

  if (resultado.ok === false) {
    return { erro: resultado.reason, mensagem: resultado.detail, dica: DICA };
  }

  const total =
    resultado.rows.length > 0 ? Number(resultado.rows[0].total_carteira) : 0;
  // remove a coluna-janela do payload (é igual em toda linha, não é dado do cliente).
  const linhas = resultado.rows.map((r: Record<string, unknown>) => {
    const { total_carteira: _omit, ...rest } = r;
    void _omit;
    return rest;
  });

  // D-08: recorta pro teto do MODELO (default 100) — `total` (o real, vindo
  // do COUNT(*) OVER ()) NUNCA muda; só a lista que vai no payload encolhe.
  const recorte = recortarPraModelo(linhas, total);

  return {
    colunas: recorte.linhas.length > 0 ? Object.keys(recorte.linhas[0]) : [],
    linhas: recorte.linhas,
    total_clientes: total, // ← o número REAL da carteira (não o recortado)
    mostrando: recorte.mostrando, // ← quantas linhas foram de fato enviadas
    truncado: recorte.truncado, // ← existe mais do que o mostrado?
  };
}
