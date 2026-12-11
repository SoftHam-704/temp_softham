/**
 * ROTAS PÚBLICAS DO PORTAL DO LOJISTA (F2: leitura; F3: prévia e envio da cotação). Esta é a PORTA ÚNICA da rota pública do V2: nenhum `authMiddleware`,
 * nenhum JWT, nenhum `db(req)` aqui. TODO handler é um `comLink(...)` (o link é resolvido DENTRO da transação da leitura, que
 * só recebe `{ cx, link }`); o schema vem do servidor e o cliente vem do link — nunca da URL. Montado em `/portal-pub` (fora, `/api/portal-pub`).
 * F3: duas rotas POST, com o corpo JSON limitado (`TETO_DO_CORPO`): a PRÉVIA (`comLink`, somente leitura) e o ENVIO (`comEnvio`,
 * a ÚNICA que grava: guarda de escrita antes de qualquer SQL).
 */
import express, {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import {
  MAX_DESLOCAMENTO_DE_PRODUTOS,
  MAX_PAGINA_DE_PEDIDOS,
  MAX_PRODUTOS_POR_PAGINA,
  MAX_TEXTO_DE_BUSCA,
  exigirIndustria,
  lerCurvaAbc,
  lerLogotiposDaTabela,
  lerPainel,
  lerPedidos,
  lerPolitica,
  lerProdutos,
  lerRecompra,
  lerTabelaDePrecos,
  lerValidacao,
} from "./portal-pub.leitura";
import {
  TETO_DO_CORPO,
  enviarCotacao,
  lerPreviaDaCotacao,
} from "./portal-pub.cotacao";
import { limitadores } from "./portal-pub.limites";
import {
  antesDoCorpo,
  comEnvio,
  comLink,
  responderErro,
} from "./portal-pub.middleware";
import { ErroPortal } from "./portal-pub.tipos";

/** Texto simples da query: uma única ocorrência, string; qualquer outra forma (lista, objeto) é entrada inválida. */
function texto(v: unknown, max: number): string {
  if (v === undefined) return "";
  if (typeof v !== "string" || v.length > max) {
    throw new ErroPortal("PARAMETRO_INVALIDO");
  }
  return v.trim();
}

function inteiro(v: unknown, padrao: number, min: number, max: number): number {
  if (v === undefined) return padrao;
  if (typeof v !== "string" || !/^\d{1,9}$/.test(v)) {
    throw new ErroPortal("PARAMETRO_INVALIDO");
  }
  const n = Number.parseInt(v, 10);
  if (n < min || n > max) throw new ErroPortal("PARAMETRO_INVALIDO");
  return n;
}

export const portalPubRoutes = Router();

portalPubRoutes.get(
  "/validate",
  comLink("validate", (cx, link) => lerValidacao(cx, link)),
);

portalPubRoutes.get(
  "/pedidos",
  comLink("pedidos", (cx, link, req) => {
    const bruto = req.query["industria"];
    const industria =
      bruto === undefined || bruto === "0"
        ? undefined
        : exigirIndustria(link, bruto);
    const pagina = inteiro(req.query["pagina"], 1, 1, MAX_PAGINA_DE_PEDIDOS);
    return lerPedidos(cx, link, { industria, pagina });
  }),
);

portalPubRoutes.get(
  "/politica",
  comLink("politica", (cx, link, req) =>
    lerPolitica(cx, link, exigirIndustria(link, req.query["industria"])),
  ),
);

portalPubRoutes.get(
  "/produtos",
  comLink("produtos", (cx, link, req) => {
    const ind = exigirIndustria(link, req.query["industria"]);
    const cat = req.query["categoria"];
    const categoria =
      cat === undefined || cat === "" ? null : inteiro(cat, 0, 0, 999_999_999);
    return lerProdutos(cx, link, ind, {
      q: texto(req.query["q"], MAX_TEXTO_DE_BUSCA),
      categoria,
      limite: inteiro(req.query["limit"], 20, 1, MAX_PRODUTOS_POR_PAGINA),
      deslocamento: inteiro(
        req.query["offset"],
        0,
        0,
        MAX_DESLOCAMENTO_DE_PRODUTOS,
      ),
    });
  }),
);

portalPubRoutes.get(
  "/abc",
  comLink("abc", (cx, link, req) =>
    lerCurvaAbc(cx, link, exigirIndustria(link, req.query["industria"])),
  ),
);

portalPubRoutes.get(
  "/recompra",
  comLink("recompra", (cx, link, req) =>
    lerRecompra(cx, link, exigirIndustria(link, req.query["industria"])),
  ),
);

portalPubRoutes.get(
  "/painel",
  comLink("painel", (cx, link, req) =>
    lerPainel(cx, link, exigirIndustria(link, req.query["industria"])),
  ),
);

/* F6 (achado 3): a rota mais pesada tem teto PRÓPRIO por link (além do da leitura), contado ANTES de qualquer consulta da tabela */
portalPubRoutes.get(
  "/tabela-precos",
  comLink("tabela-precos", (cx, link, req) => {
    if (limitadores().tabelaPorLink.excedeu(link.linkId)) {
      throw new ErroPortal("MUITAS_REQUISICOES", 60);
    }
    return lerTabelaDePrecos(
      cx,
      link,
      exigirIndustria(link, req.query["industria"]),
    );
  }),
);

/* F6 (achado 3): os logotipos da tabela de preços, fora da resposta principal e com teto próprio por link */
portalPubRoutes.get(
  "/tabela-precos/logotipos",
  comLink("tabela-precos-logotipos", (cx, link, req) => {
    if (limitadores().logotiposPorLink.excedeu(link.linkId)) {
      throw new ErroPortal("MUITAS_REQUISICOES", 60);
    }
    return lerLogotiposDaTabela(
      cx,
      exigirIndustria(link, req.query["industria"]),
    );
  }),
);

/* F3: o corpo JSON só nas duas rotas de cotação, com teto (acima = 413 `CORPO_GRANDE`, pela rede de segurança). F6 (achado 1):
   `antesDoCorpo` (interruptor + IP bloqueado + teto de POST por IP) roda ANTES de o JSON ser lido. */
const corpoDaCotacao = express.json({ limit: TETO_DO_CORPO });

portalPubRoutes.post(
  "/cotacao/previa",
  antesDoCorpo,
  corpoDaCotacao,
  comLink("cotacao-previa", (cx, link, req) =>
    lerPreviaDaCotacao(cx, link, req.body),
  ),
);

portalPubRoutes.post(
  "/cotacao",
  antesDoCorpo,
  corpoDaCotacao,
  comEnvio("cotacao", (req, abrirLink) =>
    enviarCotacao(req.body, req.header("idempotency-key"), abrirLink),
  ),
);

/* Qualquer outra coisa sob /portal-pub (outro verbo, outro caminho): o MESMO 404 genérico, sem pista. */
portalPubRoutes.use((_req: Request, res: Response) => {
  res.status(404).json(new ErroPortal("NAO_ENCONTRADO").corpo());
});

/* Rede de segurança: erro que escapou (ex.: corpo malformado) sai genérico, nunca com texto de exceção. */
portalPubRoutes.use(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- o Express só reconhece o handler de erro pela aridade 4
  (e: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const tipo = (e as { type?: unknown } | null)?.type;
    if (tipo === "entity.too.large") {
      responderErro(res, new ErroPortal("CORPO_GRANDE"), "corpo");
    } else if (tipo === "entity.parse.failed") {
      responderErro(res, new ErroPortal("PARAMETRO_INVALIDO"), "corpo");
    } else {
      responderErro(res, e, "rede-de-seguranca");
    }
  },
);
