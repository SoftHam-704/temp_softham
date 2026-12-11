/** Opções e rótulos dos seletores globais (substitui `filtros.functions.ts`). Cache de 60 s e limite de 60/min por pessoa. */
import type { Request, Response } from "express";

import { consultar } from "./acesso";
import { recorteDe, type RecorteGlobal } from "../motor/rotinas/periodo";
import { lerDia } from "../motor/descobertas/tempo";
import {
  consultaDeOpcoes,
  consultaDeRotulos,
  consultaUltimoDia,
  itensDeOpcoes,
  lerPedidoDeOpcoes,
  querPeriodo,
  rotulosDeLinhas,
  type ItemDeOpcao,
  type RotulosDoFiltro,
} from "../motor/filtros/consultas";
import { lerFiltroGlobal } from "../motor/filtros/entrada";
import { ChaveDeCache, limiteDosSlicers } from "../motor/filtros/limite";
import type { FiltroGlobal } from "../motor/filtros/tipos";
import {
  MSG_MUITOS,
  lembrar,
  lerDoCache,
  lerPedido,
  prepararHandler,
  quemE,
  responderFalha,
} from "./comum";

interface Lista {
  itens: ItemDeOpcao[];
  truncado: boolean;
}

export async function opcoesDoFiltroHandler(req: Request, res: Response): Promise<void> {
  const schema = prepararHandler(req, res);
  if (!schema) return;
  const data = lerPedido(res, () => lerPedidoDeOpcoes(req.body));
  if (!data) return;
  const chave = ChaveDeCache.opcoes(schema, data.dim, data.filtro, data.busca);
  const hit = lerDoCache<Lista>(chave);
  if (hit) return void res.json({ dadosReais: true, ok: true, ...hit });
  const { emp, sub } = quemE(req);
  if (!limiteDosSlicers(`slc:${emp}:${sub}`))
    return void res.json({ dadosReais: true, ok: false, erro: MSG_MUITOS });
  try {
    const valor = await lembrar<Lista>(chave, async () => {
      let recorte: RecorteGlobal | null = null;
      if (querPeriodo(data.filtro)) {
        const qd = consultaUltimoDia(schema);
        const ud = lerDia(
          String((await consultar(schema, qd.sql, qd.params, qd.fallback))[0]?.["ud"] ?? ""),
        );
        if (!ud) return { itens: [], truncado: false };
        recorte = recorteDe(data.filtro, ud);
        if (recorte.vazio) return { itens: [], truncado: false };
      }
      const q = consultaDeOpcoes(schema, data, recorte);
      return itensDeOpcoes(data.dim, await consultar(schema, q.sql, q.params, q.fallback));
    });
    res.json({ dadosReais: true, ok: true, ...valor });
  } catch (e) {
    console.warn(`[bi] opções de filtro falhou: ${e instanceof Error ? e.name : "erro"}`);
    responderFalha(res, e);
  }
}

type PedidoDeRotulos = Pick<FiltroGlobal, "industria" | "cliente" | "vendedor">;
function lerPedidoDeRotulos(entrada: unknown): PedidoDeRotulos {
  if (typeof entrada !== "object" || entrada === null || Array.isArray(entrada))
    throw new Error("Pedido inválido.");
  for (const k of Object.keys(entrada))
    if (k !== "industria" && k !== "cliente" && k !== "vendedor")
      throw new Error("Pedido inválido.");
  const f = lerFiltroGlobal(entrada);
  const out: PedidoDeRotulos = {};
  if (f.industria) out.industria = f.industria;
  if (f.cliente) out.cliente = f.cliente;
  if (f.vendedor) out.vendedor = f.vendedor;
  return out;
}

export async function rotulosDoFiltroHandler(req: Request, res: Response): Promise<void> {
  const schema = prepararHandler(req, res);
  if (!schema) return;
  const data = lerPedido(res, () => lerPedidoDeRotulos(req.body));
  if (!data) return;
  const chave = ChaveDeCache.rotulos(schema, data);
  const hit = lerDoCache<RotulosDoFiltro>(chave);
  if (hit) return void res.json({ dadosReais: true, ok: true, rotulos: hit });
  const { emp, sub } = quemE(req);
  if (!limiteDosSlicers(`slc:${emp}:${sub}`))
    return void res.json({ dadosReais: true, ok: false, erro: MSG_MUITOS });
  try {
    const rotulos = await lembrar<RotulosDoFiltro>(chave, async () => {
      const q = consultaDeRotulos(schema, data);
      return rotulosDeLinhas(data, q ? await consultar(schema, q.sql, q.params, q.fallback) : []);
    });
    res.json({ dadosReais: true, ok: true, rotulos });
  } catch (e) {
    console.warn(`[bi] rótulos falhou: ${e instanceof Error ? e.name : "erro"}`);
    responderFalha(res, e);
  }
}
