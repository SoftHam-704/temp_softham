/**
 * "Peça em português" (substitui `interpretar.functions.ts`). O servidor só repassa a frase (já mascarada pela casca) ao
 * interpretador e devolve as ESCOLHAS; nunca SQL. Limite de 30/min por pessoa (helper compartilhado). Desligado por padrão:
 * só responde quando `BI_PECA_EM_PORTUGUES=1` (a fase F4 liga); desligado, devolve "sem chave" e a casca segue pelos seletores.
 */
import type { Request, Response } from "express";

import { criarLimiteTaxa } from "../../../shared/limiteTaxa";
import { consultarJev } from "../motor/chart/jev.server";
import { lerEnv } from "../motor/lerEnv";
import { quemE } from "./comum";

const limite = criarLimiteTaxa({ limite: 30 });

export async function perguntarHandler(req: Request, res: Response): Promise<void> {
  const frase = (req.body as { frase?: unknown } | null)?.frase;
  if (typeof frase !== "string" || frase.trim().length < 3)
    return void res
      .status(400)
      .json({ ok: false, erro: "Escreva o pedido com pelo menos 3 letras." });
  if (lerEnv("BI_PECA_EM_PORTUGUES") !== "1") return void res.json({ ok: false, classe: "sem_chave" });
  const { emp, sub } = quemE(req);
  if (limite.excedeu(`conv:${emp}:${sub}`))
    return void res.status(429).json({ ok: false, classe: "teto_minuto" });
  res.json(await consultarJev(frase.trim().slice(0, 300)));
}

/** Só para teste. */
export const zerarLimiteDaConversa = (): void => limite.zerar();
