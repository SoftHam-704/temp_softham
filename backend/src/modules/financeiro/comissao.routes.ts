/**
 * `/financeiro/conta-corrente/*` — CONTA-CORRENTE DAS REPRESENTADAS (P4; decisões do Hamilton de 24/11/2026: «no Financeiro, só
 * administrador, antes da NFS-e; para o REP, sempre vendas»). Montado DENTRO do router do Financeiro (auth + gerência+ já
 * valem); aqui o portão é o MASTER (`podeVerComissao`, o mesmo do sigilo dos cadastros). O serviço confere de novo.
 *
 *  GET  /             conta-corrente indústria × competência (?de=AAAA-MM&ate=AAAA-MM&industria=)
 *  GET  /notas        as notas de uma indústria × competência (?industria=&competencia=)
 *  GET  /fila         a fila «nota sem %» do período (?de=&ate=)
 *  GET  /fechamento   prévia do fechamento (?industria=&competencia=)
 *  POST /fechar       { industria, competencia, esperado: { notas, valor } }   (interruptor COMISSAO_FECHAMENTO_ENABLED)
 *  POST /reabrir      { industria, competencia, motivo }                       (idem)
 */
import {
  Router,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { podeVerComissao, sigiloComissao } from "../../shared/sigiloComissao";
import { ErroDaApuracao } from "./comissao.regras";
import {
  contaCorrente,
  fechar,
  filaSemPercentual,
  notasDaCompetencia,
  previaDoFechamento,
  reabrir,
} from "./comissao.servico";

function responderErro(res: Response, e: unknown): void {
  if (e instanceof ErroDaApuracao) {
    res.status(e.http).json({
      success: false,
      codigo: e.codigo,
      error: e.codigo,
      message: e.message,
    });
    return;
  }
  console.error(
    `❌ [conta-corrente] erro interno: ${e instanceof Error ? e.message : String(e)}`,
  );
  res.status(500).json({
    success: false,
    codigo: "ERRO_INTERNO",
    error: "ERRO_INTERNO",
    message: "Não foi possível concluir agora. Avise o suporte se continuar.",
  });
}

const guardado =
  (fn: (req: Request) => Promise<unknown>): RequestHandler =>
  (req, res) => {
    fn(req)
      .then((data) => res.status(200).json({ success: true, data }))
      .catch((e) => {
        if (!res.headersSent) responderErro(res, e);
      });
  };

/** K7: o portão da rota (o serviço repete). Quem não é master não fica sabendo nem que a tela existe. */
export const soMaster: RequestHandler = (req, res, next) => {
  if (podeVerComissao(req)) {
    next();
    return;
  }
  responderErro(
    res,
    new ErroDaApuracao(
      "SO_ADMINISTRADOR",
      "Esta tela é do administrador do escritório.",
      403,
    ),
  );
};

const corpo = (req: Request): Record<string, unknown> =>
  req.body !== null && typeof req.body === "object" && !Array.isArray(req.body)
    ? (req.body as Record<string, unknown>)
    : {};

export const comissaoRoutes = Router();
comissaoRoutes.use(soMaster);
/* defesa em profundidade (teste de arquitetura do sigilo): o filtro de chaves de % — inerte para o master, que é o único a
   passar do portão acima; se um dia a gerência entrar aqui, nada de `*percom*` sai sem decisão. */
comissaoRoutes.use(sigiloComissao);
comissaoRoutes.get(
  "/",
  guardado((req) => contaCorrente(req, req.query as Record<string, unknown>)),
);
comissaoRoutes.get(
  "/notas",
  guardado((req) =>
    notasDaCompetencia(req, req.query as Record<string, unknown>),
  ),
);
comissaoRoutes.get(
  "/fila",
  guardado((req) =>
    filaSemPercentual(req, req.query as Record<string, unknown>),
  ),
);
comissaoRoutes.get(
  "/fechamento",
  guardado((req) =>
    previaDoFechamento(req, req.query as Record<string, unknown>),
  ),
);
comissaoRoutes.post(
  "/fechar",
  guardado((req) => fechar(req, corpo(req))),
);
comissaoRoutes.post(
  "/reabrir",
  guardado((req) => reabrir(req, corpo(req))),
);
