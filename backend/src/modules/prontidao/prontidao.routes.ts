import { Request, Response, Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { calcularProntidao } from "./prontidao.service";

/**
 * `GET /prontidao` — o check-list dos cadastros (Utilitários). Leitura de AGREGADOS, escopo pela carteira de quem pede
 * (ver o cabeçalho de `prontidao.service.ts`). Mesma conta que a tool `prontidao_dos_cadastros` da IRIS.
 */
export const prontidaoRoutes = Router();
prontidaoRoutes.use(authMiddleware);

prontidaoRoutes.get("/", async (req: Request, res: Response) => {
  try {
    res.json({ success: true, data: await calcularProntidao(req) });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error("❌ [PRONTIDAO]:", msg);
    res.status(500).json({
      success: false,
      message: "Não foi possível conferir os cadastros agora.",
    });
  }
});
