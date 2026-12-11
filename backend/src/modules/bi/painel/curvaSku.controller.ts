/** Grid de SKUs e penetração cliente × curva (substitui `curva-sku.functions.ts` e `penetracao.functions.ts`). Limite de 20/min por pessoa. */
import type { Request, Response } from "express";

import { chaveDoFiltro, lerFiltroDoPedido } from "../motor/rotinas/entrada";
import type { CurvaSkuCarregada } from "../motor/rotinas/curva-sku";
import { montarCurvaSku } from "../motor/rotinas/curva-sku.montar";
import { criarFonteDeCurvaSku } from "../motor/rotinas/curva-sku.server";
import { limiteDaPenetracao, montarNaoCompra, montarPenetracao } from "../motor/rotinas/penetracao";
import { criarFonteDePenetracao } from "../motor/rotinas/penetracao.server";
import type { NaoCompra, Penetracao } from "../motor/rotinas/penetracao.tipos";
import { MSG_MUITOS, lembrar, lerDoCache, lerPedido, prepararHandler, quemE, responderFalha } from "./comum";

/** `clienteId` inteiro positivo de 32 bits; qualquer outra coisa recusa o pedido. */
function lerClienteId(x: unknown): number {
  const v = (x as { clienteId?: unknown } | null | undefined)?.clienteId;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 2 ** 31 - 1)
    throw new Error("cliente inválido");
  return v;
}

export async function carregarCurvaSkuHandler(req: Request, res: Response): Promise<void> {
  const schema = prepararHandler(req, res);
  if (!schema) return;
  const filtro = lerPedido(res, () => lerFiltroDoPedido(req.body));
  if (!filtro) return;
  try {
    const chave = `sku:${schema}:${chaveDoFiltro(filtro)}`;
    const hit = lerDoCache<CurvaSkuCarregada>(chave);
    if (hit) return void res.json({ dadosReais: true, ok: true, curva: hit });
    const { emp, sub } = quemE(req);
    if (!limiteDaPenetracao(`sku:${emp}:${sub}`))
      return void res.json({ dadosReais: true, ok: false, erro: MSG_MUITOS });
    const t0 = Date.now();
    const curva = await lembrar(chave, () =>
      montarCurvaSku(criarFonteDeCurvaSku(schema), filtro),
    );
    console.info(`[bi] ${JSON.stringify({ rota: "curva-sku", skus: curva.skus.length, ms: Date.now() - t0 })}`);
    res.json({ dadosReais: true, ok: true, curva });
  } catch (e) {
    responderFalha(res, e);
  }
}

export async function carregarPenetracaoHandler(req: Request, res: Response): Promise<void> {
  const schema = prepararHandler(req, res);
  if (!schema) return;
  const filtro = lerPedido(res, () => lerFiltroDoPedido(req.body));
  if (!filtro) return;
  try {
    const chave = `pen:${schema}:${chaveDoFiltro(filtro)}`;
    const hit = lerDoCache<Penetracao>(chave);
    if (hit) return void res.json({ dadosReais: true, ok: true, penetracao: hit });
    const { emp, sub } = quemE(req);
    if (!limiteDaPenetracao(`pen:${emp}:${sub}`))
      return void res.json({ dadosReais: true, ok: false, erro: MSG_MUITOS });
    const penetracao = await lembrar(chave, () =>
      montarPenetracao(criarFonteDePenetracao(schema), filtro),
    );
    res.json({ dadosReais: true, ok: true, penetracao });
  } catch (e) {
    responderFalha(res, e);
  }
}

export async function carregarNaoCompraHandler(req: Request, res: Response): Promise<void> {
  const schema = prepararHandler(req, res);
  if (!schema) return;
  const ped = lerPedido(res, () => ({ filtro: lerFiltroDoPedido(req.body), clienteId: lerClienteId(req.body) }));
  if (!ped) return;
  const { filtro, clienteId } = ped;
  try {
    const chave = `nao:${schema}:${chaveDoFiltro(filtro)}:${clienteId}`;
    const hit = lerDoCache<NaoCompra>(chave);
    if (hit) return void res.json({ dadosReais: true, ok: true, naoCompra: hit });
    const { emp, sub } = quemE(req);
    if (!limiteDaPenetracao(`pen:${emp}:${sub}`))
      return void res.json({ dadosReais: true, ok: false, erro: MSG_MUITOS });
    const naoCompra = await lembrar(chave, () =>
      montarNaoCompra(criarFonteDePenetracao(schema), filtro, clienteId),
    );
    res.json({ dadosReais: true, ok: true, naoCompra });
  } catch (e) {
    responderFalha(res, e);
  }
}
