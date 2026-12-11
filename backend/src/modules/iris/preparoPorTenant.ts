/**
 * A IRIS ESTÁ PREPARADA PARA ESTA EMPRESA? (war game `tenant-por-cnpj`; `iris` em `MODULOS_COM_PREPARO_POR_TENANT`.)
 *
 * Liberar `iris` para uma empresa em `TENANT_MODULOS_LIBERADOS` só abre a porta se o preparo do banco existir. A conferência
 * é feita COM O LOGIN QUE EXECUTA A CONSULTA LIVRE (`iris_ro`, `IRIS_RO_*`, o mesmo de `shared/iris-sql-runner`), nunca com o
 * da aplicação, e lê só o catálogo. A empresa está preparada quando, no schema dela:
 *  - o login da conexão É o papel esperado (`current_user = IRIS_RO_USER`), não é superusuário nem `bypassrls` e não é dono
 *    (nem membro do papel dono) de nenhuma das 9 views;
 *  - `iris_ro` tem USAGE no schema;
 *  - as 9 views `v_iris_*` existem, `iris_ro` tem SELECT em cada uma e todas são `security_barrier`;
 *  - nenhuma das 9 views depende de relação de OUTRO schema (`pg_rewrite`/`pg_depend`), salvo as tabelas de referência
 *    compartilhadas `public.cidades` e `public.area_atu` (`v_iris_clientes` lê `public.cidades`), nem chama função fora do
 *    schema da empresa e do `pg_catalog`;
 *  - as tabelas das conversas e das prévias (`iris_conversa`, `iris_turno`, `iris_previa`, `iris_previa_evento`) existem;
 *  - as funções `iris_previa_purgar` e `iris_conversa_purgar` existem no schema, TODAS têm `search_path` fixado e nenhuma
 *    aponta para fora dele (só o schema da empresa, `pg_catalog` e `pg_temp`; sem `search_path` fixo NÃO vale).
 * Qualquer dúvida (sem credencial `IRIS_RO_*`, banco fora, fila cheia, prazo, uma view ou tabela faltando) = NÃO preparado:
 * o módulo fica fechado (falha fechada, 403 `MODULO_SEM_PREPARO_POR_TENANT`). Resposta guardada por pouco tempo (positiva
 * 60 s; negativa 15 s; falha de leitura 5 s) e uma só sonda em voo por empresa. O schema vem do token (validado pelo
 * `authMiddleware`); aqui só se confere o formato.
 *
 * Também mora aqui o que as rotinas sem requisição (aquecimento do panorama, purga das prévias, manutenção das conversas)
 * precisam: a lista das EMPRESAS (fora a do servidor) com `iris` liberada E preparada, lida a cada ciclo; e a regra da COTA:
 * `public.iris_uso` é compartilhada e o código do usuário se repete entre empresas, então empresa que não é a do servidor só
 * usa a IRIS com `empresaId` conhecido (`cotaPorEmpresaValida`) — sem ele a cota e o teto leriam o consumo de todas.
 */
import { lerLiberacao, moduloLiberado } from "../../config/modulosLiberados";
import {
  ehTenantDoServidor,
  modoTenant,
  SCHEMA_DE_TENANT,
  tenantAceito,
} from "../../config/tenant";
import { consultarCatalogoComoIrisRo } from "../../shared/iris-sql-runner";

export const TTL_PREPARO_OK_MS = 60_000;
export const TTL_PREPARO_NAO_MS = 15_000;
export const TTL_PREPARO_ERRO_MS = 5_000;

/** As 9 views de leitura da IRIS que a empresa precisa ter, com `security_barrier` e SELECT para `iris_ro`. */
export const VIEWS_DA_IRIS: readonly string[] = [
  "v_iris_clientes",
  "v_iris_industrias",
  "v_iris_metas",
  "v_iris_metas_industria",
  "v_iris_pedido_itens",
  "v_iris_pedidos",
  "v_iris_produtos",
  "v_iris_vendas",
  "v_iris_vendas_industria",
];

/** As tabelas das conversas guardadas e das prévias, que a aplicação lê e grava no schema da empresa. */
export const TABELAS_DA_IRIS: readonly string[] = [
  "iris_conversa",
  "iris_turno",
  "iris_previa",
  "iris_previa_evento",
];

/** As funções de purga que as rotinas agendadas chamam, no schema da empresa. */
export const FUNCOES_DA_IRIS: readonly string[] = [
  "iris_previa_purgar",
  "iris_conversa_purgar",
];

/**
 * Uma linha (parâmetros: schema, views, tabelas, papel esperado, funções). Só catálogo; roda com o login `iris_ro`.
 * O MESMO texto mora, embutido, na prova de `dados/tenant-demo/10-iris-preparar-softhamrep.sql`: mudou aqui, muda lá.
 */
export const SONDA_DO_PREPARO_IRIS = `select
  current_user::text = $4::text as papel,
  coalesce((select not (r.rolsuper or r.rolbypassrls) from pg_roles r where r.rolname = current_user), false) as sem_poder,
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = $1::text and c.relkind = 'v' and c.relname = any($2::text[])
      and pg_has_role(current_user, c.relowner, 'MEMBER')) as views_proprias,
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    join pg_rewrite w on w.ev_class = c.oid
    join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = w.oid and d.refclassid = 'pg_class'::regclass
    join pg_class rc on rc.oid = d.refobjid
    join pg_namespace rn on rn.oid = rc.relnamespace
    where n.nspname = $1::text and c.relkind = 'v' and c.relname = any($2::text[])
      and rc.oid <> c.oid
      and rn.nspname not in ($1::text, 'pg_catalog', 'information_schema')
      and not (rn.nspname = 'public' and rc.relname in ('cidades', 'area_atu'))) as dependencias_externas,
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    join pg_rewrite w on w.ev_class = c.oid
    join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = w.oid and d.refclassid = 'pg_proc'::regclass
    join pg_proc fp on fp.oid = d.refobjid
    join pg_namespace fn on fn.oid = fp.pronamespace
    where n.nspname = $1::text and c.relkind = 'v' and c.relname = any($2::text[])
      and fn.nspname not in ($1::text, 'pg_catalog')) as funcoes_externas,
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = $1::text and p.proname = any($5::text[])) as funcoes,
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = $1::text and p.proname = any($5::text[])
      and exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) cfg
        where cfg like 'search_path=%')) as funcoes_com_caminho,
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = $1::text and p.proname = any($5::text[])
      and exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) cfg
        where cfg like 'search_path=%'
          and exists (select 1 from unnest(string_to_array(replace(substr(cfg, 13), '"', ''), ',')) e
            where btrim(e) not in ($1::text, 'pg_catalog', 'pg_temp')))) as funcoes_com_caminho_fora,
  coalesce((select has_schema_privilege(current_user, n.oid, 'USAGE') from pg_namespace n where n.nspname = $1::text), false) as uso,
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = $1::text and c.relkind = 'v' and c.relname = any($2::text[])
      and has_table_privilege(current_user, c.oid, 'SELECT')) as views_lidas,
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = $1::text and c.relkind = 'v' and c.relname = any($2::text[])
      and exists (select 1 from unnest(coalesce(c.reloptions, '{}'::text[])) o where o ~ '^security_barrier(=(true|on|1|yes|t))?$')) as views_com_barreira,
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = $1::text and c.relkind in ('r', 'p') and c.relname = any($3::text[])) as tabelas`;

const cache = new Map<string, { ate: number; ok: boolean }>();
const emVoo = new Map<string, Promise<boolean>>();

async function sondar(schema: string): Promise<{ ok: boolean; ttl: number }> {
  try {
    const papel = (process.env.IRIS_RO_USER ?? "").trim();
    if (papel === "") return { ok: false, ttl: TTL_PREPARO_NAO_MS };
    const linhas = await consultarCatalogoComoIrisRo(SONDA_DO_PREPARO_IRIS, [
      schema,
      [...VIEWS_DA_IRIS],
      [...TABELAS_DA_IRIS],
      papel,
      [...FUNCOES_DA_IRIS],
    ]);
    if (linhas === null) return { ok: false, ttl: TTL_PREPARO_NAO_MS }; // sem `IRIS_RO_*`: muda só com novo deploy
    const l = linhas[0];
    const ok =
      l?.["papel"] === true &&
      l?.["sem_poder"] === true &&
      Number(l?.["views_proprias"]) === 0 &&
      Number(l?.["dependencias_externas"]) === 0 &&
      Number(l?.["funcoes_externas"]) === 0 &&
      Number(l?.["funcoes"]) === FUNCOES_DA_IRIS.length &&
      Number(l?.["funcoes_com_caminho"]) === FUNCOES_DA_IRIS.length &&
      Number(l?.["funcoes_com_caminho_fora"]) === 0 &&
      l?.["uso"] === true &&
      Number(l?.["views_lidas"]) === VIEWS_DA_IRIS.length &&
      Number(l?.["views_com_barreira"]) === VIEWS_DA_IRIS.length &&
      Number(l?.["tabelas"]) === TABELAS_DA_IRIS.length;
    return { ok, ttl: ok ? TTL_PREPARO_OK_MS : TTL_PREPARO_NAO_MS };
  } catch {
    return { ok: false, ttl: TTL_PREPARO_ERRO_MS };
  }
}

/**
 * `true` só se o preparo da IRIS da empresa foi CONFERIDO agora há pouco. A empresa do servidor não passa por aqui (sempre
 * pronta, comportamento de antes); schema fora do formato = `false`.
 */
export function irisPreparada(schema: string): Promise<boolean> {
  if (ehTenantDoServidor(schema)) return Promise.resolve(true);
  if (typeof schema !== "string" || !SCHEMA_DE_TENANT.test(schema))
    return Promise.resolve(false);
  const hit = cache.get(schema);
  if (hit && hit.ate > Date.now()) return Promise.resolve(hit.ok);
  let voo = emVoo.get(schema);
  if (!voo) {
    voo = sondar(schema)
      .then((r) => {
        cache.set(schema, { ate: Date.now() + r.ttl, ok: r.ok });
        return r.ok;
      })
      .finally(() => emVoo.delete(schema));
    emVoo.set(schema, voo);
  }
  return voo;
}

/**
 * As empresas (fora a do servidor) com `iris` liberada E preparada: o que as rotinas agendadas atendem além da empresa do
 * servidor. Lê a liberação a cada chamada; sem `TENANT_POR_REQUISICAO=on` não há outra empresa. Não preparada = fica de fora.
 */
export async function empresasComIrisPreparada(): Promise<string[]> {
  if (modoTenant() !== "on") return [];
  const saida: string[] = [];
  for (const schema of lerLiberacao().keys()) {
    /* Empresa fora de `TENANTS_HABILITADOS` não entra no login: nenhum trabalho de fundo, nenhuma sonda. */
    if (!tenantAceito(schema)) continue;
    if (ehTenantDoServidor(schema) || !moduloLiberado(schema, "iris")) continue;
    if (await irisPreparada(schema)) saida.push(schema);
  }
  return saida;
}

/**
 * A cota da IRIS (`public.iris_uso`) pode ser lida para esta empresa? A do servidor: sempre (os tokens antigos sem
 * `empresaId` continuam como eram). Outra empresa: só com `empresaId` inteiro positivo — sem ele o filtro por empresa some e a
 * cota do REP e o teto do mês somariam o consumo de todas as empresas.
 */
export function cotaPorEmpresaValida(
  schema: string,
  empresaId: unknown,
): boolean {
  if (ehTenantDoServidor(schema)) return true;
  return (
    typeof empresaId === "number" &&
    Number.isInteger(empresaId) &&
    empresaId > 0
  );
}

/** Só para teste. */
export const zerarCacheDoPreparoIris = (): void => {
  cache.clear();
  emVoo.clear();
};
