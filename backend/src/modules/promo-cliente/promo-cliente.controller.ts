/**
 * PROMOÇÃO DO CLIENTE — rotas (raspa R3b). V1 `modules/promo-cliente` (`/list`, `/import`, `/:id/desativar`, `/map`) +
 * migration 091. O `/map` do V1 (o front casava o preço) NÃO volta: no V2 quem aplica a promo é o motor no servidor
 * (`orders/pedido.service.ts` → `promosDoCliente` → camada PC de `shared/pedidoCalculo.ts`).
 *
 *   GET    /promo-cliente            as promos da CARTEIRA (`?active=true|false|all`; padrão = ativas), `?cliente=&industria=`
 *   GET    /promo-cliente/:id        cabeçalho + itens (código, nome, valor) + o texto «código;valor» para reimportar
 *   POST   /promo-cliente            importar = SUBSTITUIR a ativa do cliente × indústria (desativa a anterior; nunca apaga)
 *   PUT    /promo-cliente/:id        reimportar a promo :id (a MESMA substituição, conferindo que :id é a ativa daquele par)
 *   DELETE /promo-cliente/:id        DESATIVAR (soft, como o V1 `PUT /:id/desativar`)
 *
 * Escopo: cliente fora da carteira = 404 idêntico ao inexistente (a mesma regra de `/clients`). Tabela ausente no tenant =
 * a lista volta vazia com aviso e a escrita responde 409 com frase (nada quebra antes do dia D).
 */
import type { Request, Response } from "express";
import type { PoolClient } from "pg";
import { db } from "../../shared/db";
import {
  carteiraClienteClause,
  clienteNaCarteira,
} from "../../shared/carteira";
import {
  ErroDaPromo,
  ROTULO_DO_MODO,
  dataBR,
  lerItensDaPromo,
  situacaoDaVigencia,
  validarImportacao,
  valorExibido,
  type ModoPromo,
} from "./promo-cliente.regras";

type Linha = Record<string, string | null>;
type Leitor = Pick<PoolClient, "query">;

const INDISPONIVEL =
  "A promoção do cliente ainda não está habilitada neste ambiente. Avise o suporte; nada foi alterado.";

async function instalada(cx: Leitor): Promise<boolean> {
  const r = await cx.query(
    `SELECT (to_regclass('promo_cliente') IS NOT NULL AND to_regclass('promo_cliente_item') IS NOT NULL) AS ok`,
  );
  return r.rows[0]?.ok === true;
}

async function hoje(cx: Leitor): Promise<string> {
  const r = await cx.query(
    `SELECT to_char((now() AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD') AS d`,
  );
  return String(r.rows[0]?.d);
}

function responderErro(res: Response, e: unknown, onde: string): void {
  if (e instanceof ErroDaPromo) {
    res.status(e.http).json({ success: false, message: e.message, ...e.extra });
    return;
  }
  console.error(
    `❌ [PROMO-CLIENTE] ${onde}:`,
    e instanceof Error ? e.message : e,
  );
  res
    .status(500)
    .json({ success: false, message: "Não foi possível concluir agora." });
}

const idDaRota = (req: Request): number => {
  const t = String(req.params.id ?? "");
  if (!/^\d{1,9}$/.test(t) || t === "0")
    throw new ErroDaPromo(400, "Promoção inválida.");
  return Number.parseInt(t, 10);
};

const SELECT_LINHA = `
  SELECT pc.promo_id::text AS id, pc.cli_codigo::text AS cli_codigo, COALESCE(NULLIF(btrim(c.cli_nomred), ''), c.cli_nome) AS cliente,
         c.cli_cnpj AS cnpj, pc.for_codigo::text AS for_codigo, COALESCE(NULLIF(btrim(f.for_nomered), ''), f.for_nome) AS industria,
         pc.modo, to_char(pc.data_inicio, 'YYYY-MM-DD') AS data_inicio, to_char(pc.data_fim, 'YYYY-MM-DD') AS data_fim,
         pc.descricao, pc.ativo::text AS ativo,
         (SELECT count(*) FROM promo_cliente_item i WHERE i.promo_id = pc.promo_id)::text AS itens
    FROM promo_cliente pc
    JOIN clientes c ON c.cli_codigo = pc.cli_codigo
    JOIN fornecedores f ON f.for_codigo = pc.for_codigo`;

/** A linha como a tela mostra: textos prontos (modo, vigência, situação), nada a calcular no front. */
function linhaDaApi(l: Linha, hojeBR: string) {
  const modo = (l.modo === "L" ? "L" : "D") as ModoPromo;
  const ativo = l.ativo === "true";
  return {
    promo_id: Number.parseInt(l.id!, 10),
    cli_codigo: Number.parseInt(l.cli_codigo!, 10),
    cliente: l.cliente,
    cli_cnpj: l.cnpj,
    for_codigo: Number.parseInt(l.for_codigo!, 10),
    industria: l.industria,
    modo,
    modo_rotulo: ROTULO_DO_MODO[modo],
    data_inicio: l.data_inicio,
    data_fim: l.data_fim,
    vigencia_txt: `${dataBR(l.data_inicio!)} a ${dataBR(l.data_fim!)}`,
    situacao: ativo
      ? situacaoDaVigencia(l.data_inicio!, l.data_fim!, hojeBR)
      : "Desativada",
    descricao: l.descricao,
    itens: Number.parseInt(l.itens ?? "0", 10),
    ativo,
  };
}

/* ================================ leitura ================================ */

export async function listarPromosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cx = db(req) as unknown as Leitor;
    if (!(await instalada(cx))) {
      res.json({
        success: true,
        data: [],
        disponivel: false,
        aviso: INDISPONIVEL,
      });
      return;
    }
    const params: unknown[] = [];
    const carteira = await carteiraClienteClause(req, params, "c.cli_vendedor");
    let filtro = "";
    const cli = String(req.query.cliente ?? "").trim();
    const ind = String(req.query.industria ?? "").trim();
    if (/^\d{1,9}$/.test(cli)) {
      params.push(Number.parseInt(cli, 10));
      filtro += ` AND pc.cli_codigo = $${params.length}`;
    }
    if (/^\d{1,9}$/.test(ind)) {
      params.push(Number.parseInt(ind, 10));
      filtro += ` AND pc.for_codigo = $${params.length}`;
    }
    // o seletor Ativas/Inativas/Todas da CrudWindow: `active=all|true|false` (sem parâmetro = só as ativas, como o V1)
    const active = String(req.query.active ?? "true");
    const situacao =
      active === "all"
        ? "TRUE"
        : active === "false"
          ? "NOT pc.ativo"
          : "pc.ativo";
    const r = await cx.query(
      `${SELECT_LINHA}
        WHERE ${situacao}${carteira}${filtro}
        ORDER BY pc.ativo DESC, cliente, industria, pc.data_inicio DESC
        LIMIT 2000`,
      params,
    );
    const h = await hoje(cx);
    res.json({
      success: true,
      data: (r.rows as Linha[]).map((l) => linhaDaApi(l, h)),
      disponivel: true,
    });
  } catch (e) {
    responderErro(res, e, "listar");
  }
}

async function lerUma(req: Request, cx: Leitor, id: number) {
  const r = await cx.query(`${SELECT_LINHA} WHERE pc.promo_id = $1`, [id]);
  const l = r.rows[0] as Linha | undefined;
  if (
    !l ||
    !(await clienteNaCarteira(req, Number.parseInt(l.cli_codigo!, 10)))
  ) {
    throw new ErroDaPromo(404, "Promoção não encontrada.");
  }
  return l;
}

export async function lerPromoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cx = db(req) as unknown as Leitor;
    if (!(await instalada(cx))) throw new ErroDaPromo(409, INDISPONIVEL);
    const id = idDaRota(req);
    const l = await lerUma(req, cx, id);
    const modo = (l.modo === "L" ? "L" : "D") as ModoPromo;
    const it = await cx.query(
      `SELECT btrim(p.pro_codprod) AS codigo, p.pro_nome AS nome,
              (CASE WHEN $2 = 'L' THEN i.promo_preco_liq ELSE i.promo_desc_pct END)::numeric::text AS valor
         FROM promo_cliente_item i JOIN cad_prod p ON p.pro_id = i.pro_id
        WHERE i.promo_id = $1 ORDER BY btrim(p.pro_codprod)`,
      [id, modo],
    );
    const itens = (it.rows as Linha[]).map((x) => ({
      codigo: x.codigo,
      nome: x.nome,
      valor: x.valor,
      valor_txt: x.valor ? valorExibido(x.valor, modo) : "",
    }));
    res.json({
      success: true,
      data: {
        ...linhaDaApi(l, await hoje(cx)),
        itens_lista: itens,
        // o texto que a gaveta mostra para reimportar: «código;valor» (vírgula decimal, como o REP digita)
        itens_texto: itens
          .map((x) => `${x.codigo};${(x.valor ?? "").replace(".", ",")}`)
          .join("\n"),
      },
    });
  } catch (e) {
    responderErro(res, e, "ler");
  }
}

/* ================================ escrita ================================ */

/**
 * Importar = SUBSTITUIR (V1 091, regra 2): numa transação, desativa a ativa do cliente × indústria (nunca apaga) e insere a
 * nova com os itens casados. Casamento do código: EXATO (maiúsculas, sem espaços nas pontas) e, sem achar, NORMALIZADO (só
 * A-Z0-9) — a MESMA regra do importador do V1. Código repetido: a última linha vence. Nenhum código casado = 400 com a lista.
 */
async function importar(
  req: Request,
  res: Response,
  idAtual: number | null,
): Promise<void> {
  try {
    const cab = validarImportacao(req.body);
    const leitura = lerItensDaPromo(cab.itensTexto, cab.modo);
    if (!(await clienteNaCarteira(req, cab.cliente))) {
      throw new ErroDaPromo(404, "Cliente não encontrado.");
    }
    const resultado = await db(req).transaction(async (cx) => {
      if (!(await instalada(cx))) throw new ErroDaPromo(409, INDISPONIVEL);
      const ind = await cx.query(
        `SELECT 1 FROM fornecedores WHERE for_codigo = $1`,
        [cab.industria],
      );
      if (ind.rows.length === 0)
        throw new ErroDaPromo(404, "Indústria não encontrada.");
      // trava o par cliente × indústria (duas importações ao mesmo tempo não cruzam)
      const ativa = await cx.query(
        `SELECT promo_id FROM promo_cliente WHERE cli_codigo = $1 AND for_codigo = $2 AND ativo FOR UPDATE`,
        [cab.cliente, cab.industria],
      );
      if (idAtual !== null) {
        const ok = ativa.rows.some((r) => Number(r.promo_id) === idAtual);
        if (!ok) {
          throw new ErroDaPromo(
            409,
            "Esta promoção não é mais a ativa deste cliente nesta indústria. Recarregue a lista e confira.",
          );
        }
      }
      const prods = await cx.query(
        `SELECT pro_id, upper(btrim(pro_codprod)) AS exato, regexp_replace(upper(pro_codprod), '[^A-Z0-9]', '', 'g') AS norm
           FROM cad_prod WHERE pro_industria = $1 ORDER BY pro_id`,
        [cab.industria],
      );
      const porExato = new Map<string, number>();
      const porNorm = new Map<string, number>();
      for (const p of prods.rows as {
        pro_id: number;
        exato: string;
        norm: string;
      }[]) {
        if (p.exato && !porExato.has(p.exato)) porExato.set(p.exato, p.pro_id);
        if (p.norm && !porNorm.has(p.norm)) porNorm.set(p.norm, p.pro_id);
      }
      const resolvidos = new Map<number, string>();
      const naoEncontrados: string[] = [];
      for (const it of leitura.itens) {
        const k = it.codigo.trim().toUpperCase();
        const pro = porExato.get(k) ?? porNorm.get(k.replace(/[^A-Z0-9]/g, ""));
        if (pro === undefined) naoEncontrados.push(it.codigo);
        else resolvidos.set(pro, it.valor);
      }
      if (resolvidos.size === 0) {
        throw new ErroDaPromo(
          400,
          "Nenhum código foi encontrado no catálogo desta indústria.",
          {
            codigos_nao_encontrados: naoEncontrados,
            linhas_ignoradas: leitura.ignoradas,
          },
        );
      }
      await cx.query(
        `UPDATE promo_cliente SET ativo = false WHERE cli_codigo = $1 AND for_codigo = $2 AND ativo`,
        [cab.cliente, cab.industria],
      );
      const ins = await cx.query(
        `INSERT INTO promo_cliente (cli_codigo, for_codigo, data_inicio, data_fim, modo, ativo, descricao)
         VALUES ($1, $2, $3::date, $4::date, $5, true, $6) RETURNING promo_id`,
        [
          cab.cliente,
          cab.industria,
          cab.dataInicio,
          cab.dataFim,
          cab.modo,
          cab.descricao,
        ],
      );
      const promoId = Number(ins.rows[0].promo_id);
      const ids = [...resolvidos.keys()];
      const valores = [...resolvidos.values()];
      await cx.query(
        `INSERT INTO promo_cliente_item (promo_id, pro_id, promo_desc_pct, promo_preco_liq)
         SELECT $1, x.pro, CASE WHEN $4 = 'D' THEN x.v::numeric::float8 END, CASE WHEN $4 = 'L' THEN x.v::numeric::float8 END
           FROM unnest($2::int[], $3::text[]) AS x(pro, v)`,
        [promoId, ids, valores, cab.modo],
      );
      return {
        promoId,
        gravados: ids.length,
        naoEncontrados,
        substituida: ativa.rows.length > 0,
      };
    });
    const cx = db(req) as unknown as Leitor;
    const l = await lerUma(req, cx, resultado.promoId);
    const avisos: string[] = [];
    if (resultado.substituida)
      avisos.push(
        "A promoção anterior deste cliente nesta indústria foi desativada.",
      );
    if (resultado.naoEncontrados.length)
      avisos.push(
        `${resultado.naoEncontrados.length} código(s) não encontrado(s) no catálogo: corrija e importe de novo.`,
      );
    if (leitura.ignoradas.length)
      avisos.push(
        `${leitura.ignoradas.length} linha(s) ignorada(s): veja o motivo de cada uma.`,
      );
    res.status(idAtual === null ? 201 : 200).json({
      success: true,
      data: linhaDaApi(l, await hoje(cx)),
      itens_gravados: resultado.gravados,
      codigos_nao_encontrados: resultado.naoEncontrados,
      linhas_ignoradas: leitura.ignoradas,
      avisos,
    });
  } catch (e) {
    responderErro(res, e, "importar");
  }
}

export const importarPromoHandler = (req: Request, res: Response) =>
  importar(req, res, null);

export async function reimportarPromoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  let id: number;
  try {
    id = idDaRota(req);
  } catch (e) {
    responderErro(res, e, "reimportar");
    return;
  }
  await importar(req, res, id);
}

/** DESATIVAR (V1 `PUT /:id/desativar`): soft, nunca apaga. Já desativada = 409. */
export async function desativarPromoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cx = db(req) as unknown as Leitor;
    if (!(await instalada(cx))) throw new ErroDaPromo(409, INDISPONIVEL);
    const id = idDaRota(req);
    const l = await lerUma(req, cx, id);
    if (l.ativo !== "true")
      throw new ErroDaPromo(409, "Esta promoção já está desativada.");
    await cx.query(
      `UPDATE promo_cliente SET ativo = false WHERE promo_id = $1 AND ativo`,
      [id],
    );
    res.json({
      success: true,
      promo_id: id,
      message: "Promoção desativada: deixa de valer nos próximos pedidos.",
    });
  } catch (e) {
    responderErro(res, e, "desativar");
  }
}
