/**
 * Contexto do dado, opções dos seletores e gráfico livre (substitui `chart/dados.functions.ts` do repone-bi).
 * O gráfico livre NUNCA recebe SQL: recebe a spec, que o motor valida e compila com lista branca (valores sempre `$n`).
 */
import type { Request, Response } from "express";

import { consultar, consultarComFonte } from "./acesso";
import { lerCarimboDoSchema } from "../motor/chart/carimbo.server";
import { idadeEmMin } from "../motor/chart/carimbo";
import { lerSpec } from "../motor/chart/entrada";
import { dentroDoLimite } from "../motor/chart/limite";
import { ORIGEM_DO_BANCO, executarSql } from "../motor/chart/executar-sql.server";
import { fonteDe, lerFuturos, periodoDe, resultadoVazio, type ChartResult, type Futuros } from "../motor/chart/run";
import {
  consultaClientes,
  consultaContexto,
  consultaContextoFuturos,
  consultaIndustrias,
  consultaUfs,
  type Consulta,
} from "../motor/chart/sql";
import { validar } from "../motor/chart/spec";
import { filtroAtivo, type PeriodoDaOrigem } from "../motor/filtros/pergunta";
import { prepararPergunta } from "../motor/filtros/pergunta.server";
import { lerFiltroDoPedido } from "../motor/rotinas/entrada";
import { lembrar, lerPedido, prepararHandler, quemE, responderFalha } from "./comum";

export interface ContextoDoDadoReal {
  min: number;
  max: number;
  ultimoDia?: string;
  futuros?: Futuros;
  fonteDosDados?: "resumo" | "view";
  atualizadoEm?: string;
  idadeMin?: number;
}

export async function contextoDoDadoHandler(req: Request, res: Response): Promise<void> {
  const schema = prepararHandler(req, res);
  if (!schema) return;
  try {
    const base = await lembrar(`ctx:${schema}`, async () => {
      const q = consultaContexto(schema);
      const qf = consultaContextoFuturos(schema);
      const [ctx, futR] = await Promise.all([
        consultarComFonte(schema, q.sql, q.params, q.fallback),
        consultarComFonte(schema, qf.sql, qf.params, qf.fallback),
      ]);
      const r = ctx.linhas[0];
      const fonteDosDados = ctx.fonte;
      if (!r || r["mn"] == null || r["mx"] == null) return null;
      const futuros = lerFuturos(futR.linhas[0]);
      const carimbo =
        fonteDosDados === "resumo" ? await lerCarimboDoSchema(schema) : null;
      return {
        min: Number(r["mn"]),
        max: Number(r["mx"]),
        ...(r["ud"] ? { ultimoDia: String(r["ud"]) } : {}),
        ...(futuros ? { futuros } : {}),
        fonteDosDados,
        ...(carimbo ? { atualizadoEm: carimbo.quando } : {}),
      } satisfies ContextoDoDadoReal;
    });
    if (!base)
      return void res.json({ dadosReais: true, ok: false, erro: "Não há vendas na fonte de dados." });
    // a idade é medida a cada resposta (o cache de 60 s guarda só o horário do refresh)
    res.json({
      dadosReais: true,
      ok: true,
      ...base,
      ...(base.atualizadoEm ? { idadeMin: idadeEmMin(base.atualizadoEm, Date.now()) } : {}),
    });
  } catch (e) {
    responderFalha(res, e);
  }
}

export async function opcoesDeFiltroHandler(req: Request, res: Response): Promise<void> {
  const schema = prepararHandler(req, res);
  if (!schema) return;
  try {
    const dados = await lembrar(`opc:${schema}`, async () => {
      const rodar = (c: Consulta) => consultar(schema, c.sql, c.params, c.fallback);
      const [ind, uf, cli] = await Promise.all([
        rodar(consultaIndustrias(schema)),
        rodar(consultaUfs(schema)),
        rodar(consultaClientes(schema)),
      ]);
      return {
        industrias: ind.map((r) => String(r["nome"])),
        ufs: uf.map((r) => String(r["nome"])),
        clientes: cli.map((r) => ({ cod: Number(r["cod"]), nome: String(r["nome"]) })),
      };
    });
    res.json({ dadosReais: true, ok: true, ...dados });
  } catch (e) {
    responderFalha(res, e);
  }
}

export async function executarGraficoHandler(req: Request, res: Response): Promise<void> {
  const schema = prepararHandler(req, res);
  if (!schema) return;
  const dados = lerPedido(res, () => ({
    spec: lerSpec((req.body as { spec?: unknown } | null)?.spec),
    filtro: lerFiltroDoPedido(req.body),
    periodo: ((req.body as { periodo?: unknown } | null)?.periodo === "padrao"
      ? "padrao"
      : "falado") as PeriodoDaOrigem,
  }));
  if (!dados) return;
  const v = validar(dados.spec);
  if (!v.ok)
    return void res.json({ dadosReais: true, ok: false, erro: v.erros.join(" "), erros: v.erros });
  const { emp, sub } = quemE(req);
  if (!dentroDoLimite(`${emp}:${sub}`))
    return void res.json({
      dadosReais: true,
      ok: false,
      erro: "Muitos gráficos em pouco tempo. Espere um instante e tente de novo.",
    });
  const t0 = Date.now();
  try {
    let resultado: ChartResult;
    if (!filtroAtivo(dados.filtro)) resultado = await executarSql(v.spec, { schema });
    else {
      // O filtro global entra aqui, num lugar só: o que `fundirNaPergunta` declara é o que o `onde()` recebe.
      const p = await prepararPergunta(schema, v.spec, dados.filtro, dados.periodo);
      const bruto = p.bloqueado
        ? resultadoVazio({
            spec: p.spec,
            total: Object.fromEntries(p.spec.measures.map((m) => [m, null])),
            avisos: [],
            periodo: p.aplicacao.rotuloPeriodo ?? periodoDe(p.spec, null, null),
            fonte: fonteDe(
              ORIGEM_DO_BANCO,
              p.aplicacao.rotuloPeriodo ?? "sem período",
              p.aplicacao.filtrosTxt,
            ),
          })
        : await executarSql(p.spec, { schema, rotulosDoFiltro: p.rotulos });
      resultado = {
        ...bruto,
        avisos: [...bruto.avisos, ...p.avisos],
        aplicacao: { ...p.aplicacao, rotuloPeriodo: p.aplicacao.rotuloPeriodo ?? bruto.periodo },
      };
    }
    // Só a forma do pedido e o tempo: nada de valor de filtro, nome de cliente ou número de venda.
    console.info(
      `[bi] ${JSON.stringify({ rota: "grafico", kind: v.spec.kind, dims: v.spec.dims, measures: v.spec.measures, ms: Date.now() - t0, linhas: resultado.linhas.length })}`,
    );
    res.json({ dadosReais: true, ok: true, resultado });
  } catch (e) {
    responderFalha(res, e);
  }
}
