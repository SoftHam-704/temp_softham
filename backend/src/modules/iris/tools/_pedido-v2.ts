/**
 * APOIO COMUM às tools da IRIS sobre os PEDIDOS V2 (F11 do war game `war-games/pedido-insert-edit/`).
 *
 * As cinco tools da F11 (`pedidos_a_transmitir`, `historico_de_envios`, `envios_pendentes_de_decisao`,
 * `explicar_preco_item`, `preparar_rascunho_pedido`) leem tabelas que só existem no schema de ENSAIO hoje
 * (`pedido_evento`, `pedido_transmissao`, `pedido_envio`, `pedido_rascunho`, `itens_ped.ite_motivo_preco`). O
 * `softhamdev` (produção do V2) NÃO as tem, e não pode quebrar. Por isso toda tool passa por `abrirPedidoV2` ANTES de
 * qualquer SQL de negócio, na ordem:
 *
 *   1. interruptor `IRIS_TOOLS_PEDIDO_V2` (desligado por padrão: é a recuperação da ficha da F11 — desligar = sair do ar);
 *   2. contexto da IRIS (tenant + vendedor) e sessão identificada;
 *   3. o tenant do TOKEN é o do pool (mesma razão do `requireLabTenant`: o pool fixa o `search_path`);
 *   4. SONDA do catálogo SEM cache (`shared/catalogo.ts`): faltou tabela/coluna = «ainda não disponível neste ambiente»;
 *   5. permissão de TELA de Pedidos (`requirePermission`, a mesma matriz das rotas; a RBO tranca Pedidos por grupo).
 *
 * ── ESCOPO (S-23, D-11) ───────────────────────────────────────────────────
 * O request entregue às tools é SEMPRE `comoPessoal(...)`: a carteira é a do vendedor ligado ao usuário, ignorando o
 * papel e o interruptor da empresa — gerente vê a carteira DELE. O chat já manda pessoal; aqui se reforça (um chamador
 * que esqueça não abre a empresa inteira). Pedido fora da carteira responde EXATAMENTE como pedido inexistente.
 */
import { schemaAtual } from "../../../config/tenant";
import type { Request, Response } from "express";
import { db } from "../../../shared/db";
import { colunaExiste, tabelaExiste } from "../../../shared/catalogo";
import { comoPessoal } from "../../../shared/escopoPessoal";
import { pedidoAutoriaClause } from "../../../shared/carteira";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  temAcessoIndustria,
  type EscopoCarteira,
  type LeitorSql,
} from "../../../shared/scope";
import { requirePermission } from "../../../shared/permissoes";
import type { FlagPermissao } from "../../../shared/permissoesTelas";
import { ErroPedido } from "../../orders/pedido.tipos";
import { checkContext, ToolContext, ToolErrorResult } from "./ctx";

/** Interruptor das tools da F11. Só `"true"` liga (mesmo idioma de `IRIS_CONSULTA_LIVRE_ENABLED`). */
export function toolsDePedidoV2Ligadas(): boolean {
  return process.env.IRIS_TOOLS_PEDIDO_V2 === "true";
}

/** O que a tool precisa que o banco tenha (sondado SEM cache, pelo mesmo `search_path` da consulta). */
export interface RequisitosDoCatalogo {
  tabelas: readonly string[];
  colunas?: readonly (readonly [tabela: string, coluna: string])[];
}

export type AberturaPedidoV2 =
  { ok: true; req: Request } | { ok: false; resposta: ToolErrorResult };

const DICA_INDISPONIVEL =
  "Diga ao REP que isso ainda não está disponível aqui; ele confere na janela de Pedidos.";

export const RESPOSTA_DESLIGADA: ToolErrorResult = {
  erro: "desligada",
  mensagem: "Esta ferramenta de pedidos está desligada neste servidor.",
  dica: DICA_INDISPONIVEL,
};

export const RESPOSTA_INDISPONIVEL: ToolErrorResult = {
  erro: "indisponivel_neste_ambiente",
  mensagem:
    "Os pedidos do RepOne V2 (envio à indústria, motivo do preço, rascunhos) ainda não estão disponíveis neste ambiente.",
  dica: DICA_INDISPONIVEL,
};

/** Fora da carteira e inexistente dão a MESMA resposta (RN-42): a tool não denuncia que o pedido existe. */
export const RESPOSTA_PEDIDO_NAO_ENCONTRADO: ToolErrorResult = {
  erro: "nao_encontrado",
  mensagem: "Não encontrei esse pedido na sua carteira.",
  dica: "Confira o número do pedido (e a indústria, se ele tiver mais de uma).",
};

/**
 * Confere a permissão de TELA de Pedidos reusando o `requirePermission` (mesma matriz, cache, master e modo sombra das
 * rotas), como `permissaoDoTipoDoRascunho` faz no controlador. `ok` = pode; `negado` = 403; `indisponivel` = 503.
 */
export function telaDePedidosPermite(
  req: Request,
  flag: FlagPermissao,
): Promise<"ok" | "negado" | "indisponivel"> {
  return new Promise((resolve, reject) => {
    let status = 200;
    const res = {
      status(n: number) {
        status = n;
        return res;
      },
      json() {
        resolve(status === 403 ? "negado" : "indisponivel");
        return res;
      },
    };
    void requirePermission("pedidos", { flag })(
      req,
      res as unknown as Response,
      (err?: unknown) => (err ? reject(err) : resolve("ok")),
    );
  });
}

/**
 * Porteiro das tools da F11. Nunca lança por «ambiente sem o DDL»: responde honesto. A sonda roda pelo pool (fora de
 * transação): o `emTransacao` do pedido fixa o primário com um UPDATE em `pedido_rascunho`, que nem existe no `softhamdev`.
 */
export async function abrirPedidoV2(
  ctx: ToolContext,
  requisitos: RequisitosDoCatalogo,
  flag: FlagPermissao,
  dica: string,
): Promise<AberturaPedidoV2> {
  if (!toolsDePedidoV2Ligadas())
    return { ok: false, resposta: RESPOSTA_DESLIGADA };
  const erroCtx = checkContext(ctx, dica);
  if (erroCtx) return { ok: false, resposta: erroCtx };
  const base = ctx.request;
  if (!base?.user?.userId) {
    return {
      ok: false,
      resposta: {
        erro: "sem_sessao",
        mensagem:
          "Não consigo consultar pedidos sem a sua sessão identificada.",
        dica: "Entre de novo no sistema e repita o pedido.",
      },
    };
  }
  /* O pool lê o schema de `schemaAtual()`; o token (e o contexto da IRIS) tem de ser desse mesmo tenant. */
  const doToken = (base.user.schema ?? "").trim();
  if (!doToken || doToken !== schemaAtual() || ctx.tenantSchema !== doToken) {
    return { ok: false, resposta: RESPOSTA_INDISPONIVEL };
  }
  const req = comoPessoal(base);
  const consulta = db(req).query as unknown as Parameters<
    typeof tabelaExiste
  >[0];
  for (const t of requisitos.tabelas) {
    if (!(await tabelaExiste(consulta, t)))
      return { ok: false, resposta: RESPOSTA_INDISPONIVEL };
  }
  for (const [t, c] of requisitos.colunas ?? []) {
    if (!(await colunaExiste(consulta, t, c)))
      return { ok: false, resposta: RESPOSTA_INDISPONIVEL };
  }
  const tela = await telaDePedidosPermite(req, flag);
  if (tela !== "ok") {
    return {
      ok: false,
      resposta:
        tela === "negado"
          ? {
              erro: "sem_permissao",
              mensagem:
                "Seu grupo de usuário não tem acesso à tela de Pedidos, então eu também não mexo nisso.",
              dica: "Quem cuida dos acessos da empresa pode liberar a tela de Pedidos para o seu grupo.",
            }
          : {
              erro: "permissoes_indisponiveis",
              mensagem:
                "Não consegui conferir suas permissões agora. Tente de novo em instantes.",
              dica: "Tente de novo em instantes.",
            },
    };
  }
  return { ok: true, req };
}

/**
 * Erro do serviço de pedidos → resposta da tool. 404 de qualquer tipo vira a resposta ÚNICA de «não encontrado» (fora
 * da carteira = inexistente); tenant sem escrita = indisponível; o resto de 4xx sai com a mensagem do servidor (já em
 * PT-BR). Qualquer outra coisa é defeito e sobe (o laço da IRIS registra e responde «falhou»).
 */
export function respostaDoErroDePedido(e: unknown): ToolErrorResult {
  if (e instanceof ErroPedido) {
    if (e.http === 404) return RESPOSTA_PEDIDO_NAO_ENCONTRADO;
    if (e.codigo === "TENANT_NAO_AUTORIZADO") return RESPOSTA_INDISPONIVEL;
    if (e.http >= 400 && e.http < 500) {
      return {
        erro: e.codigo.toLowerCase(),
        mensagem: e.message,
        dica: "Repasse a mensagem ao REP com as suas palavras.",
      };
    }
  }
  throw e;
}

/** O escopo da carteira na MESMA conexão (request pessoal: D-11) e o filtro de indústria que o resto do pedido usa. */
export async function escopoNaConexao(
  req: Request,
  cx: LeitorSql,
): Promise<{
  escopo: EscopoCarteira;
  industriaVisivel: (industria: number) => Promise<boolean>;
}> {
  const user = req.user!;
  const escopo = await escopoDeCarteira(
    user.userId,
    user.role,
    cx,
    opcoesDeEscopo(req),
  );
  const memo = new Map<number, boolean>();
  return {
    escopo,
    industriaVisivel: async (industria) => {
      if (!memo.has(industria)) {
        memo.set(
          industria,
          await temAcessoIndustria(user.userId, user.role, industria, req, cx),
        );
      }
      return memo.get(industria)!;
    },
  };
}

/**
 * As indústrias em que o pedido `numero` existe DENTRO da carteira (autoria `pedidoAutoriaClause` + indústria no escopo,
 * como o K3 do serviço). Fora da carteira some da lista — e quem chama responde «não encontrado», igual a inexistente.
 */
export async function industriasDoPedido(
  req: Request,
  cx: LeitorSql,
  numero: string,
): Promise<{ id: number; nome: string }[]> {
  const { escopo, industriaVisivel } = await escopoNaConexao(req, cx);
  const params: unknown[] = [numero];
  const autoria = await pedidoAutoriaClause(req, params, "p", {
    escopo,
    leitor: cx,
  });
  const r = await cx.query(
    `SELECT p.ped_industria::int AS id, COALESCE(NULLIF(btrim(f.for_nomered), ''), f.for_nome) AS nome
       FROM pedidos p LEFT JOIN fornecedores f ON f.for_codigo = p.ped_industria
      WHERE p.ped_pedido = $1 AND (TRUE${autoria})
      ORDER BY p.ped_industria`,
    params,
  );
  const visiveis: { id: number; nome: string }[] = [];
  for (const l of r.rows as { id: number; nome: string | null }[]) {
    if (await industriaVisivel(l.id))
      visiveis.push({ id: l.id, nome: l.nome ?? String(l.id) });
  }
  return visiveis;
}

/** Número do pedido como o REP digita (`ZA000123`): só letras/dígitos, até 20. Nada mais vira parâmetro de SQL. */
export function numeroDoPedido(v: unknown): string | null {
  const s = String(v ?? "")
    .trim()
    .toUpperCase();
  return /^[A-Z0-9]{1,20}$/.test(s) ? s : null;
}

/** Código inteiro positivo (cliente, indústria) que cabe em `int`; `undefined`/`null` = não informado. */
export function codigoOpcional(v: unknown): number | null | "invalido" {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= 2_147_483_647 ? n : "invalido";
}

/** `2026-11-24T10:05:00` → `24/11/2026 10:05` (o horário já vem no fuso de São Paulo do SQL). */
export function quandoBR(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(iso);
  if (!m) return iso;
  return m[4]
    ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`
    : `${m[3]}/${m[2]}/${m[1]}`;
}

/** `"12.000"` → `"12"`; `"1.500"` → `"1,5"` (quantidade como o REP lê). */
export function quantidadeLegivel(t: string | null | undefined): string {
  const s = String(t ?? "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return s;
  return (s.includes(".") ? s.replace(/\.?0+$/, "") : s).replace(".", ",");
}

/**
 * `"1234.5"` → `"R$ 1.234,50"` (o servidor manda texto decimal; a IRIS só repete). NÃO arredonda: o item antigo do V1 tem
 * preço de 3 casas e é mostrado como está (o V2 grava sempre 2).
 */
export function reais(t: string | null | undefined): string | null {
  const s = String(t ?? "").trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const dec = (m[3] ?? "").padEnd(2, "0");
  const milhar = m[2]!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${m[1]}R$ ${milhar},${dec}`;
}
