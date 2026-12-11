/**
 * Rotas do funil «Importar para o pedido» (R4 B1). Camada FINA: corpo e `Idempotency-Key` → serviço; erros pelo `guardado`
 * da casa (a mesma tradução de erro das demais rotas de pedido, RN-52). Nenhuma regra aqui.
 *   POST /orders/importar/casar     — só LÊ (`leituraV2`)
 *   POST /orders/importar/rascunho  — ESCRITA (`escrita("incluir")`, só no ensaio)
 */
import { guardado } from "../pedido.controller";
import {
  casarImportacao,
  criarRascunhoDaImportacao,
  type CorpoDoImportar,
} from "./importar.service";

const corpoDoImportar = (b: unknown): CorpoDoImportar =>
  b !== null && typeof b === "object" && !Array.isArray(b)
    ? (b as CorpoDoImportar)
    : {};

export const importarCasarHandler = guardado(async (req, res) => {
  const r = await casarImportacao(req, corpoDoImportar(req.body));
  res.status(200).json({ success: true, data: r });
});

export const importarRascunhoHandler = guardado(async (req, res) => {
  const chave = req.header("idempotency-key")?.trim();
  const r = await criarRascunhoDaImportacao(
    req,
    corpoDoImportar(req.body),
    chave === undefined || chave === "" ? undefined : chave,
  );
  res.setHeader("ETag", `"v${r.rascunho.versao}"`);
  res.status(201).json({ success: true, data: r });
});
