/**
 * API de integração `/api/v1` — leitura do RepOne V2 para outros sistemas (o primeiro consumidor é o Customers/PartsCRM,
 * que PUXA). Contrato, regras e o que NUNCA sai: `integracao.util.ts` e `integracao.sql.ts`.
 *
 * Autenticação: chave de serviço (hash em `INTEGRACAO_CHAVES`), não o JWT do usuário. A chave enxerga o tenant inteiro —
 * é servidor com servidor; o escopo por vendedor do app não se aplica. Por isso só há GET, e a transação é READ ONLY.
 * Só o V2 é fonte (o V1 será descontinuado em 31/12/2026 e fica fora).
 */
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { isValidCNPJ } from "../../shared/cnpj";
import {
  ErroDeApi,
  decodificarCursor,
  envelope,
  lerData,
  lerInteiro,
  lerLimite,
} from "./integracao.util";
import {
  SQL_CLIENTES,
  SQL_IDS_CLIENTES,
  SQL_IDS_INDUSTRIAS,
  SQL_IDS_PRODUTOS,
  SQL_INDUSTRIAS,
  SQL_ITENS_DOS_PEDIDOS,
  SQL_PEDIDOS,
  SQL_PEDIDOS_IDS,
  SQL_PRODUTOS,
  SQL_RECONCILIACAO,
  SQL_RECONCILIACAO_CADASTROS,
  SQL_USUARIOS,
  SQL_VENDEDORES,
} from "./integracao.sql";

type Linha = Record<string, unknown>;

async function lerBanco(
  req: Request,
  sql: string,
  params: unknown[],
): Promise<Linha[]> {
  return db(req).transaction(async (client) => {
    await client.query("SET TRANSACTION READ ONLY");
    await client.query("SET LOCAL statement_timeout = '20s'");
    return (await client.query(sql, params)).rows as Linha[];
  });
}

function responderErro(res: Response, error: unknown, rota: string): void {
  if (error instanceof ErroDeApi) {
    res
      .status(error.status)
      .json({ success: false, code: error.code, message: error.message });
    return;
  }
  console.error(
    `❌ [INTEGRACAO] ${rota}:`,
    error instanceof Error ? error.message : error,
  );
  res.status(500).json({
    success: false,
    code: "ERRO_INTERNO",
    message: "Não foi possível ler agora.",
  });
}

/** Lista simples paginada por UMA chave numérica (indústrias, produtos, clientes, vendedores, usuários). */
function listaPorId(
  rota: string,
  sql: string,
  extra: (req: Request) => unknown[] = () => [],
) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      const limit = lerLimite(req.query.limit);
      const cur = decodificarCursor(req.query.cursor, 1);
      const linhas = await lerBanco(req, sql, [
        cur ? Number(cur[0]) : 0,
        limit + 1,
        ...extra(req),
      ]);
      res.json({ success: true, ...envelope(linhas, limit, (l) => [l.id]) });
    } catch (error) {
      responderErro(res, error, rota);
    }
  };
}

export const industriasHandler = listaPorId("industrias", SQL_INDUSTRIAS);
export const produtosHandler = listaPorId("produtos", SQL_PRODUTOS, (req) => [
  lerInteiro(req.query.industria, "industria"),
]);
export const industriasIdsHandler = listaPorId(
  "industrias/ids",
  SQL_IDS_INDUSTRIAS,
);
export const produtosIdsHandler = listaPorId("produtos/ids", SQL_IDS_PRODUTOS);
export const clientesIdsHandler = listaPorId("clientes/ids", SQL_IDS_CLIENTES);
export const vendedoresHandler = listaPorId("vendedores", SQL_VENDEDORES);
export const usuariosHandler = listaPorId("usuarios", SQL_USUARIOS);

/** Clientes: o mesmo cursor por id, mais `documento_valido` (dígito verificador do CNPJ) — o consumidor casa por CNPJ e
 *  precisa saber quando o documento NÃO é confiável (fila de identificação). */
export async function clientesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const limit = lerLimite(req.query.limit);
    const cur = decodificarCursor(req.query.cursor, 1);
    const linhas = await lerBanco(req, SQL_CLIENTES, [
      cur ? Number(cur[0]) : 0,
      limit + 1,
    ]);
    const env = envelope(linhas, limit, (l) => [l.id]);
    env.data = env.data.map((c) => ({
      ...c,
      documento_valido: typeof c.cnpj === "string" && isValidCNPJ(c.cnpj),
    }));
    res.json({ success: true, ...env });
  } catch (error) {
    responderErro(res, error, "clientes");
  }
}

/** Pedidos (P e F com valor; E como lápide). `incluir=itens` traz as linhas (página menor). */
export async function pedidosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const comItens = req.query.incluir === "itens";
    const limit = Math.min(lerLimite(req.query.limit), comItens ? 200 : 1000);
    const cur = decodificarCursor(req.query.cursor, 2);
    const de = lerData(req.query.de, "de");
    const ate = lerData(req.query.ate, "ate");
    const linhas = await lerBanco(req, SQL_PEDIDOS, [
      cur ? String(cur[0]) : "",
      cur ? Number(cur[1]) : 0,
      limit + 1,
      de,
      ate,
    ]);
    const env = envelope(linhas, limit, (l) => [l._k1, l.industria_id]);
    let porPedido = new Map<string, Linha[]>();
    if (comItens) {
      const vendas = env.data.filter((p) => p.situacao !== "E");
      if (vendas.length > 0) {
        const itens = await lerBanco(req, SQL_ITENS_DOS_PEDIDOS, [
          vendas.map((p) => String(p._k1)),
          vendas.map((p) => Number(p.industria_id)),
        ]);
        porPedido = new Map();
        for (const i of itens) {
          const k = `${i.numero}|${i.industria_id}`;
          (porPedido.get(k) ?? porPedido.set(k, []).get(k)!).push({
            lancto: i.lancto,
            codigo: i.codigo,
            nome: i.nome,
            quantidade: i.quantidade,
            preco_liquido: i.preco_liquido,
            valor_liquido: i.valor_liquido,
          });
        }
      }
    }
    env.data = env.data.map((p) => {
      const { _k1, ...resto } = p; // o cursor usa o número CRU; o contrato expõe só `numero`
      void _k1;
      return comItens && p.situacao !== "E"
        ? {
            ...resto,
            linhas: porPedido.get(`${p.numero}|${p.industria_id}`) ?? [],
          }
        : resto;
    });
    res.json({ success: true, ...env });
  } catch (error) {
    responderErro(res, error, "pedidos");
  }
}

/** Reconciliação por mês: contagem + hash. O consumidor compara com a sua e, onde difere, pede os ids do mês. */
export async function reconciliacaoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const de = lerData(req.query.de, "de");
    const ate = lerData(req.query.ate, "ate");
    const meses = await lerBanco(req, SQL_RECONCILIACAO, [de, ate]);
    res.json({
      success: true,
      meses,
      gerado_em: new Date().toISOString(),
      contrato: "repone-api-v1",
    });
  } catch (error) {
    responderErro(res, error, "reconciliacao");
  }
}

/** Reconciliação dos cadastros: contagem + hash da lista de ids de cada recurso. */
export async function reconciliacaoCadastrosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const linhas = await lerBanco(req, SQL_RECONCILIACAO_CADASTROS, []);
    res.json({
      success: true,
      recursos: Object.fromEntries(
        linhas.map((l) => [l.recurso, { total: l.total, hash: l.hash }]),
      ),
      gerado_em: new Date().toISOString(),
      contrato: "repone-api-v1",
    });
  } catch (error) {
    responderErro(res, error, "reconciliacao/cadastros");
  }
}

export async function pedidosIdsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const mes = String(req.query.mes ?? "");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes))
      throw new ErroDeApi("`mes` deve ser AAAA-MM.");
    const limit = lerLimite(req.query.limit);
    const cur = decodificarCursor(req.query.cursor, 2);
    const linhas = await lerBanco(req, SQL_PEDIDOS_IDS, [
      cur ? String(cur[0]) : "",
      cur ? Number(cur[1]) : 0,
      limit + 1,
      mes,
    ]);
    const env = envelope(linhas, limit, (l) => [l._k1, l.industria_id]);
    env.data = env.data.map((p) => {
      const { _k1, ...resto } = p;
      void _k1;
      return resto;
    });
    res.json({ success: true, ...env });
  } catch (error) {
    responderErro(res, error, "pedidos/ids");
  }
}

/** Saúde: o consumidor testa chave e contrato antes de puxar. */
export function saudeHandler(req: Request, res: Response): void {
  res.json({
    success: true,
    contrato: "repone-api-v1",
    consumidor: req.consumidor?.nome ?? null,
    recursos: [
      "industrias",
      "produtos",
      "clientes",
      "vendedores",
      "usuarios",
      "pedidos",
      "pedidos/reconciliacao",
      "pedidos/ids",
      "reconciliacao/cadastros",
      "industrias/ids",
      "produtos/ids",
      "clientes/ids",
    ],
  });
}
