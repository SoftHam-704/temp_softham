/** As descobertas relacionadas ao gráfico (substitui `descobertas.functions.ts`). Falha NUNCA derruba a resposta principal: listas vazias. */
import type { Request, Response } from "express";

import { lerSpec } from "../motor/chart/entrada";
import { dentroDoLimite } from "../motor/chart/limite";
import { validar } from "../motor/chart/spec";
import { criarFonteSql } from "../motor/descobertas/fonte.server";
import { LENTES, descobrir, type SaidaDoMotor } from "../motor/descobertas/motor";
import * as pisos from "../motor/descobertas/pisos";
import type { Descoberta } from "../motor/engine/types";
import {
  aplicacaoDaLente,
  especDasLentes,
  filtroAtivo,
  type PeriodoDaOrigem,
} from "../motor/filtros/pergunta";
import { nomesDasIndustrias, prepararPergunta } from "../motor/filtros/pergunta.server";
import { lerFiltroDoPedido } from "../motor/rotinas/entrada";
import { lerPedido, prepararHandler, quemE } from "./comum";

const VAZIO: SaidaDoMotor = { descobertas: [], explorar: [] };

function lerIds(x: unknown): string[] {
  if (!Array.isArray(x)) return [];
  return x
    .filter((i): i is string => typeof i === "string" && i.length > 0 && i.length <= 200)
    .slice(0, 100);
}

export async function descobrirRelacionadosHandler(req: Request, res: Response): Promise<void> {
  const schema = prepararHandler(req, res);
  if (!schema) return;
  const data = lerPedido(res, () => {
    const e = (req.body ?? {}) as { spec?: unknown; jaMostradas?: unknown; periodo?: unknown };
    return {
      spec: lerSpec(e.spec),
      jaMostradas: lerIds(e.jaMostradas),
      filtro: lerFiltroDoPedido(req.body),
      periodo: (e.periodo === "padrao" ? "padrao" : "falado") as PeriodoDaOrigem,
    };
  });
  if (!data) return;
  try {
    const v = validar(data.spec);
    if (!v.ok) return void res.json(VAZIO);
    const { emp, sub } = quemE(req);
    if (!dentroDoLimite(`desc:${emp}:${sub}`)) return void res.json(VAZIO);
    const t0 = Date.now();
    let saida: SaidaDoMotor;
    if (!filtroAtivo(data.filtro))
      saida = await descobrir(v.spec, criarFonteSql(schema), { jaMostradas: data.jaMostradas });
    else {
      const p = await prepararPergunta(schema, v.spec, data.filtro, data.periodo);
      if (p.bloqueado) return void res.json(VAZIO);
      const ids = p.spec.filtros.industriaId;
      const nomes = ids?.length ? await nomesDasIndustrias(schema, ids) : null;
      const fixas = pisos.LENTES_DE_JANELA_FIXA;
      const bruta = await descobrir(especDasLentes(p.spec, nomes), criarFonteSql(schema), {
        jaMostradas: data.jaMostradas,
        ...(p.lentesRestritas ? { lentes: LENTES.filter((l) => fixas.includes(l.id)) } : {}),
      });
      const selar = (d: Descoberta): Descoberta => ({
        ...d,
        aplicacao: aplicacaoDaLente(p, fixas.includes(d.lente)),
      });
      saida = { descobertas: bruta.descobertas.map(selar), explorar: bruta.explorar.map(selar) };
    }
    console.info(
      `[bi] ${JSON.stringify({ rota: "descobertas", cartoes: saida.descobertas.length, explorar: saida.explorar.length, ms: Date.now() - t0 })}`,
    );
    res.json(saida);
  } catch (e) {
    console.warn(`[bi] descobertas falhou: ${e instanceof Error ? e.name : "erro"}`);
    res.json(VAZIO);
  }
}
