import { Request, Response } from "express";
import {
  criarDePara,
  revogarDePara,
  listarDePara,
  DeParaFalha,
} from "./deParaClienteProduto.service";
import { db } from "../../../shared/db";
import { clienteNaCarteira, escopoDoRequest } from "../../../shared/carteira";

/* ============================================================================
   As portas HTTP do de-para. A regra vive no service — ler o cabeçalho de lá,
   principalmente o motivo de nenhuma normalização acontecer em JavaScript.

   ⚠️ `cli_codigo` e `industria_id` vêm do CORPO e são resolvidos pelo cliente
   da API — mas isso NÃO é o mesmo que "vêm do PDF". O `PDF-D-07a` exige que a
   tela os resolva e o servidor os valide ANTES da gravação; a validação de que
   eles existem, e de que o produto pertence à indústria, é feita pelo BANCO
   (FK composta) e traduzida aqui em 400. Nenhum de-para nasce de escopo que o
   banco não reconheça.

   Autorização: `authMiddleware` + `requireLabTenant`, montados nas rotas —
   qualquer usuário que opera cria e revoga (Hamilton, PDF-D-07c).
   ============================================================================ */

function num(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

/* 🔒 Carteira: o de-para pertence a um CLIENTE. Cliente fora da carteira do operador (ou inexistente)
   = 404 idêntico, como na prévia de PDF. */
function naoEncontrado(res: Response) {
  return res.status(404).json({
    code: "DE_PARA_NAO_ENCONTRADO",
    message: "Cliente ou de-para não está disponível nesta sessão.",
  });
}

function tratar(res: Response, e: unknown, ctx: string) {
  if (e instanceof DeParaFalha) {
    return res.status(e.statusCode).json({ code: e.code, message: e.message });
  }
  console.error(`❌ [DE-PARA] ${ctx}:`, e instanceof Error ? e.message : e);
  return res
    .status(500)
    .json({ code: "INTERNAL_ERROR", message: "Erro ao processar o de-para." });
}

// ─── POST /orders/de-para ────────────────────────────────────────────────────
export async function criarDeParaHandler(req: Request, res: Response) {
  try {
    const cli = num(req.body?.cli_codigo);
    const ind = num(req.body?.industria_id);
    const prod = num(req.body?.produto_id);
    const bruto =
      typeof req.body?.codigo_externo_bruto === "string"
        ? req.body.codigo_externo_bruto
        : "";

    if (cli === null || ind === null || prod === null || !bruto.trim()) {
      return res.status(400).json({
        code: "DADO_INVALIDO",
        message:
          "Informe cli_codigo, industria_id, produto_id e codigo_externo_bruto.",
      });
    }

    /* O usuário do TOKEN é a autoria — nunca um campo do corpo. Aceitar
       `criado_por` do cliente deixaria qualquer um assinar decisão no nome de
       outro, e a FK de autoria perderia o sentido. */
    const autor = num(req.user?.userId);
    if (autor === null) {
      return res.status(401).json({
        code: "SEM_AUTOR",
        message: "Token sem usuário identificável.",
      });
    }

    if (!(await clienteNaCarteira(req, cli))) return naoEncontrado(res);

    const registro = await criarDePara(req, {
      cliCodigo: cli,
      industriaId: ind,
      /* Vai BRUTO, com espaços e pontuação. O banco normaliza. */
      codigoExternoBruto: bruto,
      produtoId: prod,
      criadoPor: autor,
    });
    return res.status(201).json({ success: true, data: registro });
  } catch (e) {
    return tratar(res, e, "criar");
  }
}

// ─── PATCH /orders/de-para/:id/revogar ───────────────────────────────────────
export async function revogarDeParaHandler(req: Request, res: Response) {
  try {
    const autor = num(req.user?.userId);
    if (autor === null) {
      return res.status(401).json({
        code: "SEM_AUTOR",
        message: "Token sem usuário identificável.",
      });
    }
    /* revogar chega só com o id do de-para: acha o cliente dele e aplica a mesma guarda.
       Id que não existe também dá 404 para o operador restrito (não revela quais existem). */
    const escopo = await escopoDoRequest(req);
    if (escopo.modo !== "livre") {
      const dono = /^[0-9]+$/.test(String(req.params.id))
        ? await db(req).query(
            `SELECT cli_codigo FROM ped_de_para_cliente_produto WHERE de_para_id = $1::bigint`,
            [String(req.params.id)],
          )
        : { rows: [] };
      const cliDono = num(dono.rows[0]?.cli_codigo);
      if (cliDono === null || !(await clienteNaCarteira(req, cliDono, escopo)))
        return naoEncontrado(res);
    }
    const registro = await revogarDePara(req, {
      deParaId: String(req.params.id),
      revogadoPor: autor,
      motivo: typeof req.body?.motivo === "string" ? req.body.motivo : "",
    });
    return res.json({ success: true, data: registro });
  } catch (e) {
    return tratar(res, e, "revogar");
  }
}

// ─── GET /orders/de-para ─────────────────────────────────────────────────────
export async function listarDeParaHandler(req: Request, res: Response) {
  try {
    const cliFiltro = num(req.query.cli_codigo);
    const escopo = await escopoDoRequest(req);
    if (cliFiltro !== null) {
      if (!(await clienteNaCarteira(req, cliFiltro, escopo)))
        return naoEncontrado(res);
    } else if (escopo.modo !== "livre") {
      /* Sem cliente, listar = a empresa inteira: operador restrito/sem vínculo falha FECHADO. */
      return res.status(400).json({
        code: "CLIENTE_OBRIGATORIO",
        message: "Informe cli_codigo para listar os de-para.",
      });
    }
    const registros = await listarDePara(req, {
      cliCodigo: cliFiltro ?? undefined,
      industriaId: num(req.query.industria_id) ?? undefined,
      codigoExterno:
        typeof req.query.codigo === "string" && req.query.codigo
          ? req.query.codigo
          : undefined,
      incluirRevogados: req.query.revogados === "true",
      limite: num(req.query.limite) ?? undefined,
    });
    return res.json({ success: true, data: registros });
  } catch (e) {
    return tratar(res, e, "listar");
  }
}
