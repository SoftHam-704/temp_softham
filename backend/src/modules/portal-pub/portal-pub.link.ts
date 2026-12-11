/**
 * O LINK DO LOJISTA (D-PL-02): token de 128 bits aleatórios (base64url), e no banco SÓ o resumo SHA-256 em hex.
 * `resolverLink` transforma o token recebido em `{ linkId, cliente, indústrias do cliente }` ou em NADA — e «nada» é a
 * mesma coisa para token malformado, inexistente, vencido ou revogado (quem chama não consegue distinguir).
 *
 * O escopo do link é o `cli_ind` do cliente com indústria ATIVA (`for_tipo2 <> 'I'`): é o conjunto contra o qual TODA rota
 * valida a indústria pedida (R-PL-01/NP-1).
 */
import { createHash, randomBytes } from "crypto";
import type { PoolClient } from "pg";
import type { ContextoDoLink } from "./portal-pub.tipos";

/** 16 bytes = 128 bits → 22 caracteres base64url. */
export const BYTES_DO_TOKEN = 16;
const FORMATO_DO_TOKEN = /^[A-Za-z0-9_-]{22}$/;

/** Token novo (a F4 usa ao gerar o link; aqui serve ao teste). Guardar só o `resumoDoToken`. */
export const novoToken = (): string =>
  randomBytes(BYTES_DO_TOKEN).toString("base64url");

/** SHA-256 em hex minúsculo (64 caracteres), o que o CHECK `ck_portal_clientes_token_resumo` aceita. */
export const resumoDoToken = (token: string): string =>
  createHash("sha256").update(token, "utf8").digest("hex");

export const tokenTemFormato = (token: unknown): token is string =>
  typeof token === "string" && FORMATO_DO_TOKEN.test(token);

/**
 * TRIAGEM do token (F6, 2º parecer, achado 1): existe link vivo com este resumo? UMA consulta leve (só o índice único do
 * resumo), avulsa, ANTES da transação da leitura: o token inventado (com formato) morre aqui, sem transação. Só filtra: `true`
 * não abre nada (a transação confere tudo de novo com `resolverLink`). Se a conexão estiver noutro schema (nunca deveria: o
 * pool fixa o `search_path`), a triagem não decide e devolve `true`: quem decide é a transação, com o schema do servidor.
 */
export async function linkPodeExistir(
  cx: {
    query: (sql: string, params: unknown[]) => Promise<{ rows: unknown[] }>;
  },
  token: string,
  schema: string,
): Promise<boolean> {
  const r = await cx.query(
    `SELECT current_schema() = $2 AS no_schema,
            EXISTS (SELECT 1 FROM portal_clientes
                     WHERE token_resumo = $1 AND ativo IS TRUE AND revogado_em IS NULL
                       AND expira_em IS NOT NULL AND expira_em > now()) AS existe`,
    [resumoDoToken(token), schema],
  );
  const l = r.rows[0] as { no_schema?: unknown; existe?: unknown } | undefined;
  return l?.no_schema !== true || l?.existe === true;
}

/** Resumo do token → link ativo, não revogado, não vencido; `null` em qualquer outro caso (sem dizer qual). */
export async function resolverLink(
  cx: Pick<PoolClient, "query">,
  token: unknown,
): Promise<ContextoDoLink | null> {
  if (!tokenTemFormato(token)) return null;
  const resumo = resumoDoToken(token);
  /* O link e as indústrias do cliente numa ida só ao banco (cada ida custa ~30 ms no cluster). */
  const r = await cx.query(
    `SELECT pc.id, pc.cli_codigo,
            COALESCE(NULLIF(btrim(c.cli_nomred), ''), btrim(c.cli_nome), '') AS nome,
            c.cli_cidade AS cidade, c.cli_uf AS uf,
            to_char(pc.expira_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') AS valido_ate,
            COALESCE((
              SELECT json_agg(json_build_object('id', f.for_codigo,
                        'nome', COALESCE(NULLIF(btrim(f.for_nomered), ''), btrim(f.for_nome), ''),
                        'catalogo_url', CASE WHEN COALESCE(f.for_catalogo_publico, TRUE) THEN NULLIF(btrim(f.for_homepage), '') END)
                      ORDER BY COALESCE(NULLIF(btrim(f.for_nomered), ''), btrim(f.for_nome), ''), f.for_codigo)
                FROM fornecedores f
               WHERE f.for_tipo2 IS DISTINCT FROM 'I'
                 AND EXISTS (SELECT 1 FROM cli_ind ci WHERE ci.cli_codigo = pc.cli_codigo AND ci.cli_forcodigo = f.for_codigo)
            ), '[]'::json) AS industrias
       FROM portal_clientes pc
       JOIN clientes c ON c.cli_codigo = pc.cli_codigo
      WHERE pc.token_resumo = $1
        AND pc.ativo IS TRUE
        AND pc.revogado_em IS NULL
        AND pc.expira_em IS NOT NULL
        AND pc.expira_em > now()`,
    [resumo],
  );
  const l = r.rows[0];
  if (!l) return null;
  return {
    linkId: Number(l.id),
    tokenResumo: resumo,
    cliente: Number(l.cli_codigo),
    clienteNome: String(l.nome),
    cidade: l.cidade ?? null,
    uf: l.uf ?? null,
    validoAte: String(l.valido_ate),
    industrias: (
      l.industrias as {
        id: number;
        nome: string;
        catalogo_url: string | null;
      }[]
    ).map((i) => ({
      id: Number(i.id),
      nome: String(i.nome),
      catalogoUrl: i.catalogo_url ?? null,
    })),
  };
}
