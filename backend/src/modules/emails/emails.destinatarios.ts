/**
 * QUEM RECEBE o e-mail em massa — os 5 filtros do V1 (`RepOne/backend/src/modules/email/email.controller.ts`
 * `filterClientsHandler`), resolvidos NO SERVIDOR e sempre dentro da CARTEIRA de quem pede (o V1 não recortava: qualquer
 * usuário montava lista com a base inteira do tenant). Só cliente ATIVO (`cli_tipopes = 'A'`), como no V1.
 *
 *   carteira        — clientes ativos com e-mail (busca por nome/e-mail/cidade)
 *   area            — clientes marcados nas áreas de atuação escolhidas (`atua_cli`)
 *   aniversariantes — CONTATOS (`cli_aniv`) com aniversário entre duas datas (dia/mês; atravessa a virada do ano)
 *   industria       — clientes que já compraram (pedido P/F) da indústria
 *   prospeccao      — clientes marcados como prospecção da indústria (`indclientes`)
 *
 * O envio NUNCA recebe endereço do navegador: recebe a CHAVE (`cliente:<id>` / `contato:<id>`) e o endereço é relido do
 * cadastro aqui, com o mesmo recorte (sem isso a tela viraria um relay de e-mail para qualquer endereço).
 */
import type { Request } from "express";
import { db } from "../../shared/db";
import { carteiraClienteClause } from "../../shared/carteira";
import { clienteAtivoSQL } from "../../shared/clienteAtivo";
import { SITUACOES_DE_VENDA_SQL } from "../../shared/situacaoPedido";
import { pedidoTemItensSQL } from "../../shared/pedidoComItens";
import { ErroDeEntrada, inteiroPositivo } from "../../shared/entrada";
import { enderecosDoCadastro } from "../orders/envio/envio.service";

export const FILTROS = [
  "carteira",
  "area",
  "aniversariantes",
  "industria",
  "prospeccao",
] as const;
export type Filtro = (typeof FILTROS)[number];

export interface Destinatario {
  chave: string;
  tipo: "cliente" | "contato";
  id: number;
  nome: string;
  cliente: string;
  enderecos: string[];
  cidade: string;
  uf: string;
}

const LIMITE_LISTA = 2000;

type Linha = Record<string, unknown>;
const s = (v: unknown): string => (v == null ? "" : String(v).trim());

function paraDestinatario(l: Linha): Destinatario {
  const tipo = l["tipo"] === "contato" ? "contato" : "cliente";
  const id = Number(l["id"]);
  return {
    chave: `${tipo}:${id}`,
    tipo,
    id,
    nome: s(l["nome"]),
    cliente: s(l["cliente"]),
    enderecos: enderecosDoCadastro(s(l["email"]) || null),
    cidade: s(l["cidade"]),
    uf: s(l["uf"]),
  };
}

const COLS_CLIENTE = `'cliente' AS tipo, c.cli_codigo AS id,
  COALESCE(NULLIF(btrim(c.cli_nomred), ''), c.cli_nome) AS nome,
  COALESCE(NULLIF(btrim(c.cli_nomred), ''), c.cli_nome) AS cliente,
  c.cli_email AS email, c.cli_cidade AS cidade, c.cli_uf AS uf`;

/** `MM-DD` de uma data `AAAA-MM-DD` como número MMDD (para comparar aniversários). */
function mesDia(v: unknown, rotulo: string): number {
  const t = s(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t))
    throw new ErroDeEntrada(`${rotulo}: informe uma data.`);
  const m = Number(t.slice(5, 7));
  const d = Number(t.slice(8, 10));
  if (m < 1 || m > 12 || d < 1 || d > 31)
    throw new ErroDeEntrada(`${rotulo}: data inválida.`);
  return m * 100 + d;
}

/**
 * A lista de um filtro. Devolve os destinatários COM endereço válido e quantos ficaram de fora por e-mail inválido no
 * cadastro (o REP precisa saber, não descobrir pelo silêncio).
 */
export async function listarDestinatarios(
  req: Request,
  filtro: string,
  q: Record<string, unknown>,
): Promise<{ data: Destinatario[]; semEmailValido: number }> {
  if (!(FILTROS as readonly string[]).includes(filtro))
    throw new ErroDeEntrada("Filtro de destinatários inválido.");
  const params: unknown[] = [];
  const carteira = await carteiraClienteClause(req, params, "c.cli_vendedor");
  const base = `${clienteAtivoSQL("c")} ${carteira}`;
  const busca = s(q["busca"]);
  const comBusca = (cols: string[]): string => {
    if (busca === "") return "";
    params.push(`%${busca}%`);
    return ` AND (${cols.map((c) => `${c} ILIKE $${params.length}`).join(" OR ")})`;
  };
  let sql: string;
  if (filtro === "carteira") {
    sql = `SELECT ${COLS_CLIENTE} FROM clientes c
            WHERE ${base} AND COALESCE(btrim(c.cli_email), '') <> ''
            ${comBusca(["c.cli_nome", "c.cli_nomred", "c.cli_email", "c.cli_cidade"])}`;
  } else if (filtro === "area") {
    const ids = s(q["areas"])
      .split(",")
      .filter((x) => x !== "")
      .map((x) => inteiroPositivo(x, "área"));
    if (ids.length === 0) return { data: [], semEmailValido: 0 };
    params.push(ids);
    sql = `SELECT DISTINCT ${COLS_CLIENTE} FROM clientes c
             JOIN atua_cli a ON a.atu_idcli = c.cli_codigo
            WHERE ${base} AND a.atu_atuaid = ANY($${params.length}::int[])
              AND COALESCE(btrim(c.cli_email), '') <> ''`;
  } else if (filtro === "aniversariantes") {
    const de = mesDia(q["de"], "De");
    const ate = mesDia(q["ate"], "Até");
    params.push(de, ate);
    const a = params.length - 1;
    const md = "(n.ani_mes * 100 + n.ani_diaaniv)";
    sql = `SELECT 'contato' AS tipo, n.ani_lancto AS id, n.ani_nome AS nome,
                  COALESCE(NULLIF(btrim(c.cli_nomred), ''), c.cli_nome) AS cliente,
                  n.ani_email AS email, c.cli_cidade AS cidade, c.cli_uf AS uf
             FROM cli_aniv n JOIN clientes c ON c.cli_codigo = n.ani_cliente
            WHERE ${base} AND COALESCE(btrim(n.ani_email), '') <> ''
              AND CASE WHEN $${a}::int <= $${a + 1}::int
                       THEN ${md} BETWEEN $${a}::int AND $${a + 1}::int
                       ELSE ${md} >= $${a}::int OR ${md} <= $${a + 1}::int END`;
  } else {
    const ind = inteiroPositivo(q["industria"], "indústria");
    params.push(ind);
    const n = params.length;
    sql =
      filtro === "industria"
        ? `SELECT ${COLS_CLIENTE} FROM clientes c
            WHERE ${base} AND COALESCE(btrim(c.cli_email), '') <> ''
              AND EXISTS (SELECT 1 FROM pedidos p WHERE p.ped_cliente = c.cli_codigo
                            AND p.ped_industria = $${n} AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
                            AND ${pedidoTemItensSQL("p")})
              ${comBusca(["c.cli_nome", "c.cli_nomred", "c.cli_email", "c.cli_cidade"])}`
        : `SELECT DISTINCT ${COLS_CLIENTE} FROM clientes c
             JOIN indclientes ic ON ic.cli_id = c.cli_codigo
            WHERE ${base} AND ic.cli_indid = $${n} AND COALESCE(btrim(c.cli_email), '') <> ''
              ${comBusca(["c.cli_nome", "c.cli_nomred", "c.cli_email", "c.cli_cidade"])}`;
  }
  const r = await db(req).query(
    `SELECT * FROM (${sql}) x ORDER BY x.nome LIMIT ${LIMITE_LISTA}`,
    params,
  );
  const todos = r.rows.map(paraDestinatario);
  const validos = todos.filter((d) => d.enderecos.length > 0);
  return { data: validos, semEmailValido: todos.length - validos.length };
}

/**
 * Relê do cadastro os destinatários escolhidos (pela chave), com o MESMO recorte de carteira e de cliente ativo.
 * Chave fora do recorte, inexistente ou sem e-mail válido volta em `fora` (nunca é enviada).
 */
export async function resolverDestinatarios(
  req: Request,
  chaves: string[],
): Promise<{ ok: Destinatario[]; fora: string[] }> {
  const cli: number[] = [];
  const con: number[] = [];
  const fora: string[] = [];
  for (const k of chaves) {
    const m = /^(cliente|contato):(\d{1,10})$/.exec(k);
    if (!m) {
      fora.push(k);
      continue;
    }
    (m[1] === "cliente" ? cli : con).push(Number(m[2]));
  }
  const params: unknown[] = [cli, con];
  const carteira = await carteiraClienteClause(req, params, "c.cli_vendedor");
  const base = `${clienteAtivoSQL("c")} ${carteira}`;
  const r = await db(req).query(
    `SELECT ${COLS_CLIENTE} FROM clientes c WHERE c.cli_codigo = ANY($1::int[]) AND ${base}
     UNION ALL
     SELECT 'contato', n.ani_lancto, n.ani_nome,
            COALESCE(NULLIF(btrim(c.cli_nomred), ''), c.cli_nome), n.ani_email, c.cli_cidade, c.cli_uf
       FROM cli_aniv n JOIN clientes c ON c.cli_codigo = n.ani_cliente
      WHERE n.ani_lancto = ANY($2::int[]) AND ${base}`,
    params,
  );
  const achados = new Map(
    r.rows.map(paraDestinatario).map((d) => [d.chave, d] as const),
  );
  const ok: Destinatario[] = [];
  for (const k of chaves) {
    if (fora.includes(k)) continue;
    const d = achados.get(k);
    if (d && d.enderecos.length > 0) ok.push(d);
    else fora.push(k);
  }
  return { ok, fora };
}
