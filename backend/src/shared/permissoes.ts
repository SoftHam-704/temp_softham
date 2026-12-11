/**
 * Permissões por GRUPO de usuário — bloqueio no BACKEND (Hamilton, 2026-10-02: "precisa bloquear").
 *
 * Esconder item de menu é conforto; quem protege a API é este arquivo. Porte do `permissoes-menu.ts` do
 * V1 (set/2026 — 2 promotoras da RBO não podem ver Pedidos), com as correções que o recon do `dba`
 * apontou. A lista de decisões:
 *
 * ── A semântica é de LISTA DE NEGAÇÃO ──────────────────────────────────────
 * Usuário sem grupo, grupo sem linha para a tela, ou tela fora do dicionário → LIBERA. Só bloqueia o que
 * o admin escreveu. Não é "fallback de emergência": é o significado da tabela (no lab hoje há 0 grupos,
 * então ligar o bloqueio não muda nada para ninguém até alguém criar um).
 *
 * ── MASTER SEMPRE PASSA (role >= 3) ────────────────────────────────────────
 * Impede o admin de se trancar para fora. Gerência (2) PODE ser limitada (decisão do Hamilton).
 *
 * ── O que MUDA em relação ao V1 ────────────────────────────────────────────
 *   · Erro de leitura NÃO libera: usa o último mapa conhecido (até 10 min); sem nenhum, 503 para quem não
 *     é master. Fail-open num soluço do banco é como a promotora via Pedidos.
 *   · Default é `on` (o V1 era `shadow`: esquecer a env no deploy não bloqueava nada — o caso RBO).
 *     Rollback por tenant: `PERMISSOES_MENU_SHADOW_TENANTS=schemaA,schemaB` + `pm2 restart`.
 *   · O grupo NÃO vai no JWT: o loader resolve por `userId`. Token velho não carrega permissão velha
 *     (o V1 tinha janela de 24 h).
 *   · Duplicata de chave → vence a MAIS permissiva, de verdade (o V1 decidiu isso e nunca implementou:
 *     a última linha lida vencia, em ordem não determinística).
 *   · Multi-chave: `requirePermission(['a','b'])` libera se QUALQUER uma permite (endpoint compartilhado).
 *   · Seção invisível expande para as telas DO V2 (`SECAO_EXPANDE`), inclusive Estatísticos sob BI.
 *
 * ── Custo ──────────────────────────────────────────────────────────────────
 * O pool é pequeno e dividido com o Pgpool da frota (2 apagões). Sem cache seria +1 query em cada
 * request. Cache de 30 s por `schema:userId`; invalidado ao salvar a matriz e ao trocar o grupo de alguém
 * (por processo: em cluster, outra instância fica até 30 s defasada — aceitável).
 */
import { NextFunction, Request, RequestHandler, Response } from "express";
import { query as queryPadrao } from "../config/db";
import { LEVEL, levelOf } from "./roles";
import {
  CHAVES_CATALOGO,
  SECAO_EXPANDE,
  TELAS,
  chaveDaDescricao,
  flagDoVerbo,
  type ChaveTela,
  type FlagPermissao,
} from "./permissoesTelas";

export interface FlagsTela {
  ver: boolean;
  incluir: boolean;
  modificar: boolean;
  excluir: boolean;
}
export type MapaPermissoes = Map<ChaveTela, FlagsTela>;

/** Função de consulta injetável — é o que deixa o loader provável sem banco. */
export type Consulta = (
  sql: string,
  params?: unknown[],
) => Promise<{ rows: Array<Record<string, unknown>> }>;

export interface PermissoesDoUsuario {
  grupo: string | null;
  mapa: MapaPermissoes;
}

/** `invisivel`/`incluir`/… são booleanos ANULÁVEIS no legado: NULL = permitido. Só `false`/`true` explícitos contam. */
const negado = (v: unknown): boolean => v === false || v === "f" || v === "N";

/* ── Modo de operação ───────────────────────────────────────────────────── */

/** `on` bloqueia de verdade. Qualquer outro valor (`shadow`, `off`) só registra e deixa passar. Lido a cada request. */
export function modoPermissoes(schema?: string): "on" | "shadow" {
  const v = String(process.env.PERMISSOES_MENU ?? "on").toLowerCase();
  if (v !== "on") return "shadow";
  const lista = String(process.env.PERMISSOES_MENU_SHADOW_TENANTS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (schema && lista.includes(schema.toLowerCase())) return "shadow";
  return "on";
}

/* ── Leitura e interpretação ────────────────────────────────────────────── */

const SQL_CARREGAR = `
  SELECT u.grupo, m.descricao, m.invisivel, m.incluir, m.modificar, m.excluir
    FROM user_nomes u
    LEFT JOIN user_menu_superior m ON m.grupo = u.grupo
   WHERE u.codigo = $1`;

/** Linhas cruas → mapa chave → flags, com a regra de duplicata (a MAIS permissiva) e a expansão de seção. */
export function montarMapa(
  linhas: Array<Record<string, unknown>>,
): MapaPermissoes {
  const diretas = new Map<ChaveTela, FlagsTela>();
  for (const l of linhas) {
    if (l.descricao == null) continue;
    const chave = chaveDaDescricao(l.descricao);
    if (!chave) continue; // tela fora do dicionário: sem regra = libera
    /* `invisivel` é flag NEGATIVA: TRUE = escondida. NULL/false = visível. */
    const escondida =
      l.invisivel === true || l.invisivel === "t" || l.invisivel === "S";
    const f: FlagsTela = {
      ver: !escondida,
      incluir: !negado(l.incluir),
      modificar: !negado(l.modificar),
      excluir: !negado(l.excluir),
    };
    const antes = diretas.get(chave);
    diretas.set(
      chave,
      antes
        ? {
            ver: antes.ver || f.ver,
            incluir: antes.incluir || f.incluir,
            modificar: antes.modificar || f.modificar,
            excluir: antes.excluir || f.excluir,
          }
        : f,
    );
  }

  const mapa: MapaPermissoes = new Map();
  for (const [chave, f] of diretas) {
    if (!chave.startsWith("sec.")) mapa.set(chave, f);
  }
  /* Seção escondida nega as telas dela mesmo que a própria tela esteja liberada. */
  for (const [chave, f] of diretas) {
    if (!chave.startsWith("sec.") || f.ver) continue;
    for (const filha of SECAO_EXPANDE[chave] ?? []) {
      mapa.set(filha, {
        ver: false,
        incluir: false,
        modificar: false,
        excluir: false,
      });
    }
  }
  return mapa;
}

/** Tela escondida (`ver=false`) nega TODOS os verbos — não existe "não vê mas inclui". */
export function podeAcessar(
  mapa: MapaPermissoes,
  chave: ChaveTela,
  flag: FlagPermissao,
): boolean {
  const f = mapa.get(chave);
  if (!f) return true; // sem regra = libera
  if (!f.ver) return false;
  return f[flag];
}

/* ── Cache (schema:userId) ──────────────────────────────────────────────── */

interface Entrada {
  validoAte: number;
  conhecidoAte: number;
  dados: PermissoesDoUsuario;
}
const CACHE_MS = 30_000;
const ULTIMO_CONHECIDO_MS = 10 * 60_000;
const TETO_ENTRADAS = 500;
const cache = new Map<string, Entrada>();

export function invalidarCachePermissoes(): void {
  cache.clear();
}

const chaveCache = (schema: string | undefined, userId: number) =>
  `${schema ?? "-"}:${userId}`;

/**
 * Permissões do usuário. Erro de leitura: usa o último mapa conhecido (até 10 min) e, sem nenhum,
 * PROPAGA o erro — quem chama decide (o middleware responde 503; o login devolve lista vazia).
 */
export async function obterPermissoes(
  userId: number,
  schema: string | undefined,
  consulta: Consulta = queryPadrao as unknown as Consulta,
): Promise<PermissoesDoUsuario> {
  const k = chaveCache(schema, userId);
  const agora = Date.now();
  const hit = cache.get(k);
  if (hit && hit.validoAte > agora) return hit.dados;
  try {
    const r = await consulta(SQL_CARREGAR, [userId]);
    const grupoCru = r.rows[0]?.grupo;
    const grupo =
      grupoCru == null || String(grupoCru).trim() === ""
        ? null
        : String(grupoCru);
    const dados: PermissoesDoUsuario = {
      grupo,
      mapa: grupo ? montarMapa(r.rows) : new Map(),
    };
    if (cache.size >= TETO_ENTRADAS) {
      for (const [ck, v] of cache) if (v.conhecidoAte < agora) cache.delete(ck);
      if (cache.size >= TETO_ENTRADAS) cache.clear();
    }
    cache.set(k, {
      validoAte: agora + CACHE_MS,
      conhecidoAte: agora + ULTIMO_CONHECIDO_MS,
      dados,
    });
    return dados;
  } catch (err) {
    if (hit && hit.conhecidoAte > agora) {
      console.error(
        `❌ [PERM] leitura falhou, usando o último mapa conhecido (user ${userId}):`,
        (err as Error).message,
      );
      return hit.dados;
    }
    throw err;
  }
}

/** Sem cache e sem último-conhecido: para a confirmação de escrita, que decide dentro da própria transação. */
export async function lerPermissoesAgora(
  userId: number,
  consulta: Consulta,
): Promise<PermissoesDoUsuario> {
  const r = await consulta(SQL_CARREGAR, [userId]);
  const grupoCru = r.rows[0]?.grupo;
  const grupo =
    grupoCru == null || String(grupoCru).trim() === ""
      ? null
      : String(grupoCru);
  return { grupo, mapa: grupo ? montarMapa(r.rows) : new Map() };
}

/* ── Middleware ─────────────────────────────────────────────────────────── */

export interface OpcoesPermissao {
  /** Força a flag (ex.: `POST` que só LÊ → `'ver'`; `POST …/baixa` que altera → `'modificar'`). */
  flag?: FlagPermissao;
}

/** O que uma rota exige. `null` = a rota é livre (ex.: lookup de leitura de um cadastro). */
export type AlvoPermissao = {
  chaves: ChaveTela[];
  flag?: FlagPermissao;
} | null;
/** Resolve o alvo POR REQUEST: a chave e a flag dependem do caminho/verbo (ex.: catálogo × tabela de preços). */
export type ResolvedorAlvo = (req: Request) => AlvoPermissao;

/**
 * Cria o `requirePermission` sobre uma consulta (testes injetam uma falsa). Aceita UMA chave, várias
 * (endpoint compartilhado: libera se QUALQUER uma permite) ou um RESOLVEDOR por request. Depois do
 * `authMiddleware`.
 */
export function criarRequirePermission(consulta: Consulta) {
  return function requirePermission(
    alvoOuChaves: ChaveTela | ChaveTela[] | ResolvedorAlvo,
    opcoes: OpcoesPermissao = {},
  ): RequestHandler {
    const resolver: ResolvedorAlvo =
      typeof alvoOuChaves === "function"
        ? alvoOuChaves
        : () => ({
            chaves: Array.isArray(alvoOuChaves) ? alvoOuChaves : [alvoOuChaves],
            flag: opcoes.flag,
          });
    const handler = async (req: Request, res: Response, next: NextFunction) => {
      try {
        const user = req.user;
        if (!user) return next(); // sem usuário o authMiddleware já respondeu 401
        if (levelOf(user.role) >= LEVEL.MASTER) return next(); // master nunca se tranca

        const alvo = resolver(req);
        if (!alvo || alvo.chaves.length === 0) return next(); // rota livre
        const lista = alvo.chaves;
        const flag = alvo.flag ?? flagDoVerbo(req.method);
        const modo = modoPermissoes(user.schema);

        let perm: PermissoesDoUsuario;
        try {
          perm = await obterPermissoes(
            Number(user.userId),
            user.schema,
            consulta,
          );
        } catch (err) {
          console.error(
            "❌ [PERM] leitura falhou, sem mapa conhecido:",
            (err as Error).message,
          );
          if (modo === "shadow") return next();
          res.status(503).json({
            success: false,
            code: "PERMISSOES_INDISPONIVEIS",
            error: "PERMISSOES_INDISPONIVEIS",
            message:
              "Não foi possível conferir suas permissões agora. Tente de novo em instantes.",
          });
          return;
        }

        if (lista.some((c) => podeAcessar(perm.mapa, c, flag))) return next();

        if (modo === "shadow") {
          console.warn(
            `[PERM-SHADOW] bloquearia user=${user.userId} grupo=${perm.grupo} tela=${lista.join("|")} flag=${flag} ${req.method} ${req.originalUrl}`,
          );
          return next();
        }
        res.status(403).json({
          success: false,
          code: "FORBIDDEN_MENU",
          error: "FORBIDDEN_MENU",
          tela: lista[0],
          flag,
          message: "Seu grupo de usuário não tem acesso a esta tela.",
        });
      } catch (err) {
        next(err);
      }
    };
    /* Marca o handler com o que ele protege: é o que deixa a FIAÇÃO testável (rota decorada de verdade),
       em vez de confiar que alguém lembrou de pôr o middleware. `resolver` permite testar as rotas cujo
       alvo depende do caminho/verbo. */
    return Object.assign(handler, {
      permissao: {
        chaves:
          typeof alvoOuChaves === "function"
            ? []
            : (resolver({} as Request)?.chaves ?? []),
        flag: typeof alvoOuChaves === "function" ? null : (opcoes.flag ?? null),
        resolver,
      },
    });
  };
}

// Referência TARDIA ao `query` (só resolve ao consultar): importar este módulo não toca em `config/db` no carregamento.
export const requirePermission = criarRequirePermission(((...a: unknown[]) =>
  (queryPadrao as unknown as (...x: unknown[]) => unknown)(
    ...a,
  )) as unknown as Consulta);

/* ── Resumo para o login / verify (frontend esconde menu e botões) ──────── */

export interface ResumoPermissoes {
  grupo: string | null;
  /** Telas do catálogo com `ver=false` (já com seção expandida). Vazio para master. */
  telasBloqueadas: ChaveTela[];
  /** Telas visíveis em que alguma ação está negada: `{ clientes: { incluir:false, modificar:true, excluir:false } }`. */
  telasRestritas: Record<string, Omit<FlagsTela, "ver">>;
}

export const RESUMO_VAZIO: ResumoPermissoes = {
  grupo: null,
  telasBloqueadas: [],
  telasRestritas: {},
};

/**
 * Calculado pelo MESMO loader do middleware: uma verdade só, sem divergência entre menu e API.
 * Falha de leitura → resumo vazio (menu completo): o BACKEND continua barrando, então é desconforto,
 * não vazamento.
 */
export async function resumoPermissoes(
  userId: number,
  role: string | undefined,
  schema: string | undefined,
  consulta: Consulta = queryPadrao as unknown as Consulta,
): Promise<ResumoPermissoes> {
  if (levelOf(role) >= LEVEL.MASTER) return { ...RESUMO_VAZIO };
  try {
    const { grupo, mapa } = await obterPermissoes(userId, schema, consulta);
    const telasBloqueadas: ChaveTela[] = [];
    const telasRestritas: ResumoPermissoes["telasRestritas"] = {};
    for (const tela of TELAS) {
      const f = mapa.get(tela.chave);
      if (!f) continue;
      if (!f.ver) {
        telasBloqueadas.push(tela.chave);
      } else if (!f.incluir || !f.modificar || !f.excluir) {
        telasRestritas[tela.chave] = {
          incluir: f.incluir,
          modificar: f.modificar,
          excluir: f.excluir,
        };
      }
    }
    return { grupo, telasBloqueadas, telasRestritas };
  } catch (err) {
    console.error("❌ [PERM] resumo falhou:", (err as Error).message);
    return { ...RESUMO_VAZIO };
  }
}

/** Chaves do catálogo (reexport conveniente para a rota da matriz). */
export { CHAVES_CATALOGO };
