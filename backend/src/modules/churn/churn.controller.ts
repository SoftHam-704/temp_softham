import { Request, Response } from "express";
import { analisarChurn } from "./churn.service";
import { comDerivadosDaCarteira } from "./carteira.derivados";
import { analisarSellout } from "./sellout.service";

/** A porta HTTP. Toda a regra vive em `churn.service.ts` — ler o cabeçalho de
 *  lá pro desenho e pra descoberta que originou o módulo. */

// ─── GET /churn/carteira?janela=&limite= ─────────────────────────────────────
export async function analisarCarteiraHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const analise = await analisarChurn(req, {
      janelaDias: Number.parseInt(String(req.query.janela ?? ""), 10) || 180,
      limite: Number.parseInt(String(req.query.limite ?? ""), 10) || 100,
      // a tela precisa do telefone (WhatsApp/ligar); as tools da IRIS NÃO (ver `ClienteEmRisco.telefone`)
      incluirContato: true,
      // peças e pedidos por janela, FIXOS no detalhe do cliente (E3a): campos aditivos, só para a tela
      incluirVolumes: true,
    });
    // as contas da janela (% da concentração, total em risco) vêm prontas: a tela só exibe
    res.json({ success: true, ...comDerivadosDaCarteira(analise) });
  } catch (error: any) {
    console.error("❌ [CHURN] carteira:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /churn/sellout?janela=&limite= ──────────────────────────────────────
/** A porta HTTP do sell-out. Regra em `sellout.service.ts` — ler o cabeçalho
 *  de lá, principalmente a armadilha das indústrias que NÃO mandam o dado. */
export async function analisarSelloutHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const analise = await analisarSellout(req, {
      janelaMeses: Number.parseInt(String(req.query.janela ?? ""), 10) || 12,
      limite: Number.parseInt(String(req.query.limite ?? ""), 10) || 100,
    });
    res.json({ success: true, ...analise });
  } catch (error: any) {
    console.error("❌ [SELLOUT]:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}
