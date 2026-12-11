/**
 * O BI ESTÁ PREPARADO PARA ESTA EMPRESA? (war game `tenant-por-cnpj`; `bi` em `MODULOS_COM_PREPARO_POR_TENANT`.)
 *
 * Liberar `bi` para uma empresa em `TENANT_MODULOS_LIBERADOS` só abre a porta se o preparo do banco existir. A conferência é
 * feita COM O PRÓPRIO LOGIN DE LEITURA DA EMPRESA (`repone_bi_<schema>`, o mesmo do painel), nunca com o da empresa do servidor:
 *  - o login da conexão É o papel esperado (`current_user = repone_bi_<schema>`): modo `papel-compartilhado` (um login para
 *    todas as empresas) NÃO serve a empresa nova, porque um login só enxergaria o BI de todas — recusa;
 *  - o papel não é superusuário nem `bypassrls`;
 *  - o papel tem USAGE no schema da empresa e SELECT nos 7 objetos que o BI lê (`OBJETOS_DO_BI`: `vw_vendas` e as outras 4 views
 *    mais as 2 views materializadas `mv_vendas_pedido*`), todos existindo;
 *  - nenhum dos 7 depende de relação de OUTRO schema (`pg_rewrite`/`pg_depend`), salvo as tabelas de referência
 *    compartilhadas `public.cidades` e `public.area_atu`, nem chama função fora do schema da empresa e do `pg_catalog`.
 * Qualquer dúvida (sem senha configurada, banco fora, fila cheia, prazo) = NÃO preparado: o módulo fica fechado (falha fechada).
 * Resposta guardada por pouco tempo (positiva 60 s; negativa 15 s; falha de leitura 5 s) e uma só sonda em voo por empresa.
 * O schema vem do token (validado pelo `authMiddleware`); aqui só se confere o formato.
 */
import { lerLiberacao, moduloLiberado } from "../../config/modulosLiberados";
import {
  ehTenantDoServidor,
  modoTenant,
  tenantAceito,
} from "../../config/tenant";
import {
  SCHEMA_VALIDO,
  ErroDeConsulta,
  consultar,
  fonteConfigurada,
  usuarioDoTenant,
} from "./painel/acesso";

export const TTL_PREPARO_OK_MS = 60_000;
export const TTL_PREPARO_NAO_MS = 15_000;
export const TTL_PREPARO_ERRO_MS = 5_000;

/** Os 7 objetos que o login do BI lê (views e views materializadas); a lista também mora, embutida, na sonda. */
export const OBJETOS_DO_BI: readonly string[] = [
  "vw_vendas",
  "vw_config_bi",
  "vw_vendedor_industria",
  "vw_metas",
  "vw_clientes_contato",
  "mv_vendas_pedido",
  "mv_vendas_pedido_grupo",
];

/**
 * Uma linha: papel certo, sem poder extra, uso do schema, existência e leitura dos 7 objetos do BI e dependências deles
 * (parâmetros: schema, papel esperado). Só catálogo; a lista dos 7 objetos vai no texto (mesma de `OBJETOS_DO_BI`).
 */
export const SONDA_DO_PREPARO = `select
  current_user::text = $2::text as papel,
  coalesce((select not (r.rolsuper or r.rolbypassrls) from pg_roles r where r.rolname = current_user), false) as sem_poder,
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    join pg_rewrite w on w.ev_class = c.oid
    join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = w.oid and d.refclassid = 'pg_class'::regclass
    join pg_class rc on rc.oid = d.refobjid
    join pg_namespace rn on rn.oid = rc.relnamespace
    where n.nspname = $1::text and c.relkind in ('v', 'm')
      and c.relname = any(array['vw_vendas', 'vw_config_bi', 'vw_vendedor_industria', 'vw_metas', 'vw_clientes_contato', 'mv_vendas_pedido', 'mv_vendas_pedido_grupo']::text[])
      and rc.oid <> c.oid
      and rn.nspname not in ($1::text, 'pg_catalog', 'information_schema')
      and not (rn.nspname = 'public' and rc.relname in ('cidades', 'area_atu'))) as dependencias_externas,
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    join pg_rewrite w on w.ev_class = c.oid
    join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = w.oid and d.refclassid = 'pg_proc'::regclass
    join pg_proc fp on fp.oid = d.refobjid
    join pg_namespace fn on fn.oid = fp.pronamespace
    where n.nspname = $1::text and c.relkind in ('v', 'm')
      and c.relname = any(array['vw_vendas', 'vw_config_bi', 'vw_vendedor_industria', 'vw_metas', 'vw_clientes_contato', 'mv_vendas_pedido', 'mv_vendas_pedido_grupo']::text[])
      and fn.nspname not in ($1::text, 'pg_catalog')) as funcoes_externas,
  coalesce((select has_schema_privilege(current_user, n.oid, 'USAGE') from pg_namespace n where n.nspname = $1::text), false) as uso,
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = $1::text and c.relkind in ('v', 'm')
      and c.relname = any(array['vw_vendas', 'vw_config_bi', 'vw_vendedor_industria', 'vw_metas', 'vw_clientes_contato', 'mv_vendas_pedido', 'mv_vendas_pedido_grupo']::text[])) as objetos,
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = $1::text and c.relkind in ('v', 'm')
      and c.relname = any(array['vw_vendas', 'vw_config_bi', 'vw_vendedor_industria', 'vw_metas', 'vw_clientes_contato', 'mv_vendas_pedido', 'mv_vendas_pedido_grupo']::text[])
      and has_table_privilege(current_user, c.oid, 'SELECT')) as objetos_lidos`;

const cache = new Map<string, { ate: number; ok: boolean }>();
const emVoo = new Map<string, Promise<boolean>>();

async function sondar(schema: string): Promise<{ ok: boolean; ttl: number }> {
  try {
    // Outra empresa SEMPRE usa o login próprio (acesso.ts), seja qual for BI_DB_MODO; a sonda confere `current_user`.
    const papel = usuarioDoTenant(schema);
    const l = (await consultar(schema, SONDA_DO_PREPARO, [schema, papel]))[0];
    const ok =
      l?.["papel"] === true &&
      l?.["sem_poder"] === true &&
      Number(l?.["dependencias_externas"]) === 0 &&
      Number(l?.["funcoes_externas"]) === 0 &&
      l?.["uso"] === true &&
      Number(l?.["objetos"]) === OBJETOS_DO_BI.length &&
      Number(l?.["objetos_lidos"]) === OBJETOS_DO_BI.length;
    return { ok, ttl: ok ? TTL_PREPARO_OK_MS : TTL_PREPARO_NAO_MS };
  } catch (e) {
    // Config (sem senha/login recusado) não muda em segundos; fila cheia/prazo/banco: tenta de novo logo.
    const config = e instanceof ErroDeConsulta && e.motivo === "config";
    return {
      ok: false,
      ttl: config ? TTL_PREPARO_NAO_MS : TTL_PREPARO_ERRO_MS,
    };
  }
}

/**
 * `true` só se o preparo do BI da empresa foi CONFERIDO agora há pouco. A empresa do servidor não passa por aqui (sempre
 * pronta, comportamento de antes); schema fora do formato = `false`.
 */
export function biPreparado(schema: string): Promise<boolean> {
  if (ehTenantDoServidor(schema)) return Promise.resolve(true);
  if (
    typeof schema !== "string" ||
    !SCHEMA_VALIDO.test(schema) ||
    !fonteConfigurada()
  )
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
 * As empresas (fora a do servidor) com `bi` liberado E preparado: o que o refresh agendado atualiza além da empresa do servidor.
 * Lê a liberação a cada chamada; sem `TENANT_POR_REQUISICAO=on` não há outra empresa. Não preparada = fica de fora.
 */
export async function empresasComBiParaRefresh(): Promise<string[]> {
  if (modoTenant() !== "on") return [];
  const saida: string[] = [];
  for (const schema of lerLiberacao().keys()) {
    /* Empresa fora de `TENANTS_HABILITADOS` não entra no login: nenhum trabalho de fundo, nenhuma sonda. */
    if (!tenantAceito(schema)) continue;
    if (ehTenantDoServidor(schema) || !moduloLiberado(schema, "bi")) continue;
    if (await biPreparado(schema)) saida.push(schema);
  }
  return saida;
}

/** Só para teste. */
export const zerarCacheDoPreparo = (): void => {
  cache.clear();
  emVoo.clear();
};
