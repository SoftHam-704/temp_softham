/**
 * `GET /oportunidades/cliente` — Mapa de Oportunidades: o que os outros clientes da indústria compram e este não.
 * `GET /oportunidades/leitura`  — a leitura da IRIS sobre o mesmo mapa (a visão que ninguém vê).
 * SQL: `oportunidades.sql.ts` (provado contra o cubo de Vendas em `scripts/prove-oportunidades.ts`); regras: `.service.ts`.
 *
 * ESCOPO (o mesmo do Portfólio): REP vê SÓ cliente da própria carteira; a indústria precisa estar na carteira dele.
 * Leitura pura: transação READ ONLY + timeout. Um cliente por vez. Liberado a TODOS os tenants (o V1 só liberava a dois).
 * A leitura da IRIS recalcula os fatos no servidor — nunca confia em número vindo do navegador.
 */
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { temAcessoIndustria } from "../../shared/scope";
import {
  ErroDePedido,
  ehData,
  garantirClienteNoEscopo,
  inteiro,
} from "../portfolio/portfolio.controller";
import { SQL_OPORTUNIDADES } from "./oportunidades.sql";
import {
  MIN_CLIENTES_MERCADO,
  MIN_MESES_PERIODO,
  mesesDoPeriodo,
  organizarOportunidades,
  type LinhaOportunidade,
} from "./oportunidades.service";
import { fatosParaIris, lerOportunidadesComIris } from "./oportunidades.iris";

async function montar(req: Request) {
  const cliente = inteiro(req.query.cliente);
  const industria = inteiro(req.query.industria);
  const de = req.query.de;
  const ate = req.query.ate;
  const ufPedida =
    typeof req.query.uf === "string" ? req.query.uf.trim().toUpperCase() : "";
  const comCatalogo = req.query.catalogo === "true";
  // "" = o mercado todo · "_DELE" = a UF do próprio cliente · "SP" etc. = uma UF qualquer (o filtro de UF do V1)
  if (ufPedida !== "" && ufPedida !== "_DELE" && !/^[A-Z]{2}$/.test(ufPedida))
    throw new ErroDePedido("UF inválida.");
  if (cliente === null)
    throw new ErroDePedido("Informe o cliente (número inteiro).");
  if (industria === null)
    throw new ErroDePedido("Informe a indústria (número inteiro).");
  if (!ehData(de) || !ehData(ate))
    throw new ErroDePedido("Informe o período em AAAA-MM-DD (de e ate).");
  if (de > ate)
    throw new ErroDePedido("O período está invertido: de é depois de ate.");
  if (mesesDoPeriodo(de, ate) < MIN_MESES_PERIODO)
    throw new ErroDePedido(
      `Escolha um período de pelo menos ${MIN_MESES_PERIODO} meses: o ritmo do mercado não se mede em menos.`,
    );

  if (!(await temAcessoIndustria(req.user?.userId, req.user?.role, industria, req)))
    throw new ErroDePedido("Esta indústria não está na sua carteira.", 403);
  await garantirClienteNoEscopo(req, cliente);

  const t0 = Date.now();
  const lido = await db(req).transaction(async (client) => {
    await client.query("SET TRANSACTION READ ONLY");
    await client.query("SET LOCAL statement_timeout = '20s'");
    const c = await client.query(
      `SELECT COALESCE(NULLIF(btrim(cli_nomred), ''), btrim(cli_nome)) AS nome, NULLIF(UPPER(btrim(cli_uf)), '') AS uf
         FROM clientes WHERE cli_codigo = $1`,
      [cliente],
    );
    const ufDele = (c.rows[0]?.uf as string | null) ?? null;
    const ufMercado =
      ufPedida === "_DELE" ? ufDele : ufPedida === "" ? null : ufPedida;
    const rows = (
      await client.query(SQL_OPORTUNIDADES, [
        industria,
        cliente,
        de,
        ate,
        ufMercado,
        comCatalogo,
      ])
    ).rows as LinhaOportunidade[];
    // a tabela de preço DESTE cliente nesta indústria: o front a passa ao resolvedor único de preço
    const t = await client.query(
      "SELECT NULLIF(btrim(cli_tabela), '') AS tabela FROM cli_ind WHERE cli_codigo = $1 AND cli_forcodigo = $2 LIMIT 1",
      [cliente, industria],
    );
    const f = await client.query(
      "SELECT COALESCE(NULLIF(btrim(for_nomered), ''), btrim(for_nome)) AS nome FROM fornecedores WHERE for_codigo = $1",
      [industria],
    );
    return {
      rows,
      tabela: (t.rows[0]?.tabela as string | null) ?? null,
      uf: ufDele,
      ufMercado,
      nomeCliente: (c.rows[0]?.nome as string | null) ?? `cliente ${cliente}`,
      nomeIndustria:
        (f.rows[0]?.nome as string | null) ?? `indústria ${industria}`,
    };
  });

  const { resumo, itens } = organizarOportunidades(lido.rows, de, ate);
  return {
    resumo,
    itens,
    nomeCliente: lido.nomeCliente,
    nomeIndustria: lido.nomeIndustria,
    meta: {
      tempoMs: Date.now() - t0,
      periodo: { de, ate },
      uf: lido.uf,
      ufMercado: lido.ufMercado,
      catalogo: comCatalogo,
      tabela: lido.tabela,
      minClientesMercado: MIN_CLIENTES_MERCADO,
    },
    chave: `${cliente}|${industria}|${de}|${ate}|${lido.ufMercado ?? "todas"}|${comCatalogo}`,
  };
}

function responderErro(res: Response, error: unknown, contexto: string): void {
  if (error instanceof ErroDePedido) {
    res.status(error.status).json({ success: false, message: error.message });
    return;
  }
  console.error(
    `❌ [OPORTUNIDADES] ${contexto}:`,
    error instanceof Error ? error.message : error,
  );
  res.status(500).json({
    success: false,
    message: "Não foi possível montar o mapa de oportunidades.",
  });
}

export async function oportunidadesClienteHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const m = await montar(req);
    res.json({
      success: true,
      resumo: m.resumo,
      itens: m.itens,
      meta: { ...m.meta, cliente: m.nomeCliente, industria: m.nomeIndustria },
    });
  } catch (error: unknown) {
    responderErro(res, error, "cliente");
  }
}

export async function oportunidadesLeituraHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const m = await montar(req);
    // sem nada a dizer (mercado sem lacuna), não gasta chamada de modelo
    if (
      m.resumo.criticos + m.resumo.oportunidades + m.resumo.compraPouco ===
      0
    ) {
      res.json({ success: true, leitura: null, acao: null, fallback: false });
      return;
    }
    const r = await lerOportunidadesComIris(
      m.chave,
      fatosParaIris(m.nomeCliente, m.nomeIndustria, m.resumo, m.itens),
    );
    res.json({ success: true, ...r });
  } catch (error: unknown) {
    responderErro(res, error, "leitura");
  }
}
