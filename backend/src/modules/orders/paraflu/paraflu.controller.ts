/**
 * PARAFLU — as duas rotas (porte FIEL do V1; ver `paraflu.nucleo.ts` e `paraflu.importar.ts`):
 *   POST /orders/paraflu/previa    → o resumo por nota, SEM gravar (V1 `parafluPreviewHandler`)
 *   POST /orders/paraflu/importar  → grava (V1 `parafluImportHandler`)
 * O arquivo .xlsx/.xls chega no CORPO (`application/octet-stream`, até 15 MB, como o V1): em memória, nada vai ao disco.
 * As duas passam pelo pacote de ESCRITA de pedido (`incluir` + `modificar`, laboratório e tenant de escrita): fora de um tenant
 * liberado para escrever, 403, e o resto do V2 segue sem gravar. A importação escreve em pedidos F e REESCREVE os itens dos
 * pedidos existentes (como o V1); por isso a trava é a mesma de toda escrita de pedido.
 */
import type { Request, RequestHandler, Response } from "express";
import { query, withTransaction } from "../../../config/db";
import { responderErro } from "../pedido.controller";
import { exigirTenantDeEscrita } from "../pedido.service";
import { importarParaflu } from "./paraflu.importar";
import { lerPlanilhaParaflu, previaParaflu } from "./paraflu.nucleo";

export const LIMITE_PARAFLU_BYTES = 15 * 1024 * 1024;

function arquivoDoCorpo(req: Request, res: Response): Buffer | null {
  const b = req.body as unknown;
  if (!Buffer.isBuffer(b) || b.length === 0) {
    res
      .status(400)
      .json({ success: false, message: "Nenhum arquivo enviado." });
    return null;
  }
  return b;
}

/** Erro de leitura da planilha: o texto do V1 vai ao REP (400). Qualquer outro erro é interno. */
function lerOuResponder(b: Buffer, res: Response) {
  try {
    return lerPlanilhaParaflu(b);
  } catch (e) {
    res.status(400).json({ success: false, message: (e as Error).message });
    return null;
  }
}

export const parafluPreviaHandler: RequestHandler = (req, res) => {
  try {
    exigirTenantDeEscrita(req);
    const b = arquivoDoCorpo(req, res);
    if (!b) return;
    const rows = lerOuResponder(b, res);
    if (!rows) return;
    res.setHeader("Cache-Control", "no-store");
    const p = previaParaflu(rows);
    res.json({
      success: true,
      ...p,
      totalFaturado: p.data.reduce((s, n) => s + n.totalFat, 0),
    });
  } catch (e) {
    responderErro(res, e);
  }
};

export const parafluImportarHandler: RequestHandler = async (req, res) => {
  try {
    exigirTenantDeEscrita(req);
  } catch (e) {
    responderErro(res, e); // 403 TENANT_NAO_AUTORIZADO / escrita desligada, com a frase de REP
    return;
  }
  try {
    const b = arquivoDoCorpo(req, res);
    if (!b) return;
    const rows = lerOuResponder(b, res);
    if (!rows) return;
    const r = await importarParaflu(
      {
        query: (s, p) => query(s, p as unknown[]) as never,
        transacao: (fn) => withTransaction((c) => fn(c as never)),
      },
      rows,
    );
    const c = r.corpo as {
      inserted?: number;
      updated?: number;
      totalNFes?: number;
      errors?: unknown[];
    };
    console.info(
      JSON.stringify({
        evento: "paraflu.importar",
        quando: new Date().toISOString(),
        usuarioId: req.user?.userId ?? null,
        http: r.http,
        linhas: rows.length,
        notas: c.totalNFes ?? null,
        novos: c.inserted ?? null,
        atualizados: c.updated ?? null,
        erros: c.errors?.length ?? 0,
      }),
    );
    res.status(r.http).json(r.corpo);
  } catch (e) {
    console.error(
      `❌ [paraflu] importar: ${e instanceof Error ? e.message : String(e)}`,
    );
    res.status(500).json({
      success: false,
      message:
        "Não foi possível concluir a importação agora. Avise o suporte se continuar.",
    });
  }
};

/** Falha do `raw` (arquivo acima do limite, corpo inválido): texto do V1, em JSON. */
export const tratarErroDoParaflu = (
  err: unknown,
  _req: Request,
  res: Response,
  next: (e?: unknown) => void,
): void => {
  const e = err as { type?: string; status?: number };
  if (e?.type === "entity.too.large")
    res.status(413).json({
      success: false,
      message:
        "Arquivo muito grande (máx. 15 MB). Exporte um intervalo menor no portal PARAFLU e importe em partes.",
    });
  else next(err);
};
