/**
 * consultar_dados_livre — ÚLTIMO RECURSO da IRIS-de-chat do V2 (WAR-GAME F3; o loop
 * completo que CHAMA esta tool nasce na F5 — ver
 * `corpus/referencia/war-game-iris-chat/outputs/fases/F2-spec-conversa.md` §2/§4).
 *
 * O modelo já gerou o SELECT (campo `sql_proposto`) usando o dicionário de views
 * `v_iris_*` (Bloco C do system prompt da F2 — o dicionário detalhado mora no
 * corpus, `knowledge/dicionario-consulta-livre.md`, zero-deploy via Storin). Esta
 * tool NÃO valida nem executa nada sozinha — repassa pro runner portável
 * (`shared/iris-sql-runner`), que é quem tem as 3 camadas de defesa (validador de
 * código + pool RO exclusivo + role `iris_ro` read-only).
 *
 * Escopo (tenantSchema + vendedorId): resolvido pelo CHAMADOR (o loop `/iris/chat`
 * da F5, via `resolveVendedorScope` — `shared/scope.ts`) e passado pronto no `ctx`
 * — esta função NUNCA lê o JWT nem decide o vendedor sozinha (confused-deputy
 * protection: "de quem é a carteira" nunca vem do que o modelo/usuário mandar no
 * input da tool).
 *
 * Fora do escopo desta missão (F3, deliberadamente): telemetria (tabela
 * `iris_consultas`, ainda não existe no V2 — é DDL, aguarda o dba/Hamilton) e
 * rate-limit diário (o V1 tinha isso sobre uma tabela própria, spec-nivel1 §M3) —
 * ambos entram junto com o loop de chat (F5), quando a tabela de telemetria nascer.
 *
 * D-08 (teto de linhas pro MODELO, ver `_limite-linhas.ts`, missão de
 * 2026-07-31): o validador já capa o SQL do modelo em LIMIT 500 (ver
 * `validator.ts`, `DEFAULT_LIMIT`) — isso não muda aqui. O que mudou é o
 * corte ADICIONAL pro payload de resposta: sem `COUNT(*) OVER ()` (é SQL
 * livre, não controlamos a forma), o total REAL vira `rows.length` pré-corte
 * — honestamente "o que veio do banco", que já pode estar limitado pelo
 * validador (daí o `truncado` somar as duas fontes: o corte daqui E o corte
 * do validador).
 */
import { runFreeQuery } from "../../../shared/iris-sql-runner";
import { recortarPraModelo } from "./_limite-linhas";

/** Definição Anthropic-tool enviada ao modelo — Bloco C / §4 do F2-spec-conversa.md. */
export const CONSULTAR_DADOS_LIVRE_TOOL = {
  name: "consultar_dados_livre",
  description:
    "ÚLTIMO RECURSO: use SOMENTE quando nenhuma tool nomeada responder à pergunta. " +
    "Gere UM único SELECT (ou WITH...SELECT) sobre as views v_iris_* do dicionário de " +
    "consulta livre. Nunca invente coluna: use apenas as do dicionário. Números na " +
    "resposta final: cite apenas os retornados nas linhas — nunca estime, arredonde " +
    'ou "lembre" de um número que não veio na tabela. Se o SQL falhar, você verá o ' +
    "erro do banco e pode corrigir e tentar de novo.",
  input_schema: {
    type: "object",
    properties: {
      pergunta: {
        type: "string",
        description:
          "A pergunta original do REP, com as palavras dele — fica registrada junto " +
          "do SQL, para auditoria e para o caso de precisar reportar uma lacuna.",
      },
      sql_proposto: {
        type: "string",
        description:
          "UM único SELECT (ou WITH...SELECT) sobre as views v_iris_* do dicionário " +
          'de consulta livre. Nunca sobre tabela crua. Sem ";" no meio, sem comentários.',
      },
    },
    required: ["pergunta", "sql_proposto"],
  },
} as const;

export interface ConsultarDadosLivreInput {
  pergunta?: unknown;
  sql_proposto?: unknown;
}

/** Escopo já resolvido pelo chamador (loop de chat, F5) — NUNCA o que o input mandar. */
export interface ConsultarDadosLivreContext {
  tenantSchema: string;
  vendedorId: number;
  /** D-13: ausente = não vê meta, e as views de meta/equipe ficam fora da consulta. */
  veMeta?: boolean;
  /** D-43 (a): só o gestor lê a view coletiva de vendas por cliente; ausente conta como NÃO gestor (falha fechada). */
  ehGestor?: boolean;
}

/** Resultado devolvido ao loop de tools — mesmo shape usado no V1 (colunas/linhas). */
export type ConsultarDadosLivreResult =
  | {
      colunas: string[];
      linhas: any[];
      total_linhas: number;
      mostrando: number;
      truncado: boolean;
    }
  | { erro: string; mensagem: string; dica: string };

/**
 * As views de META, fora do alcance de quem não vê meta (D-13). `v_iris_vendas_industria` não é de meta: ela tem regra
 * própria (D-43 (a), 08/12/2026), negada a todo não-gestor em `VIEWS_COLETIVAS_COM_CLIENTE`.
 */
export const VIEWS_DE_META: ReadonlySet<string> = new Set([
  "v_iris_metas",
  "v_iris_metas_industria",
]);

/**
 * B2 (F2.2b) e D-43 (a): a view COLETIVA com cliente por linha fica fora da consulta livre de TODO não-gestor (com o
 * recorte de carteira ligado OU desligado): ela ignora o vendedor da sessão e devolveria nome e CNPJ de cliente de outro
 * vendedor. Só o gestor a lê. As demais views permitidas pelo
 * validador ou são escopadas por vendedor ou não têm cliente (conferido nas DDLs de `test/ensaio-local/views-reais`).
 */
export const VIEWS_COLETIVAS_COM_CLIENTE: ReadonlySet<string> = new Set([
  "v_iris_vendas_industria",
]);

/** As views que ESTE turno não pode ler: meta (D-13) e, para quem não é gestor, a coletiva com cliente (B2, D-43 (a)). */
function viewsNegadasDoTurno(
  ctx: ConsultarDadosLivreContext,
): ReadonlySet<string> | null {
  const negadas = new Set<string>();
  if (ctx.veMeta !== true) for (const v of VIEWS_DE_META) negadas.add(v);
  if (ctx.ehGestor !== true)
    for (const v of VIEWS_COLETIVAS_COM_CLIENTE) negadas.add(v);
  return negadas.size > 0 ? negadas : null;
}

const DICA =
  "Corrija o SQL usando somente as views do dicionário. Se falhar de novo, avise o " +
  "REP que ainda não consigo responder isso.";

/**
 * Handler da tool — único ponto de entrada consumido pelo loop de tools (F5). Só
 * repassa pro runner (validador + pool RO); não resolve escopo, não telemetra, não
 * tem rate-limit (ver nota de escopo no cabeçalho do arquivo).
 */
export async function consultarDadosLivre(
  input: ConsultarDadosLivreInput,
  ctx: ConsultarDadosLivreContext,
): Promise<ConsultarDadosLivreResult> {
  const pergunta = String(input?.pergunta ?? "").trim();
  const sqlProposto = String(input?.sql_proposto ?? "").trim();

  if (!pergunta || !sqlProposto) {
    return {
      erro: "entrada_invalida",
      mensagem:
        "Preciso da pergunta original e do SQL proposto (SELECT sobre as views v_iris_*).",
      dica: DICA,
    };
  }

  if (!ctx?.tenantSchema) {
    return {
      erro: "sem_escopo_tenant",
      mensagem: "Não foi possível identificar o schema do tenant da sessão.",
      dica: DICA,
    };
  }

  if (!Number.isInteger(ctx?.vendedorId) || ctx.vendedorId <= 0) {
    return {
      erro: "sem_escopo_vendedor",
      mensagem:
        "A consulta livre exige um vendedor no escopo da sessão; perfis sem carteira " +
        "vinculada (admin/gerência) ainda não são suportados neste nível.",
      dica: DICA,
    };
  }

  const negadas = viewsNegadasDoTurno(ctx);
  const resultado = await runFreeQuery({
    sql: sqlProposto,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
    ...(negadas ? { viewsNegadas: negadas } : {}),
  });

  if (resultado.ok === false) {
    // 'validation' | 'db_error' | 'timeout' — resposta é o erro cru (nunca vaza
    // detalhe de infra além da mensagem do PG/validador) + a dica fixa.
    return {
      erro: resultado.reason,
      mensagem: resultado.detail,
      dica: DICA,
    };
  }

  // D-08: recorta pro teto do MODELO. Sem total real conhecido (SQL livre),
  // o total é `rows.length` — o que veio do banco, já capado em 500 pelo
  // validador se a consulta pedia mais. `truncado` soma as duas fontes: o
  // corte feito aqui E o corte que o validador já tiver aplicado no SQL.
  const recorte = recortarPraModelo(resultado.rows);

  return {
    colunas: recorte.linhas.length > 0 ? Object.keys(recorte.linhas[0]) : [],
    linhas: recorte.linhas,
    total_linhas: recorte.total,
    mostrando: recorte.mostrando,
    truncado: recorte.truncado || resultado.truncated,
  };
}
