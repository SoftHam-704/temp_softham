import { Request, Response } from "express";
import { db } from "../../shared/db";
import { withTransaction } from "../../config/db";
import {
  ErroPrevia,
  gravarPrevia,
  montarPrevia,
  validarEntrada,
} from "./importar-arquivo";

/**
 * `POST /price-tables/importar-arquivo/previa` e `/gravar` — Tabela de Preços, enviar arquivo + prévia (Onda 2, 2.7).
 * Escrita é ADMINISTRATIVA: `requireMasterWrite` (topo de `price-tables.routes.ts`) barra quem não é master/gerência
 * — inclusive a prévia, que é POST (só quem pode gravar vê o que gravaria). A planilha `.xlsx` chega aqui já como CSV
 * (o navegador converte); o texto vem em `texto`. Regras e limites: `importar-arquivo.ts` / `arquivo-precos.ts`.
 */

const MSG_INDUSTRIA_NAO_ENCONTRADA = "Indústria não encontrada.";

function responderErro(res: Response, e: unknown, rotulo: string): void {
  if (e instanceof ErroPrevia) {
    res
      .status(e.http)
      .json({ success: false, code: e.codigo, message: e.message });
    return;
  }
  const pg = e as { code?: string; message?: string };
  if (pg?.code === "23505") {
    res.status(409).json({
      success: false,
      code: "PREVIA_DESATUALIZADA",
      message:
        "O cadastro mudou durante a gravação (código já existente). Nada foi gravado; envie o arquivo de novo.",
    });
    return;
  }
  console.error(`❌ [PRICE-TABLES] ${rotulo}: ${pg?.message ?? String(e)}`);
  res.status(500).json({
    success: false,
    message: "Não foi possível processar o arquivo. Nada foi gravado.",
  });
}

async function industriaExiste(
  req: Request,
  industria: number,
): Promise<boolean> {
  const r = await db(req).query(
    `SELECT 1 FROM fornecedores WHERE for_codigo = $1`,
    [industria],
  );
  return r.rows.length > 0;
}

function lerCorpo(req: Request) {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const soAtivos = b.soAtivos === true;
  const { industria, tabela } = validarEntrada(b.industria, b.tabela);
  if (typeof b.texto !== "string" || b.texto.trim() === "") {
    throw new ErroPrevia(
      400,
      "ARQUIVO_VAZIO",
      "Envie o arquivo (o conteúdo veio vazio).",
    );
  }
  return { industria, tabela, texto: b.texto, b, soAtivos };
}

export async function previaImportacaoArquivoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { industria, tabela, texto, soAtivos } = lerCorpo(req);
    if (!(await industriaExiste(req, industria))) {
      res
        .status(404)
        .json({ success: false, message: MSG_INDUSTRIA_NAO_ENCONTRADA });
      return;
    }
    const previa = await montarPrevia(db(req), {
      industria,
      tabela,
      texto,
      soAtivos,
    });
    res.json({ success: true, data: previa });
  } catch (e) {
    responderErro(res, e, "importar-arquivo/previa");
  }
}

export async function gravarImportacaoArquivoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { industria, tabela, texto, b, soAtivos } = lerCorpo(req);
    const previaId = String(b.previaId ?? "");
    if (!previaId) {
      throw new ErroPrevia(
        400,
        "PREVIA_OBRIGATORIA",
        "Falta a prévia: veja a prévia do arquivo antes de gravar.",
      );
    }
    if (!(await industriaExiste(req, industria))) {
      res
        .status(404)
        .json({ success: false, message: MSG_INDUSTRIA_NAO_ENCONTRADA });
      return;
    }
    const data = (v: unknown) =>
      typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
    const r = await withTransaction((client) =>
      gravarPrevia(client, {
        industria,
        tabela,
        texto,
        previaId,
        dataTabela: data(b.dataTabela),
        dataVencimento: data(b.dataVencimento),
        soAtivos,
      }),
    );
    // Registro de quem importou e quando: o módulo não tem tabela de auditoria (e esta missão não cria DDL),
    // então fica no log estruturado do servidor, com o hash da prévia que foi confirmada.
    console.info(
      JSON.stringify({
        evento: "tabela-precos.importar-arquivo",
        quando: new Date().toISOString(),
        usuarioId: req.user?.userId ?? null,
        usuario: (req.user as { name?: string } | undefined)?.name ?? null,
        industria,
        tabela,
        previaId: r.previaId,
        alterados: r.alterados,
        produtosNovos: r.produtosNovos,
        novosNaTabela: r.novosNaTabela,
        soAtivos,
        inativados: r.inativados ?? null,
        reativados: r.reativados ?? null,
      }),
    );
    res.json({ success: true, message: "Importação concluída.", data: r });
  } catch (e) {
    responderErro(res, e, "importar-arquivo/gravar");
  }
}
