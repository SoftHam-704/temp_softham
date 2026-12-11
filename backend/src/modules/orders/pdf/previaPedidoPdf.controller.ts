import { Request, Response } from "express";
import {
  montarPreviaPedidoSolopes,
  prepararPedidoPdf,
} from "./previaPedidoPdf";
import { resolverLotePeloDePara } from "./deParaClienteProduto.service";
import { carregarCatalogoDaIndustria } from "./catalogoPreviaPedidoPdf.service";

/* ============================================================================
   POST /orders/previa-pdf — a porta da Fase 1.

   O QUE ELA FAZ: recebe um PDF digital, devolve a PRÉVIA dos itens com
   evidência (offset + trecho) e o resultado do match contra o catálogo.

   O QUE ELA NÃO FAZ, e é desenho, não falta de tempo:
     · não CRIA pedido (Pedidos é redesenho, frente final do roteiro);
     · não PERSISTE o PDF (PDF-D-03 em aberto);
     · não chama modelo de IA (PDF-D-02 em aberto);
     · não CRIA nem REVOCA de-para: só aplica uma decisão humana já existente.

   Ela mostra e pede olho humano. É piloto de motor, não funcionalidade
   entregue — e o ledger do war game registra que Hamilton aprovou sabendo disso.

   ⚠️ PROTEGIDA POR `requireLabTenant` (PDF-D-08). O pool do V2 fixa o
   `search_path` NA CONEXÃO, sem resolver tenant por requisição — sem a trava,
   esta rota casaria o pedido de um REP contra a carteira de outro. Ver o
   middleware para a dívida completa.
   ============================================================================ */

/** 20 MB. Pedido de 200 itens digitalizado dá ~70 KB; 20 MB é folga larga e
 *  ainda barra upload absurdo antes de gastar CPU com pdfjs. */
export const LIMITE_PDF_BYTES = 20 * 1024 * 1024;

/**
 * Catálogo da indústria já confirmada, em memória, para o fallback do match.
 *
 * Lê `cad_prod` do schema que o pool já fixou (`search_path`) e filtra pela
 * indústria que o middleware validou antes do upload. O catálogo não pode
 * atravessar para outra indústria só porque o REP a enxerga na carteira.
 *
 * `pro_conversao` vem junto: guarda o código do CONCORRENTE do mesmo item, e o
 * cliente frequentemente pede por ele (14,6% da frota preenche — medido em
 * 2026-08-26). É a última camada do matcher.
 */
export async function previaPedidoPdfHandler(req: Request, res: Response) {
  const corpo = req.body;

  /* `express.raw` entrega Buffer. Corpo vazio chega como Buffer de tamanho 0 —
     não como undefined —, então checar os dois. */
  if (!Buffer.isBuffer(corpo) || corpo.length === 0) {
    return res.status(400).json({
      code: "PDF_AUSENTE",
      message:
        "Envie o PDF no corpo da requisição, com Content-Type: application/pdf.",
    });
  }

  try {
    const preparado = await prepararPedidoPdf(new Uint8Array(corpo));
    if ("estado" in preparado) {
      return res.status(422).json(preparado);
    }

    const contexto = req.contextoPreviaPedidoPdf;
    if (!contexto) {
      // Defesa de fronteira: a rota registra o middleware acima, mas handler
      // chamado isoladamente em teste não pode cair para catálogo sem escopo.
      return res.status(400).json({
        code: "CONTEXTO_DA_PREVIA_INVALIDO",
        message: "Informe cliente e indústria válidos antes de enviar o PDF.",
      });
    }

    // A ordem é parte do contrato: uma decisão humana ativa vence o catálogo
    // global. Só depois consultamos o fallback determinístico.
    const dePara = await resolverLotePeloDePara(
      req,
      contexto.cliCodigo,
      contexto.industriaId,
      preparado.itens.map((item) => item.codigoFabrica),
    );
    const catalogo = await carregarCatalogoDaIndustria(
      req,
      contexto.industriaId,
    );
    return res.json(montarPreviaPedidoSolopes(preparado, catalogo, dePara));
  } catch (erro) {
    console.error("❌ [orders/previa-pdf] falha ao gerar prévia:", erro);
    return res.status(500).json({
      code: "PREVIA_FALHOU",
      message: "Não foi possível processar o PDF.",
    });
  }
}
