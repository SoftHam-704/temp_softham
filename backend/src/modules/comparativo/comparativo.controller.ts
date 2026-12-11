/**
 * `GET /comparativo/clientes` — Comparativo de Clientes: dois lados (clientes ou redes), uma indústria, item a item.
 * `GET /comparativo/redes`    — as redes que compraram da indústria (alimenta o seletor do escopo "rede").
 * `GET /comparativo/leitura`  — a leitura da IRIS sobre o mesmo comparativo.
 * SQL: `comparativo.sql.ts` (provado contra o cubo de Vendas em `scripts/prove-comparativo.ts`); regras: `.service.ts`.
 *
 * ESCOPO (o do Portfólio e do Oportunidades): REP vê SÓ cliente da própria carteira, nos dois lados; a indústria precisa
 * estar na carteira dele. No escopo "rede" só entram as filiais da rede que são carteira dele. Master/gerência: todos.
 * Leitura pura: transação READ ONLY + timeout. A leitura da IRIS recalcula os fatos no servidor.
 */
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { temAcessoIndustria } from "../../shared/scope";
import { escopoDoRequest, rosterDoEscopo } from "../../shared/carteira";
import {
  ErroDePedido,
  ehData,
  garantirClienteNoEscopo,
  inteiro,
} from "../portfolio/portfolio.controller";
import { SQL_REDES_DA_INDUSTRIA, sqlComparativo } from "./comparativo.sql";
import {
  organizarComparativo,
  type LinhaComparativo,
} from "./comparativo.service";
import { fatosComparativo, lerComparativoComIris } from "./comparativo.iris";

/** A rede como o cubo a chama: maiúsculas e espaços colapsados. */
const normalizarRede = (s: unknown): string =>
  String(s ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();

async function montar(req: Request) {
  const industria = inteiro(req.query.industria);
  const de = req.query.de;
  const ate = req.query.ate;
  const porRede = req.query.escopo === "rede";
  if (industria === null)
    throw new ErroDePedido("Informe a indústria (número inteiro).");
  if (!ehData(de) || !ehData(ate))
    throw new ErroDePedido("Informe o período em AAAA-MM-DD (de e ate).");
  if (de > ate)
    throw new ErroDePedido("O período está invertido: de é depois de ate.");

  if (!(await temAcessoIndustria(req.user?.userId, req.user?.role, industria, req)))
    throw new ErroDePedido("Esta indústria não está na sua carteira.", 403);

  const rotulo = porRede ? "redes" : "clientes";
  let a: number | string;
  let b: number | string;
  if (porRede) {
    a = normalizarRede(req.query.a);
    b = normalizarRede(req.query.b);
    if (!a || !b) throw new ErroDePedido(`Escolha as duas ${rotulo}.`);
    if (a === b)
      throw new ErroDePedido(`As duas ${rotulo} devem ser diferentes.`);
  } else {
    const ca = inteiro(req.query.a);
    const cb = inteiro(req.query.b);
    if (ca === null || cb === null)
      throw new ErroDePedido(`Escolha os dois ${rotulo}.`);
    if (ca === cb)
      throw new ErroDePedido(`Os dois ${rotulo} devem ser diferentes.`);
    await garantirClienteNoEscopo(req, ca);
    await garantirClienteNoEscopo(req, cb);
    a = ca;
    b = cb;
  }

  const roster = rosterDoEscopo(await escopoDoRequest(req));

  const t0 = Date.now();
  const lido = await db(req).transaction(async (client) => {
    await client.query("SET TRANSACTION READ ONLY");
    await client.query("SET LOCAL statement_timeout = '20s'");
    const rows = (
      await client.query(sqlComparativo(porRede), [
        industria,
        de,
        ate,
        a,
        b,
        roster,
      ])
    ).rows as LinhaComparativo[];
    const nomeDe = async (v: number | string): Promise<string> => {
      if (porRede) return String(v);
      const r = await client.query(
        "SELECT COALESCE(NULLIF(btrim(cli_nomred), ''), btrim(cli_nome)) AS nome FROM clientes WHERE cli_codigo = $1",
        [v],
      );
      return (r.rows[0]?.nome as string | null) ?? `cliente ${v}`;
    };
    const f = await client.query(
      "SELECT COALESCE(NULLIF(btrim(for_nomered), ''), btrim(for_nome)) AS nome FROM fornecedores WHERE for_codigo = $1",
      [industria],
    );
    return {
      rows,
      nomeA: await nomeDe(a),
      nomeB: await nomeDe(b),
      nomeIndustria:
        (f.rows[0]?.nome as string | null) ?? `indústria ${industria}`,
    };
  });

  const { resumo, itens } = organizarComparativo(lido.rows);
  return {
    resumo,
    itens,
    nomeA: lido.nomeA,
    nomeB: lido.nomeB,
    nomeIndustria: lido.nomeIndustria,
    porRede,
    meta: {
      tempoMs: Date.now() - t0,
      periodo: { de, ate },
      escopo: porRede ? "rede" : "cliente",
      a: lido.nomeA,
      b: lido.nomeB,
      industria: lido.nomeIndustria,
    },
    chave: `${industria}|${de}|${ate}|${porRede ? "rede" : "cliente"}|${a}|${b}|${roster ?? "todos"}`,
  };
}

function responderErro(res: Response, error: unknown, contexto: string): void {
  if (error instanceof ErroDePedido) {
    res.status(error.status).json({ success: false, message: error.message });
    return;
  }
  console.error(
    `❌ [COMPARATIVO] ${contexto}:`,
    error instanceof Error ? error.message : error,
  );
  res.status(500).json({
    success: false,
    message: "Não foi possível montar o comparativo.",
  });
}

export async function comparativoClientesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const m = await montar(req);
    res.json({ success: true, resumo: m.resumo, itens: m.itens, meta: m.meta });
  } catch (error: unknown) {
    responderErro(res, error, "clientes");
  }
}

export async function comparativoLeituraHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const m = await montar(req);
    if (m.resumo.soA + m.resumo.soB === 0) {
      // os dois compram exatamente os mesmos itens: não há o que ler além dos números
      res.json({ success: true, leitura: null, acao: null, fallback: false });
      return;
    }
    const r = await lerComparativoComIris(
      m.chave,
      fatosComparativo(
        m.nomeA,
        m.nomeB,
        m.nomeIndustria,
        m.porRede,
        m.resumo,
        m.itens,
      ),
    );
    res.json({ success: true, ...r });
  } catch (error: unknown) {
    responderErro(res, error, "leitura");
  }
}

export async function comparativoRedesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industria = inteiro(req.query.industria);
    if (industria === null)
      throw new ErroDePedido("Informe a indústria (número inteiro).");
    if (
      !(await temAcessoIndustria(req.user?.userId, req.user?.role, industria, req))
    )
      throw new ErroDePedido("Esta indústria não está na sua carteira.", 403);
    const roster = rosterDoEscopo(await escopoDoRequest(req));
    const r = await db(req).query(SQL_REDES_DA_INDUSTRIA, [industria, roster]);
    res.json({ success: true, data: r.rows });
  } catch (error: unknown) {
    responderErro(res, error, "redes");
  }
}
