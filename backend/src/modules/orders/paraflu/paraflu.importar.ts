/**
 * PARAFLU — IMPORTAÇÃO do faturamento (porte FIEL do V1, 01/12/2026; decisão do Hamilton: «siga fielmente o V1, é o que
 * funciona hoje»). Reproduz `parafluImportHandler` (`RepOne/backend/src/modules/portal/portal.controller.ts:387-660`): o
 * mesmo SQL, na mesma ordem, com as mesmas mensagens. O agrupamento e as guardas de período moram em `paraflu.nucleo.ts`.
 *
 * Por NOTA (`Documento`): se já existe pedido da indústria com esse número, ele é REESCRITO (total, situação `F`, cliente,
 * tabela, vendedor; itens apagados e regravados); senão nasce um pedido `F` novo com a data = dia 1º do Período, cliente 0 se
 * o CNPJ não bate e o vendedor da carteira do cliente. Lotes de 30 notas, cada lote numa transação, cada nota num SAVEPOINT
 * (nota que erra volta ao ponto e vai para a lista de erros; as outras seguem).
 *
 * Diferenças em relação ao V1, SEM efeito no resultado gravado (só plumbing do V2):
 *  · o número do pedido vem de `nextval(pedidos_ped_numero_seq)` UMA VEZ POR PEDIDO NOVO, a sequência que o V2 usa (o V1 pegava
 *    um `nextval` e somava na memória: mesmos números consecutivos, sem a corrida com outro usuário);
 *  · nada vai ao disco (o V1 gravava o upload em `uploads/paraflu` e apagava depois): o arquivo chega em memória.
 * As anomalias do V1 que a LAG conhece (nota com número repetido fundida, devolução sem item, produto fora do catálogo
 * derrubando a nota, UPDATE/DELETE por número do pedido sem filtro de indústria) ficam como estão, por decisão do Hamilton.
 */
import {
  agruparParaImportar,
  parsePeriodo,
  recusaDePeriodo,
  type LinhaDaPlanilha,
  type NotaParaImportar,
} from "./paraflu.nucleo";

export interface Q {
  query(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: Record<string, any>[]; rowCount?: number | null }>; // eslint-disable-line @typescript-eslint/no-explicit-any
}
export interface DepsDoBanco extends Q {
  /** Uma transação (BEGIN/COMMIT/ROLLBACK) com o cliente da conexão. */
  transacao<T>(fn: (c: Q) => Promise<T>): Promise<T>;
}

export interface RespostaImportacao {
  http: number;
  corpo: Record<string, unknown>;
}

export const TAMANHO_DO_LOTE = 30;

const soDigitos = (s: string) => s.replace(/\D/g, "");

export async function importarParaflu(
  db: DepsDoBanco,
  rows: LinhaDaPlanilha[],
  hoje: Date = new Date(),
): Promise<RespostaImportacao> {
  if (!rows.length)
    return { http: 400, corpo: { success: false, message: "Planilha vazia." } };

  const { notas: nfeList } = agruparParaImportar(rows);

  const recusa = recusaDePeriodo(nfeList, hoje.getFullYear());
  if (recusa) return { http: 400, corpo: { success: false, message: recusa } };

  // indústria PARAFLU
  const indRes = await db.query(
    "SELECT for_codigo FROM fornecedores WHERE for_nome ILIKE '%PARAFLU%' OR for_nomered ILIKE '%PARAFLU%' LIMIT 1",
  );
  const parafluId = indRes.rows[0]?.for_codigo ?? null;
  if (!parafluId)
    return {
      http: 400,
      corpo: {
        success: false,
        message:
          "Indústria PARAFLU não encontrada no portfólio. Verifique o cadastro de fornecedores.",
      },
    };

  // tabela padrão ATIVA da indústria (evita erro de NOT NULL)
  let defaultTable = "PADRAO";
  const tabRes = await db.query(
    "SELECT itab_tabela FROM cad_tabelaspre WHERE itab_idindustria = $1 AND COALESCE(itab_status, true) = true LIMIT 1",
    [parafluId],
  );
  if (tabRes.rows.length > 0) defaultTable = tabRes.rows[0]!.itab_tabela;

  // ── pré-carga em bloco ──
  const allCnpjs = [
    ...new Set(
      nfeList
        .map((n) => n.cnpj)
        .filter(Boolean)
        .map((c) => soDigitos(c).padStart(14, "0")),
    ),
  ];
  const clientMap = new Map<
    string,
    { cli_codigo: number; cli_vendedor: number | null }
  >();
  if (allCnpjs.length > 0) {
    const cliRows = await db.query(
      `SELECT cli_codigo, cli_vendedor,
              REPLACE(REPLACE(REPLACE(cli_cnpj,'.',''),'/',''),'-','') AS cnpj_clean
         FROM clientes
        WHERE REPLACE(REPLACE(REPLACE(cli_cnpj,'.',''),'/',''),'-','') = ANY($1::text[])`,
      [allCnpjs],
    );
    for (const r of cliRows.rows)
      clientMap.set(r.cnpj_clean, {
        cli_codigo: r.cli_codigo,
        cli_vendedor: r.cli_vendedor,
      });
  }

  const allDocs = nfeList.map((n) => n.documento.trim());
  const allDocTrunc = nfeList.map((n) =>
    n.documento.replace(/\s+/g, "").substring(0, 10),
  );
  const existMap = new Map<string, string>();
  if (allDocs.length > 0) {
    const exRows = await db.query(
      `SELECT ped_pedido, TRIM(ped_pedindustria) AS pind, TRIM(ped_pedido) AS ppid
         FROM pedidos
        WHERE ped_industria = $1
          AND (TRIM(ped_pedindustria) = ANY($2::text[]) OR TRIM(ped_pedido) = ANY($3::text[]))`,
      [parafluId, allDocs, allDocTrunc],
    );
    for (const r of exRows.rows) {
      existMap.set(r.pind, r.ped_pedido);
      existMap.set(r.ppid, r.ped_pedido);
    }
  }

  const allCodes = [
    ...new Set(nfeList.flatMap((n) => n.items.map((i) => i.codigo))),
  ];
  const prodMap = new Map<string, number>();
  if (allCodes.length > 0) {
    const prodRows = await db.query(
      `SELECT pro_id, pro_codprod, pro_codigonormalizado, pro_codigooriginal
         FROM cad_prod
        WHERE pro_industria = $1
          AND (pro_codprod = ANY($2::text[]) OR pro_codigonormalizado = ANY($2::text[]) OR pro_codigooriginal = ANY($2::text[]))`,
      [parafluId, allCodes],
    );
    for (const r of prodRows.rows) {
      if (r.pro_codprod) prodMap.set(r.pro_codprod, r.pro_id);
      if (r.pro_codigonormalizado)
        prodMap.set(r.pro_codigonormalizado, r.pro_id);
      if (r.pro_codigooriginal) prodMap.set(r.pro_codigooriginal, r.pro_id);
    }
  }

  let inserted = 0;
  let updated = 0;
  const errors: { nfe: string; error: string }[] = [];

  for (let ini = 0; ini < nfeList.length; ini += TAMANHO_DO_LOTE) {
    const lote = nfeList.slice(ini, ini + TAMANHO_DO_LOTE);
    await db.transacao(async (client) => {
      for (const nfe of lote) {
        const savepoint = `nfe_${nfe.documento.replace(/\D/g, "") || Date.now()}`;
        await client.query(`SAVEPOINT ${savepoint}`);
        try {
          const efeito = await gravarNota(client, nfe, {
            parafluId,
            defaultTable,
            clientMap,
            existMap,
            prodMap,
          });
          if (efeito === "novo") inserted++;
          else updated++;
          await client.query(`RELEASE SAVEPOINT ${savepoint}`);
        } catch (e) {
          errors.push({ nfe: nfe.documento, error: (e as Error).message });
          try {
            await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
          } catch {
            /* a transação já caiu: o próximo SAVEPOINT acusa */
          }
        }
      }
    });
  }

  return {
    http: 200,
    corpo: {
      success: true,
      message: `Importação concluída! ${inserted} novos pedidos, ${updated} atualizados.`,
      inserted,
      updated,
      totalNFes: nfeList.length,
      errors: errors.length > 0 ? errors : undefined,
    },
  };
}

async function gravarNota(
  client: Q,
  nfe: NotaParaImportar,
  ctx: {
    parafluId: number;
    defaultTable: string;
    clientMap: Map<string, { cli_codigo: number; cli_vendedor: number | null }>;
    existMap: Map<string, string>;
    prodMap: Map<string, number>;
  },
): Promise<"novo" | "atualizado"> {
  const cnpjClean = nfe.cnpj ? soDigitos(nfe.cnpj).padStart(14, "0") : "";
  const cliRow = ctx.clientMap.get(cnpjClean);
  const cliCodigo = cliRow?.cli_codigo ?? 0;
  const cliVendedor = cliRow?.cli_vendedor ?? null;
  // Período já validado (guarda de data) → sempre válido aqui
  const pedData = parsePeriodo(nfe.periodo)!.iso;

  const pedPedidoStr = nfe.documento.replace(/\s+/g, "").substring(0, 10);
  const existingPedido =
    ctx.existMap.get(nfe.documento.trim()) ?? ctx.existMap.get(pedPedidoStr);

  const INSERT_ITEM = `INSERT INTO itens_ped (ite_pedido,ite_seq,ite_industria,ite_produto,ite_nomeprod,ite_quant,ite_puni,ite_totbruto,ite_puniliq,ite_totliquido,ite_idproduto)
                       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`;

  if (existingPedido) {
    await client.query(
      `UPDATE pedidos SET ped_totbruto=$1, ped_totliq=$2, ped_situacao='F',
       ped_cliente   = CASE WHEN $3 > 0   THEN $3 ELSE ped_cliente  END,
       ped_numpedcli = CASE WHEN $4 != '' THEN $4 ELSE ped_numpedcli END,
       ped_tabela    = CASE WHEN COALESCE(ped_tabela,'') = '' THEN $5 ELSE ped_tabela END,
       ped_vendedor  = CASE WHEN $6 > 0   THEN $6 ELSE ped_vendedor END
       WHERE TRIM(ped_pedido) = TRIM($7)`,
      [
        nfe.totalFat,
        nfe.totalFat,
        cliCodigo,
        nfe.pedidoCompra || "",
        ctx.defaultTable,
        cliVendedor ?? 0,
        existingPedido,
      ],
    );
    await client.query(
      "DELETE FROM itens_ped WHERE TRIM(ite_pedido) = TRIM($1)",
      [existingPedido],
    );
    for (let i = 0; i < nfe.items.length; i++) {
      const item = nfe.items[i]!;
      const proId = ctx.prodMap.get(item.codigo);
      if (!proId)
        throw new Error(
          `Produto ${item.codigo} não encontrado no cadastro para a indústria Paraflu.`,
        );
      await client.query(INSERT_ITEM, [
        existingPedido,
        i + 1,
        ctx.parafluId,
        item.codigo,
        item.descricao,
        item.quantidade,
        item.precoUnitario,
        item.valor,
        item.precoUnitario,
        item.valor,
        proId,
      ]);
    }
    return "atualizado";
  }

  const seq = await client.query(
    "SELECT nextval('pedidos_ped_numero_seq') AS n",
  );
  const pedNumero = Number(seq.rows[0]!.n);
  await client.query(
    `INSERT INTO pedidos (ped_data,ped_situacao,ped_numero,ped_pedido,ped_cliente,ped_industria,ped_totbruto,ped_totliq,ped_pedindustria,ped_numpedcli,ped_obs,ped_tabela,ped_transp,ped_vendedor)
     VALUES ($1,'F',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      pedData,
      pedNumero,
      pedPedidoStr,
      cliCodigo,
      ctx.parafluId,
      nfe.totalFat,
      nfe.totalFat,
      nfe.documento,
      nfe.pedidoCompra || "",
      "Importado via Portal Paraflu",
      ctx.defaultTable,
      0,
      cliVendedor ?? 0,
    ],
  );
  for (let i = 0; i < nfe.items.length; i++) {
    const item = nfe.items[i]!;
    const proId = ctx.prodMap.get(item.codigo);
    if (!proId)
      throw new Error(
        `Produto ${item.codigo} não encontrado no cadastro para a indústria Paraflu.`,
      );
    await client.query(INSERT_ITEM, [
      pedPedidoStr,
      i + 1,
      ctx.parafluId,
      item.codigo,
      item.descricao,
      item.quantidade,
      item.precoUnitario,
      item.valor,
      item.precoUnitario,
      item.valor,
      proId,
    ]);
  }
  return "novo";
}
