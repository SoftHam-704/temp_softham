import { NextFunction, Request, Response } from "express";
import { extrairPdfDigital, textoDoDocumento } from "./extratorPdfDigital";
import { parsearPedidoSolopes } from "./parserPedidoSolopes";
import { montarPreviaPedidoIa } from "./previaPedidoPdf";
import {
  analisarTextoDoPedidoComIa,
  configuracaoPdfIa,
  ErroAnalisePedidoIa,
} from "./analisePedidoComIa.service";
import {
  avisoMensalDaAnalisePdfIa,
  ErroLimiteAnalisePedidoIa,
  finalizarAnalisePedidoIa,
  reservarAnalisePedidoIa,
  type ReservaAnalisePedidoIa,
} from "./limiteAnalisePedidoIa.service";
import { resolverLotePeloDePara } from "./deParaClienteProduto.service";
import { carregarCatalogoDaIndustria } from "./catalogoPreviaPedidoPdf.service";

let avisoDePrecoJaLogado = false;

/** Kill switch + contrato de dados ANTES de ler/alocar o PDF bruto. */
export function exigirAnalisePdfIaConfigurada(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  try {
    const cfg = configuracaoPdfIa();
    /* O aviso de preço vencido é OPERACIONAL — para quem administra, não
       para o REP. Vai pro log do servidor, e não pro `avisoDeCusto` da
       resposta: quem está digitando um pedido não pode nada a respeito de
       conferir tabela de preço da OpenAI, e recado que o leitor não pode
       atender vira ruído que ele aprende a pular.

       Uma vez por processo: a rota é chamada a cada análise, e repetir a
       mesma linha afogaria o log justamente quando ele importa. */
    if (cfg.avisoDePreco && !avisoDePrecoJaLogado) {
      avisoDePrecoJaLogado = true;
      console.warn(`⚠️  [pdf-ia] ${cfg.avisoDePreco}`);
    }
    next();
  } catch (erro) {
    if (erro instanceof ErroAnalisePedidoIa) {
      res.status(erro.status).json({ code: erro.code, message: erro.message });
      return;
    }
    next(erro);
  }
}

function respostaDaExtracaoFalha(codigo: string, mensagem: string) {
  return { estado: "recusada" as const, codigo, mensagem };
}

export async function analisarPedidoPdfComIaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const corpo = req.body;
  if (!Buffer.isBuffer(corpo) || corpo.length === 0) {
    res.status(400).json({
      code: "PDF_AUSENTE",
      message:
        "Envie o PDF no corpo da requisição, com Content-Type: application/pdf.",
    });
    return;
  }
  const contexto = req.contextoPreviaPedidoPdf;
  if (!contexto) {
    res.status(400).json({
      code: "CONTEXTO_DA_PREVIA_INVALIDO",
      message: "Informe cliente e indústria válidos antes de enviar o PDF.",
    });
    return;
  }

  const extracao = await extrairPdfDigital(new Uint8Array(corpo));
  if (!extracao.ok) {
    res
      .status(422)
      .json(respostaDaExtracaoFalha(extracao.codigo, extracao.mensagem));
    return;
  }
  const texto = textoDoDocumento(extracao.documento);
  if (parsearPedidoSolopes(texto).itens.length > 0) {
    res.status(409).json({
      code: "ANALISE_IA_NAO_NECESSARIA",
      message:
        "Este layout já é reconhecido pela leitura local; use a prévia sem IA.",
    });
    return;
  }

  let reserva: ReservaAnalisePedidoIa | null = null;
  const inicio = Date.now();
  try {
    reserva = await reservarAnalisePedidoIa(req.user);
    const analise = await analisarTextoDoPedidoComIa(texto);
    // A IA propõe códigos; os produtos continuam sendo resolvidos pelo mesmo
    // de-para/catálogo determinístico do parser local, nesta ordem.
    const dePara = await resolverLotePeloDePara(
      req,
      contexto.cliCodigo,
      contexto.industriaId,
      analise.itens.map((item) => item.codigoFabrica ?? ""),
    );
    const catalogo = await carregarCatalogoDaIndustria(
      req,
      contexto.industriaId,
    );
    const previa = montarPreviaPedidoIa(analise.itens, texto, catalogo, dePara);
    await finalizarAnalisePedidoIa(
      reserva,
      analise.uso,
      "ok",
      Date.now() - inicio,
    );
    const avisoDeCusto = await avisoMensalDaAnalisePdfIa(reserva.empresaId);
    res.json({ ...previa, avisoDeCusto });
  } catch (erro) {
    const codigo =
      erro instanceof ErroAnalisePedidoIa ||
      erro instanceof ErroLimiteAnalisePedidoIa
        ? erro.code
        : "PDF_IA_FALHOU";
    const status =
      erro instanceof ErroAnalisePedidoIa ||
      erro instanceof ErroLimiteAnalisePedidoIa
        ? erro.status
        : 503;
    const message =
      erro instanceof ErroAnalisePedidoIa ||
      erro instanceof ErroLimiteAnalisePedidoIa
        ? erro.message
        : "A análise por IA não pôde ser concluída. A prévia continua bloqueada.";
    if (reserva) {
      /* 🔴 O uso do provedor SOBREVIVE à rejeição.
         Se a OpenAI respondeu e cobrou, `erro.uso` vem preenchido — e é ele
         que vai para `iris_uso`, não `null`. Gravar zero aqui escondia
         dinheiro gasto: no piloto de 2026-08-27 a chamada custou de verdade e
         a linha saiu com custo e tokens zerados.

         `undefined` quando a falha foi ANTES da chamada (gate, cota, timeout):
         aí não houve cobrança, e zero é a verdade. */
      const usoCobrado =
        erro instanceof ErroAnalisePedidoIa ? (erro.uso ?? null) : null;
      await finalizarAnalisePedidoIa(
        reserva,
        usoCobrado,
        codigo.toLowerCase(),
        Date.now() - inicio,
      );
    }
    // Não registrar o conteúdo do documento nem a resposta do provedor.
    if (
      !(erro instanceof ErroAnalisePedidoIa) &&
      !(erro instanceof ErroLimiteAnalisePedidoIa)
    ) {
      console.error(
        "⚠️ [orders/pdf-ia] falha interna:",
        erro instanceof Error ? erro.message : erro,
      );
    }
    res.status(status).json({ code: codigo, message });
  }
}
