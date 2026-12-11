/**
 * `POST /estatisticas/vendas/meta-por-industria` — "Como cada indústria está contra a meta?" (E4, 21/11/2026; D-M-03).
 *
 * Corpo: `{ ano?, mes? }` — sem `ano`, o ano do "dados até"; `mes` 1..12 = a meta do mês; `mes` 0/null = o ano (meses fechados).
 * Idas ao banco (todas leitura): 1) o "dados até"; 2) o cadastro das indústrias; 3) as metas do ano (`ind_metas`);
 * 4) o vendido por indústria × mês (a MESMA consulta do cubo do Mapa de Vendas, com o cache de 60 s: sem consulta nova
 * se o REP acabou de abrir o Mapa de Vendas do mesmo ano); 5) só no mês aberto, a série diária do perfil da projeção.
 * As contas moram em `metaPorIndustria.derivados.ts` (as do BI, aba Metas): a tela só exibe.
 *
 * QUEM VÊ (Hamilton, 21/11/2026, opção 1): a meta é da EMPRESA, então segue a regra da página inicial (`homeEvolucaoVendasHandler`):
 * só quem tem papel de gestor (`podeVerMeta`, D-17: o interruptor da empresa NÃO abre a meta) recebe; os demais
 * recebem 403 `META_SO_CARTEIRA_INTEIRA` com a frase que a janela mostra. Fora isso, O cubo é da EMPRESA inteira,
 * sem escopo de carteira, e a meta também é da empresa (`ind_metas` não tem vendedor): vendido e meta estão na mesma
 * base. Promotor (`ven_cumpremetas = 'N'`): a aba Metas do BI também NÃO o exclui do realizado, e o Mapa de Vendas não
 * exclui; este mapa segue os dois.
 */
import { Request, Response } from "express";
import { podeVerMeta } from "../../shared/meta";
import { db } from "../../shared/db";
import { industriaAtivaSQL } from "../../shared/clienteAtivo";
import { ultimaDataDeVendaSQL } from "../../shared/pedidoComItens";
import { MESES_DE_PERFIL } from "../bi/motor/rotinas/projecao";
import { ErroDeEspec, lerEspec } from "./cuboVendas.espec";
import { LISTA_BRANCA } from "./cuboVendas.listaBranca";
import { mapearLinhas } from "./cuboVendas.sql";
import { executarCubo } from "./estatisticas.controller";
import {
  derivadosDaMetaPorIndustria,
  type EntradaMetaPorIndustria,
  type VendaDoMes,
} from "./metaPorIndustria.derivados";

const p2 = (n: number) => String(n).padStart(2, "0");

/** Mês anterior ao do "dados até" em `Ym` (ano×12 + mês−1), `n` meses atrás — o começo do perfil (12 meses fechados + o aberto). */
const iniDoPerfil = (ano: number, mes: number): string => {
  const ym = ano * 12 + (mes - 1) - MESES_DE_PERFIL;
  return `${Math.floor(ym / 12)}-${p2((ym % 12) + 1)}-01`;
};

function lerPedido(corpo: unknown): { ano: number | null; mes: number | null } {
  const c = (corpo ?? {}) as Record<string, unknown>;
  if (typeof corpo !== "object" || Array.isArray(corpo))
    throw new ErroDeEspec("Corpo inválido: envie um objeto.");
  const ano =
    c.ano === undefined || c.ano === null || c.ano === ""
      ? null
      : Number(c.ano);
  if (ano !== null && (!Number.isInteger(ano) || ano < 2000 || ano > 2100))
    throw new ErroDeEspec("Ano inválido.");
  const mes =
    c.mes === undefined || c.mes === null || c.mes === ""
      ? null
      : Number(c.mes);
  if (mes !== null && (!Number.isInteger(mes) || mes < 0 || mes > 12))
    throw new ErroDeEspec("Mês inválido: informe de 1 a 12 (ou 0 para o ano).");
  return { ano, mes: mes === 0 ? null : mes };
}

export async function metaPorIndustriaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const t0 = Date.now();
    /* A meta da empresa só para quem tem papel de gestor (D-17, a mesma regra da página inicial). */
    if (!(await podeVerMeta(req))) {
      res.status(403).json({
        success: false,
        code: "META_SO_CARTEIRA_INTEIRA",
        message:
          "A meta da empresa aparece só para quem enxerga a carteira inteira, como na página inicial. Peça ao responsável pelo escritório.",
      });
      return;
    }
    const pedido = lerPedido(req.body);
    const temMes =
      (req.body as Record<string, unknown> | undefined)?.mes !== undefined;
    const q = db(req).query;

    const dr = await q(
      `SELECT ${ultimaDataDeVendaSQL("p.ped_situacao IN ('P','F') AND p.ped_data <= CURRENT_DATE")}::text AS d`,
    );
    const dadosAte = (dr.rows[0]?.d as string | null) ?? null;
    if (!dadosAte) {
      res.json({
        success: true,
        data: derivadosDaMetaPorIndustria({
          ano: pedido.ano ?? new Date().getFullYear(),
          mes: null,
          dadosAte: null,
          industrias: [],
          metas: [],
          vendas: [],
          diarias: null,
        }),
        meta: { tempoMs: Date.now() - t0 },
      });
      return;
    }
    const ay = Number(dadosAte.slice(0, 4));
    const am = Number(dadosAte.slice(5, 7));
    const ano = pedido.ano ?? ay;
    /* Sem `mes` no corpo: o mês do "dados até" (o que o REP quer ver ao abrir). `mes: 0/null` explícito = o ano. */
    const mes = temMes ? pedido.mes : ano === ay ? am : null;
    if (ano > ay) throw new ErroDeEspec(`Não há vendas em ${ano} ainda.`);
    if (mes !== null && ano === ay && mes > am)
      throw new ErroDeEspec("Esse mês ainda não começou.");

    /* Em sequência, não em paralelo: o pool é pequeno (5) e as duas leituras leves não devem prender conexão
       junto com a do cubo (que já abre a sua transação). */
    const cad = await q(
      `SELECT f.for_codigo::int AS id, COALESCE(NULLIF(TRIM(f.for_nomered), ''), f.for_nome) AS nome,
                (${industriaAtivaSQL("f")}) AS ativa
           FROM fornecedores f`,
    );
    const metasR = await q(
      `SELECT m.met_industria::int AS id, v.mes::int AS mes, COALESCE(v.meta, 0)::float8 AS meta
           FROM ind_metas m
           CROSS JOIN LATERAL (VALUES (1, m.met_jan), (2, m.met_fev), (3, m.met_mar), (4, m.met_abr), (5, m.met_mai),
                                      (6, m.met_jun), (7, m.met_jul), (8, m.met_ago), (9, m.met_set), (10, m.met_out),
                                      (11, m.met_nov), (12, m.met_dez)) v(mes, meta)
          WHERE m.met_ano = $1`,
      [ano],
    );
    const cubo = await (async () => {
      const espec = lerEspec({
        linhas: ["industria"],
        colunas: ["mes"],
        medidas: ["valor", "qtd", "pedidos"],
        filtros: { data_ini: `${ano}-01-01`, data_fim: `${ano}-12-31` },
      });
      const { c, rows } = await executarCubo(req, espec);
      return mapearLinhas(rows, c);
    })();

    const vendas: VendaDoMes[] = [];
    for (const l of cubo) {
      if (l.g !== 0) continue; // só o cruzamento indústria × mês (os subtotais não entram)
      const id = l.d.industria;
      const rotMes = l.r.mes ?? "";
      if (id == null || !/^\d{4}-\d{2}$/.test(rotMes)) continue; // "(data inválida)" não é mês
      vendas.push({
        industriaId: Number(id),
        mes: Number(rotMes.slice(5, 7)),
        valores: Number(l.m.valor ?? 0),
        pecas: Number(l.m.qtd ?? 0),
        pedidos: Number(l.m.pedidos ?? 0),
      });
    }

    const metas = (
      metasR.rows as Array<{ id: number; mes: number; meta: number }>
    ).map((m) => ({
      industriaId: m.id,
      mes: m.mes,
      meta: Number(m.meta),
    }));

    /* A série diária só é lida quando há mês aberto no ano pedido (e há indústria com meta para projetar). */
    const abertoNoAno =
      ay === ano &&
      Number(dadosAte.slice(8, 10)) <
        new Date(Date.UTC(ay, am, 0)).getUTCDate();
    let diarias: EntradaMetaPorIndustria["diarias"] = null;
    const comMeta = [...new Set(metas.map((m) => m.industriaId))];
    if (abertoNoAno && comMeta.length > 0) {
      /* Leitura pura e com rédea (a mesma do cubo): transação READ ONLY e o mesmo `statement_timeout` da lista branca. */
      const d = await db(req).transaction(async (client) => {
        await client.query("SET TRANSACTION READ ONLY");
        await client.query(
          `SET LOCAL statement_timeout = '${LISTA_BRANCA.limites.statementTimeout}'`,
        );
        return client.query(
          `SELECT p.ped_industria::int AS id,
                (EXTRACT(YEAR FROM p.ped_data)::int * 12 + EXTRACT(MONTH FROM p.ped_data)::int - 1) AS ym,
                EXTRACT(DAY FROM p.ped_data)::int AS dia,
                COALESCE(SUM(i.ite_totliquido), 0)::float8 AS valor
           FROM pedidos p
           JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
          WHERE p.ped_situacao IN ('P','F')
            AND p.ped_data >= $1::date AND p.ped_data <= $2::date
            AND p.ped_industria = ANY($3::int[])
          GROUP BY 1, 2, 3`,
          [iniDoPerfil(ay, am), dadosAte, comMeta],
        );
      });
      diarias = (
        d.rows as Array<{ id: number; ym: number; dia: number; valor: number }>
      ).map((r) => ({
        industriaId: r.id,
        ym: Number(r.ym),
        dia: Number(r.dia),
        valor: Number(r.valor),
      }));
    }

    const data = derivadosDaMetaPorIndustria({
      ano,
      mes,
      dadosAte,
      industrias: (
        cad.rows as Array<{ id: number; nome: string; ativa: boolean }>
      ).map((r) => ({
        id: r.id,
        nome: r.nome,
        ativa: r.ativa === true,
      })),
      metas,
      vendas,
      diarias,
    });
    res.json({ success: true, data, meta: { tempoMs: Date.now() - t0 } });
  } catch (error: any) {
    if (error instanceof ErroDeEspec) {
      res.status(error.status).json({
        success: false,
        code: error.status === 422 ? "CUBO_RECUSADO" : "ESPEC_INVALIDA",
        message: error.message,
      });
      return;
    }
    if (error?.code === "57014") {
      res.status(504).json({
        success: false,
        code: "CUBO_LENTO",
        message: "A consulta demorou demais. Tente novamente em instantes.",
      });
      return;
    }
    console.error(
      "❌ [ESTATISTICAS] vendas/meta-por-industria:",
      error?.message ?? error,
    );
    res.status(500).json({
      success: false,
      message: "Não foi possível montar as metas agora.",
    });
  }
}
