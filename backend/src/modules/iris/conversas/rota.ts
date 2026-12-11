/**
 * As TRÊS ROTAS das conversas guardadas (F6b): `GET /iris/conversas`, `GET /iris/conversas/:id` e
 * `POST /iris/conversas/:id/esconder` — §3.4 da spec.
 *
 * Porta de entrada, nesta ordem:
 *  1. interruptor desligado OU schema do token diferente do schema do tenant → **404** `{code: "nao_encontrada"}`.
 *     Igual a inexistente de propósito: não se anuncia caminho desligado, e o `search_path` do pool é fixo — responder
 *     com outro schema seria ler conversa do tenant errado.
 *  2. `podeUsarIrisChat` → **403** `IRIS_FORBIDDEN`, o mesmo gate do chat (D-09: servidor decide).
 *  3. sem vendedor vinculado e sem papel de gestão → lista **vazia**, `:id` e esconder **404** (é o `sem_escopo` do
 *     chat, com o mesmo significado: não sei de quem falar).
 *
 * O `Quem` sai de `montarQuem` — a MESMA função que o chat usa. Nenhuma conta de escopo é feita aqui.
 *
 * A fábrica recebe pool e schema por parâmetro: as rotas de produção passam `config/db` e `env.TENANT_SCHEMA`; o teste
 * passa o que quiser. Nada neste arquivo lê `.env`.
 */
import type { Request, RequestHandler, Response } from "express";
import { resolvePersonalVendedor } from "../../../shared/scope";
import { camposDePapelDoCtx } from "../ambienteRiscoIndustria";
import { podeUsarIrisChat } from "../entitlement";
import { carteiraPorVendedorDoTurno } from "../tools/_carteira-propria";
import { rotaDeConversasAtiva } from "./interruptor";
import { montarQuem } from "./quem";
import { esconderConversa, lerConversa, listarConversas } from "./servico";
import type { PoolDeConversas, Quem } from "./tipos";

export interface DependenciasDaRota {
  pool: PoolDeConversas;
  /** `env.TENANT_SCHEMA` em produção. */
  schemaDoTenant: string;
  ambiente?: NodeJS.ProcessEnv;
}

interface Contexto {
  quem: Quem;
  /** Sem carteira e sem gestão: a lista responde vazia, o `:id` e o esconder respondem 404. */
  semEscopo: boolean;
}

const naoEncontrada = (res: Response): void => {
  res.status(404).json({ code: "nao_encontrada" });
};

const indisponivel = (res: Response): void => {
  res.status(503).json({ code: "indisponivel" });
};

/** `null` = já respondi (404/403/503); o handler para ali. */
async function contexto(
  deps: DependenciasDaRota,
  req: Request,
  res: Response,
): Promise<Contexto | null> {
  const tenantSchema = (req.user?.schema ?? "").trim();
  if (
    !rotaDeConversasAtiva({
      tenantSchema,
      schemaDoTenant: deps.schemaDoTenant,
      papel: req.user?.role,
      ambiente: deps.ambiente,
    })
  ) {
    naoEncontrada(res);
    return null;
  }
  if (!podeUsarIrisChat(req.user)) {
    res.status(403).json({
      code: "IRIS_FORBIDDEN",
      message: "IRIS conversacional exige o plano de IA ativo na sua conta.",
    });
    return null;
  }
  const usuarioId = req.user?.userId;
  if (!Number.isInteger(usuarioId) || Number(usuarioId) <= 0) {
    /* Sem usuário no token não há conversa: falha fechada, sem revelar nada. */
    naoEncontrada(res);
    return null;
  }
  try {
    const vendedorId = await resolvePersonalVendedor(usuarioId);
    const papel = camposDePapelDoCtx(req);
    const semCarteira = vendedorId === null && papel.ehGestor;
    const carteiraPorVendedor = await carteiraPorVendedorDoTurno(req);
    return {
      quem: montarQuem({
        usuarioId: Number(usuarioId),
        vendedorId,
        ctx: {
          ehGestor: papel.ehGestor,
          semCarteira,
          carteiraPorVendedor,
        },
      }),
      semEscopo: vendedorId === null && !semCarteira,
    };
  } catch (e) {
    console.error(
      "❌ [iris/conversas] escopo indisponível:",
      e instanceof Error ? e.message : e,
    );
    indisponivel(res);
    return null;
  }
}

export function criarRotasDeConversas(deps: DependenciasDaRota): {
  listar: RequestHandler;
  ler: RequestHandler;
  esconder: RequestHandler;
} {
  const listar: RequestHandler = async (req, res) => {
    const cx = await contexto(deps, req, res);
    if (!cx) return;
    if (cx.semEscopo) {
      res.status(200).json({ conversas: [] });
      return;
    }
    /* `?antes=` só aceita string. Presente e de outro tipo (`?antes=a&antes=b` chega como array) é cursor inválido,
       não "primeira página": ignorar em silêncio devolveria a lista do começo com cara de continuação. */
    const bruto = req.query?.antes;
    if (bruto !== undefined && typeof bruto !== "string") {
      res.status(400).json({ code: "cursor_invalido" });
      return;
    }
    const antes = typeof bruto === "string" ? bruto : undefined;
    try {
      const r = await listarConversas(deps.pool, cx.quem, { antes });
      if (r.ok) {
        res.status(200).json(r.dados);
        return;
      }
      if (r.codigo === "cursor_invalido") {
        res.status(400).json({ code: r.codigo });
        return;
      }
      indisponivel(res);
    } catch (e) {
      console.error(
        "❌ [iris/conversas] lista indisponível:",
        e instanceof Error ? e.message : e,
      );
      indisponivel(res);
    }
  };

  const ler: RequestHandler = async (req, res) => {
    const cx = await contexto(deps, req, res);
    if (!cx) return;
    if (cx.semEscopo) {
      naoEncontrada(res);
      return;
    }
    try {
      const r = await lerConversa(deps.pool, cx.quem, req.params.id ?? "");
      if (r.ok) {
        res.status(200).json(r.dados);
        return;
      }
      if (r.codigo === "nao_encontrada") {
        naoEncontrada(res);
        return;
      }
      indisponivel(res);
    } catch (e) {
      console.error(
        "❌ [iris/conversas] leitura indisponível:",
        e instanceof Error ? e.message : e,
      );
      indisponivel(res);
    }
  };

  const esconder: RequestHandler = async (req, res) => {
    const cx = await contexto(deps, req, res);
    if (!cx) return;
    if (cx.semEscopo) {
      naoEncontrada(res);
      return;
    }
    try {
      const r = await esconderConversa(deps.pool, cx.quem, req.params.id ?? "");
      if (r.ok) {
        res.status(204).end();
        return;
      }
      if (r.codigo === "nao_encontrada") {
        naoEncontrada(res);
        return;
      }
      indisponivel(res);
    } catch (e) {
      console.error(
        "❌ [iris/conversas] esconder indisponível:",
        e instanceof Error ? e.message : e,
      );
      indisponivel(res);
    }
  };

  return { listar, ler, esconder };
}
