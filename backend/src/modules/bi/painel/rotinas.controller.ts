/** As abas fixas do BI (substitui `rotinas.functions.ts` do repone-bi). Schema do env; cache de 60 s; limite de 30/min por pessoa. */
import type { Request, Response } from "express";

import { dentroDoLimite } from "../motor/chart/limite";
import {
  chaveDoFiltro,
  lerFiltroDoPedido,
  lerMetricaDoPedido,
  lerPedidoDaRotina,
} from "../motor/rotinas/entrada";
import { criarFonteDeRotinas } from "../motor/rotinas/fonte.server";
import { montarResumo, montarRotina } from "../motor/rotinas/montar";
import type { ResumoDaAba, Rotina } from "../motor/rotinas/tipos";
import {
  MSG_DEGRADADA,
  MSG_MUITOS,
  lembrar,
  lerDoCache,
  lerPedido,
  prepararHandler,
  quemE,
  responderFalha,
} from "./comum";

export async function resumoDasAbasHandler(req: Request, res: Response): Promise<void> {
  const schema = prepararHandler(req, res);
  if (!schema) return;
  const pedido = lerPedido(res, () => ({
    filtro: lerFiltroDoPedido(req.body),
    metrica: lerMetricaDoPedido(req.body),
  }));
  if (!pedido) return;
  const { filtro, metrica } = pedido;
  try {
    const chave = `resumo:${schema}:${chaveDoFiltro(filtro)}:${metrica}`;
    const hit = lerDoCache<{ abas: ResumoDaAba[] }>(chave);
    if (hit) return void res.json({ dadosReais: true, ok: true, abas: hit.abas });
    const { emp, sub } = quemE(req);
    if (!dentroDoLimite(`rot:${emp}:${sub}`))
      return void res.json({ dadosReais: true, ok: false, erro: MSG_MUITOS });
    const t0 = Date.now();
    // Resumo com leitura que falhou NÃO vai ao cache: a próxima chamada tenta de novo (e a tela avisa).
    const { abas, degradada } = await lembrar(
      chave,
      async () => {
        let falhou = false;
        const abas = await montarResumo(
          criarFonteDeRotinas(schema),
          filtro,
          () => {
            falhou = true;
          },
          metrica,
        );
        return { abas, degradada: falhou };
      },
      (v) => !v.degradada,
    );
    console.info(`[bi] ${JSON.stringify({ rota: "resumo", ms: Date.now() - t0, degradada })}`);
    res.json({
      dadosReais: true,
      ok: true,
      abas,
      ...(degradada ? { degradada: true, aviso: MSG_DEGRADADA } : {}),
    });
  } catch (e) {
    if (e instanceof Error && e.name !== "ErroDeConsulta")
      console.warn(`[bi] resumo falhou: ${e.name}`);
    responderFalha(res, e);
  }
}

export async function carregarRotinaHandler(req: Request, res: Response): Promise<void> {
  const schema = prepararHandler(req, res);
  if (!schema) return;
  const pedido = lerPedido(res, () => lerPedidoDaRotina(req.body));
  if (!pedido) return;
  try {
    const chave = `rotina:${schema}:${pedido.id}:${chaveDoFiltro(pedido.filtro)}:${pedido.metrica}`;
    const hit = lerDoCache<Rotina>(chave);
    if (hit) return void res.json({ dadosReais: true, ok: true, rotina: hit });
    const { emp, sub } = quemE(req);
    // Aba desligada não consulta nada, então não gasta vaga do limite.
    if (
      pedido.id !== "equipe" &&
      pedido.id !== "sell_in_out" &&
      !dentroDoLimite(`rot:${emp}:${sub}`)
    )
      return void res.json({ dadosReais: true, ok: false, erro: MSG_MUITOS });
    const t0 = Date.now();
    // Aba com cartão que falhou (`degradada`) NÃO vai ao cache: um erro passageiro não vale 60 s para a empresa inteira.
    const rotina = await lembrar(
      chave,
      () => montarRotina(pedido.id, criarFonteDeRotinas(schema), pedido.filtro, pedido.metrica),
      (r) => !r.degradada,
    );
    // Só a forma e o tempo: nada de valor, nome de cliente ou número de venda.
    console.info(
      `[bi] ${JSON.stringify({ id: pedido.id, cartoes: rotina.cartoes.length, ms: Date.now() - t0 })}`,
    );
    res.json({
      dadosReais: true,
      ok: true,
      rotina,
      ...(rotina.degradada ? { degradada: true, aviso: MSG_DEGRADADA } : {}),
    });
  } catch (e) {
    if (e instanceof Error && e.name !== "ErroDeConsulta")
      console.warn(`[bi] rotina falhou: ${e.name}`);
    responderFalha(res, e);
  }
}
