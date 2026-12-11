/**
 * ROTAS HTTP DO PEDIDO V2 (F7 do war game `war-games/pedido-insert-edit/`, SPEC-PEDIDO-v5 §5 + errata da F7).
 *
 * Camada FINA: lê cabeçalhos (`If-Match`, `Idempotency-Key`), chama o serviço da F5/F6 e traduz o resultado/erro para
 * HTTP no formato da RN-52. Nenhuma regra de negócio, nenhum SQL, nenhuma conta de dinheiro aqui (D-01).
 *
 * Erro: `{ success: false, codigo, message, mensagem, avisos: [], campos?, itens?, atual? }` (RN-52; `mensagem` repete
 * `message` porque a ficha da F7 pede os dois nomes). Entrada hostil (JSON ruim, tipo errado, texto gigante) é 400/413,
 * NUNCA 500; defeito interno vira 500 `ERRO_INTERNO` sem texto cru do banco (RN-52).
 */
import { createHash } from "crypto";
import { json as jsonDoExpress } from "express";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ErroDeEntrada, inteiroPositivo } from "../../shared/entrada";
import { requirePermission } from "../../shared/permissoes";
import {
  descartarRascunho,
  criarPedido,
  editarPedido,
  exigirTenantDeEscrita,
  lerRascunho,
  listarRascunhos,
  salvarRascunho,
} from "./pedido.service";
import {
  aceitarDoPortal,
  converterCotacao,
  duplicar,
  excluir,
  mudarSituacao,
  reabrir,
  transmitir,
} from "./pedido.ciclo";
import { duplicarParaRascunho, trocarClienteDoPedido } from "./pedido.troca";
import { exigirFaturarLigado } from "./pedido.interruptores";
import { excluirNota, lancarNota, lerFaturamento } from "./pedido.faturamento";
import {
  editarNota,
  encerrarSaldo,
  reabrirSaldo,
} from "./pedido.faturamento.saldo";
import {
  calcularPrevia,
  defaultsDoCliente,
  lerPedido,
  listarVendedoresAtribuiveis,
} from "./pedido.leitura";
import {
  corpoDoDocumento,
  documentoDoPedido,
  nomeDoArquivo,
  pdfDoPedido,
} from "./documento/documento.service";
import {
  RETRY_AFTER_SEGUNDOS,
  comVagaDeDocumento,
} from "./documento/documento.semaforo";
import {
  confirmarEnvio,
  enviarPorEmail,
  listarEnvios,
  registrarEnvioManual,
  type ResultadoDoEnvio,
} from "./envio/envio.service";
import {
  catalogoResolvido,
  descontosDaQuery,
  historicoDeCompras,
} from "./pedido.consultaCliente";
import { expandirMix } from "./pedido.expandirMix";
import { filaDeConsolidacao } from "./pedido.fila";
import {
  consolidar,
  desfazerConsolidacao,
  previaDaConsolidacao,
} from "./pedido.consolidacao";
import { preparoDoEnvio } from "./envio/envio.preparo";
import { resumoDoEnvio } from "./envio/envio.resumo";
import { PROFUNDIDADE_MAXIMA_DO_CORPO } from "./pedido.regras";
import {
  ErroPedido,
  type Idempotencia,
  type PedidoGravado,
} from "./pedido.tipos";

/* ============================ limite do corpo JSON ============================ */

/**
 * Limite do corpo JSON de `/orders` (F7, parecer I-5): o padrão do Express (100 KB) não cabe nos maiores pedidos reais do lab
 * (1.024 itens ~ 119 KB no contrato; 186 pedidos passam de 300 itens). 1 MB comporta com folga; o resto da API continua com o
 * padrão. Montado em `app.ts` ANTES do `express.json()` global (que então encontra o corpo já lido e não repete).
 */
export const LIMITE_CORPO_PEDIDOS = "1mb";
export const lerJsonDePedidos: RequestHandler = jsonDoExpress({
  limit: LIMITE_CORPO_PEDIDOS,
});

/* ================================== erros =================================== */

/** Corpo de erro da RN-52. */
export function corpoDeErro(e: ErroPedido): Record<string, unknown> {
  return {
    success: false,
    codigo: e.codigo,
    code: e.codigo,
    message: e.message,
    mensagem: e.message,
    avisos: [],
    ...(e.extra.campos ? { campos: e.extra.campos } : {}),
    ...(e.extra.itens ? { itens: e.extra.itens } : {}),
    ...(e.extra.atual ? { atual: e.extra.atual } : {}),
    ...(e.extra.pedido ? { pedido: e.extra.pedido } : {}),
  };
}

export function responderErro(res: Response, e: unknown): void {
  if (e instanceof ErroPedido) {
    res.status(e.http).json(corpoDeErro(e));
    return;
  }
  if (e instanceof ErroDeEntrada) {
    res
      .status(400)
      .json(corpoDeErro(new ErroPedido("ENTRADA_INVALIDA", e.message, 400)));
    return;
  }
  // Defeito interno: o texto cru do banco NUNCA vai ao cliente (RN-52); o log leva a mensagem, não o corpo da requisição.
  console.error(
    `❌ [pedido] erro interno: ${e instanceof Error ? e.message : String(e)}`,
  );
  res
    .status(500)
    .json(
      corpoDeErro(
        new ErroPedido(
          "ERRO_INTERNO",
          "Não foi possível concluir agora. Avise o suporte se continuar.",
          500,
        ),
      ),
    );
}

/** Envolve um handler async: qualquer exceção vira a resposta de erro certa (nunca promessa solta). */
export const guardado =
  (fn: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  (req, res) => {
    fn(req, res).catch((e) => {
      if (!res.headersSent) responderErro(res, e);
    });
  };

/**
 * Erros do PARSER de corpo (JSON malformado = 400, corpo grande demais = 413) nas rotas /orders: resposta no formato da
 * RN-52 em vez do HTML padrão do Express. Montado em `app.ts` DEPOIS das rotas (o parser roda antes delas).
 */
export function tratarErroDeCorpoDePedido(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  const x = err as { type?: string; status?: number; statusCode?: number };
  const status = x?.status ?? x?.statusCode;
  if (typeof status === "number" && status >= 400 && status < 500) {
    const grande = x.type === "entity.too.large" || status === 413;
    res
      .status(status)
      .json(
        corpoDeErro(
          new ErroPedido(
            "ENTRADA_INVALIDA",
            grande
              ? "O corpo da requisição é grande demais."
              : "O corpo da requisição não é um JSON válido.",
            status,
          ),
        ),
      );
    return;
  }
  next(err);
}

/* ============================== guardas de rota ============================== */

/**
 * Rota de ESCRITA: só no tenant de ensaio (R-08, decisão do Hamilton de 05/11/2026). Roda DEPOIS de `requireLabTenant`
 * e antes de ler o corpo; o serviço repete a checagem (defesa em profundidade). Falha = 403 `TENANT_NAO_AUTORIZADO`.
 */
export const exigirTenantDeEnsaio: RequestHandler = (req, res, next) => {
  try {
    exigirTenantDeEscrita(req);
    next();
  } catch (e) {
    responderErro(res, e);
  }
};

/**
 * VR-4: o Faturar tem interruptor PRÓPRIO (`PEDIDO_FATURAR_ENABLED`, desligado por padrão — D-VR-09). Vai ANTES de tudo nas 3
 * rotas (`/faturamento`, `POST` e `DELETE` de `/notas`): desligado = 403 `FATURAR_DESLIGADO` com frase de REP. O serviço repete.
 */
export const exigirFaturarHabilitado: RequestHandler = (_req, res, next) => {
  try {
    exigirFaturarLigado();
    next();
  } catch (e) {
    responderErro(res, e);
  }
};

/* ============================ cabeçalhos e corpo ============================= */

const corpoDe = (req: Request): Record<string, unknown> => {
  const b: unknown = req.body;
  return b !== null && typeof b === "object" && !Array.isArray(b)
    ? (b as Record<string, unknown>)
    : {};
};

/** `If-Match: "v3"` | `v3` | `3` | `W/"v3"` → 3. Ausente = `undefined` (o serviço responde 428); malformado = 400. */
export function versaoDoIfMatch(req: Request): number | undefined {
  const bruto = req.header("if-match");
  if (bruto === undefined || bruto.trim() === "") return undefined;
  const m = /^(?:W\/)?"?v?(\d{1,9})"?$/i.exec(bruto.trim());
  if (!m) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      'O cabeçalho If-Match está inválido: use a versão do pedido, como "v3".',
      400,
    );
  }
  return Number.parseInt(m[1]!, 10);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** JSON canônico (chaves em ordem) para o hash do corpo normalizado (RN-55). */
export function canonicoJson(v: unknown, nivel = 0): string {
  // A-2 (re-revisão): corpo com milhares de níveis estourava a pilha (RangeError → 500). Um pedido real tem ~4 níveis.
  if (nivel > PROFUNDIDADE_MAXIMA_DO_CORPO) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      `O corpo tem aninhamento demais (máximo ${PROFUNDIDADE_MAXIMA_DO_CORPO} níveis).`,
      400,
    );
  }
  if (Array.isArray(v))
    return `[${v.map((x) => canonicoJson(x, nivel + 1)).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicoJson(o[k], nivel + 1)}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

export { PROFUNDIDADE_MAXIMA_DO_CORPO };

/**
 * `Idempotency-Key` (RN-55): UUID. `obrigatoria` ausente → 400 `CHAVE_OBRIGATORIA`; opcional (PUT) ausente → sem
 * idempotência. O hash cobre o corpo e o alvo (pedido/indústria), nunca a versão.
 */
export function idempotenciaDe(
  req: Request,
  alvo: string,
  obrigatoria: boolean,
): Idempotencia | undefined {
  const chave = req.header("idempotency-key")?.trim();
  if (chave === undefined || chave === "") {
    if (!obrigatoria) return undefined;
    throw new ErroPedido(
      "CHAVE_OBRIGATORIA",
      "Falta a chave de envio do pedido. Recarregue a janela e grave de novo.",
      400,
    );
  }
  if (!UUID.test(chave)) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "A chave de envio (Idempotency-Key) deve ser um UUID.",
      400,
    );
  }
  return {
    chave: chave.toLowerCase(),
    hash: createHash("sha256")
      .update(`${alvo}\n${canonicoJson(corpoDe(req))}`)
      .digest("hex"),
  };
}

/** 200/201 com o pedido: `ETag: "v<versao>"`, `Location`, `Idempotent-Replay` quando a resposta veio da chave. */
function enviarPedido(
  res: Response,
  status: number,
  p: PedidoGravado,
  comLocation = false,
): void {
  res.setHeader("ETag", `"v${p.versao}"`);
  if (comLocation) {
    res.setHeader("Location", `/orders/${p.ped_pedido}/${p.ped_industria}`);
  }
  if (p.replay === true) res.setHeader("Idempotent-Replay", "true");
  res.status(status).json({ success: true, data: p });
}

const chaveDaRota = (req: Request): { pedido: string; industria: string } => ({
  pedido: String(req.params.pedido),
  industria: String(req.params.industria),
});

/* ================================== handlers ================================= */

export const calcularHandler = guardado(async (req, res) => {
  const previa = await calcularPrevia(req, corpoDe(req));
  res.status(200).json({ success: true, data: previa });
});

export const defaultsHandler = guardado(async (req, res) => {
  const { cliente, industria } = req.query;
  if (typeof cliente !== "string" || typeof industria !== "string") {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "Informe o cliente e a indústria.",
      400,
    );
  }
  inteiroPositivo(cliente, "cliente");
  inteiroPositivo(industria, "industria");
  const cabecalho = await defaultsDoCliente(req, cliente, industria);
  res.status(200).json({ success: true, data: { cabecalho } });
});

/** `GET /orders/catalogo-resolvido?cliente=&industria=&tabela=[&d1..d9][&add][&especial]`: o preço que o motor resolve para cada produto da tabela. */
export const catalogoResolvidoHandler = guardado(async (req, res) => {
  const { cliente, industria, tabela } = req.query;
  if (typeof cliente !== "string" || typeof industria !== "string") {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "Informe o cliente e a indústria.",
      400,
    );
  }
  inteiroPositivo(cliente, "cliente");
  inteiroPositivo(industria, "industria");
  res.status(200).json({
    success: true,
    data: await catalogoResolvido(
      req,
      cliente,
      industria,
      tabela,
      descontosDaQuery(req.query),
    ),
  });
});

/** `GET /orders/historico-cliente?cliente=&industria=`: o que o cliente já comprou desta indústria, por produto. */
export const historicoClienteHandler = guardado(async (req, res) => {
  const { cliente, industria } = req.query;
  if (typeof cliente !== "string" || typeof industria !== "string") {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "Informe o cliente e a indústria.",
      400,
    );
  }
  inteiroPositivo(cliente, "cliente");
  inteiroPositivo(industria, "industria");
  res.status(200).json({
    success: true,
    data: await historicoDeCompras(req, cliente, industria),
  });
});

/** `GET /orders/fila-consolidacao`: pedidos em `Q` por cliente × indústria contra o pedido mínimo (C1, só leitura). */
export const filaConsolidacaoHandler = guardado(async (req, res) => {
  res.status(200).json({ success: true, data: await filaDeConsolidacao(req) });
});

/** `GET /orders/fila-consolidacao/previa?cliente=&industria=` (D-31, C2): o que acontece se consolidar. Só leitura. */
export const previaConsolidacaoHandler = guardado(async (req, res) => {
  res.status(200).json({
    success: true,
    data: await previaDaConsolidacao(req, req.query as Record<string, unknown>),
  });
});

/** `POST /orders/fila-consolidacao/consolidar` (D-31, C2): consolida a fila do cliente × indústria; devolve o MESTRE. */
export const consolidarHandler = guardado(async (req, res) => {
  enviarPedido(res, 200, await consolidar(req, corpoDe(req)));
});

/** `POST /orders/:pedido/:industria/desfazer-consolidacao` (D-31, C3, If-Match do MESTRE): as origens voltam à fila. */
export const desfazerConsolidacaoHandler = guardado(async (req, res) => {
  const p = await desfazerConsolidacao(
    req,
    chaveDaRota(req),
    versaoDoIfMatch(req),
    { motivo: corpoDe(req).motivo as string | null | undefined },
  );
  enviarPedido(res, 200, p);
});

/** `GET /orders/expandir-mix?cliente=&industria=&tabela=[&d1..d9][&add][&especial]`: o que a carteira compra e o cliente ainda não (Onda 2, 2.4). */
export const expandirMixHandler = guardado(async (req, res) => {
  const { cliente, industria, tabela } = req.query;
  if (typeof cliente !== "string" || typeof industria !== "string") {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "Informe o cliente e a indústria.",
      400,
    );
  }
  inteiroPositivo(cliente, "cliente");
  inteiroPositivo(industria, "industria");
  res.status(200).json({
    success: true,
    data: await expandirMix(
      req,
      cliente,
      industria,
      tabela,
      descontosDaQuery(req.query),
    ),
  });
});

/** `GET /orders/vendedores` (VR-2): vendedores ativos que a gerência pode escolher; quem não pode recebe lista vazia. */
export const vendedoresHandler = guardado(async (req, res) => {
  res
    .status(200)
    .json({ success: true, data: await listarVendedoresAtribuiveis(req) });
});

/**
 * `rascunho_id` (F7.1) = o rascunho que ESTA gravação consome, na MESMA transação (o serviço o marca `gravado` junto com o
 * pedido; falha em qualquer ponto desfaz os dois). Sai do corpo antes do serviço (não é campo do pedido, não vira
 * «ignorado»), mas fica no hash da idempotência (feito antes, sobre o corpo inteiro). `null`/ausente = sem rascunho.
 */
function rascunhoIdDoCorpo(b: Record<string, unknown>): string | undefined {
  const v = b.rascunho_id;
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O identificador do rascunho está inválido.",
      400,
      {
        campos: [
          { campo: "rascunho_id", mensagem: "Informe o texto do rascunho." },
        ],
      },
    );
  }
  return v;
}

export const criarHandler = guardado(async (req, res) => {
  const idem = idempotenciaDe(req, "criar", true);
  const { rascunho_id: _fora, ...corpo } = corpoDe(req);
  const p = await criarPedido(req, corpo, {
    idempotencia: idem,
    rascunhoId: rascunhoIdDoCorpo(corpoDe(req)),
  });
  enviarPedido(res, 201, p, true);
});

export const lerHandler = guardado(async (req, res) => {
  enviarPedido(res, 200, await lerPedido(req, chaveDaRota(req)));
});

/** F10e-1: `GET …/documento` (fotografia em texto + formato + avisos) e `GET …/documento.pdf` (o PDF). Só leitura. */
/** O preparo do envio falhou: devolve a MESMA forma, com o envio indisponível e uma frase honesta (nada de erro cru). */
/** Falha de infraestrutura conhecida: conexão/timeout/recurso/trava/indisponível (classes 08, 53, 57 do Postgres, 55P03, erros de rede, 503). */
export function ehErroDeInfra(e: unknown): boolean {
  if (e instanceof ErroPedido) return e.http === 503 || e.http === 504;
  const c = String((e as { code?: unknown })?.code ?? "");
  return (
    /^(08|53|57)/.test(c) ||
    c === "55P03" ||
    /^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|ENOTFOUND)$/.test(c)
  );
}

function envioIndisponivel(
  e: unknown,
): Awaited<ReturnType<typeof preparoDoEnvio>> {
  console.error(
    `❌ [documento] preparo do envio falhou (${(e as { code?: string })?.code ?? "sem código"})`,
  );
  const motivo =
    "Não foi possível preparar o envio agora. O PDF continua disponível; tente de novo em instantes.";
  return {
    destinatarios: { industria: [], contatos_email: [], contatos_whatsapp: [] },
    remetente: { configurado: false, endereco: null, motivo },
    envio_disponivel: false,
    avisos: [{ codigo: "ENVIO_INDISPONIVEL", mensagem: motivo }],
    whatsapp: { texto: "", link_sem_numero: "" },
    email: { assunto: "", mensagem: "" },
    industria_nome: "",
    envios: [],
    /** a TELA não pode dizer «sem registro de envio» nem oferecer envio: o histórico não foi lido */
    historico_indisponivel: true,
  };
}

export const documentoHandler = guardado(async (req, res) => {
  const c = chaveDaRota(req);
  const d = await documentoDoPedido(req, c, req.query);
  // F10e-4: o que o diálogo de envio precisa, já pronto (destinatários, remetente, textos, histórico); os avisos do envio
  // entram na MESMA lista de avisos do documento
  // falha no preparo NÃO derruba o documento: ele volta com o envio «indisponível» e o motivo (o PDF segue valendo)
  const { avisos, ...envio } = await preparoDoEnvio(req, c, d).catch(
    (e: unknown) => {
      // ressalva 1: SÓ falha de INFRAESTRUTURA conhecida vira «indisponível». Defeito de programação (ex.: 42703) sobe como
      // 500 com o log completo — nunca finge «sem registro de envio» para um pedido que pode já ter sido enviado
      if (!ehErroDeInfra(e)) {
        console.error("❌ [documento] defeito no preparo do envio:", e);
        throw e;
      }
      return envioIndisponivel(e);
    },
  );
  const corpo = corpoDoDocumento(d);
  res.status(200).json({
    success: true,
    data: {
      ...corpo,
      avisos: [...(corpo["avisos"] as unknown[]), ...avisos],
      envio,
    },
  });
});

/** `GET …/envio-resumo`: o resumo LEVE da linha «Envio à indústria» (sem montar documento nem PDF). */
export const envioResumoHandler = guardado(async (req, res) => {
  res
    .status(200)
    .json({ success: true, data: await resumoDoEnvio(req, chaveDaRota(req)) });
});

export const documentoPdfHandler = guardado(async (req, res) => {
  // a leitura no banco fica FORA do semáforo (é E/S); o teto cobre só a montagem do PDF, que é CPU
  const d = await documentoDoPedido(req, chaveDaRota(req), req.query);
  const pdf = await comVagaDoDocumento(res, () => pdfDoPedido(d));
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `inline; filename="${nomeDoArquivo(d)}"`,
  );
  res.setHeader("X-Conferencia", d.montado.conferencia);
  res.setHeader("Cache-Control", "no-store");
  res.status(200).end(pdf);
});

/** Teto de gerações simultâneas (parecer C3): sem vaga = 503 `DOCUMENTO_OCUPADO` com `Retry-After`. */
async function comVagaDoDocumento<T>(
  res: Response,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await comVagaDeDocumento(fn);
  } catch (e) {
    if (e instanceof ErroPedido && e.codigo === "DOCUMENTO_OCUPADO")
      res.setHeader("Retry-After", String(RETRY_AFTER_SEGUNDOS));
    throw e;
  }
}

export const editarHandler = guardado(async (req, res) => {
  const c = chaveDaRota(req);
  const idem = idempotenciaDe(req, `editar/${c.pedido}/${c.industria}`, false);
  // `rascunho_id` (4ª revisão, I-8): o rascunho de EDIÇÃO que este PUT consome na MESMA transação; sai do corpo antes do
  // serviço (não é campo do pedido) e fica no hash da idempotência.
  const { rascunho_id: _r, ...patch } = corpoDe(req);
  const p = await editarPedido(req, c, versaoDoIfMatch(req), patch, {
    idempotencia: idem,
    rascunhoId: rascunhoIdDoCorpo(corpoDe(req)),
  });
  enviarPedido(res, 200, p);
});

export const situacaoHandler = guardado(async (req, res) => {
  const b = corpoDe(req);
  const p = await mudarSituacao(
    req,
    chaveDaRota(req),
    versaoDoIfMatch(req),
    b.para,
    { motivo: b.motivo as string | null | undefined },
  );
  enviarPedido(res, 200, p);
});

export const transmitirHandler = guardado(async (req, res) => {
  const b = corpoDe(req);
  const p = await transmitir(
    req,
    chaveDaRota(req),
    versaoDoIfMatch(req),
    {
      canal: b.canal as never,
      destinatarios: b.destinatarios as string[] | undefined,
      observacao: b.observacao as string | null | undefined,
      conferencia: b.conferencia as string | null | undefined,
    },
    { motivo: b.motivo as string | null | undefined },
  );
  enviarPedido(res, 200, p);
});

/* ================================ envio à indústria (F10e-3) ================================ */

/** 200 com `{ envio, pedido? }`; `ETag` quando o pedido mudou (envio aceito); `Idempotent-Replay` quando veio da chave. */
function enviarResultado(res: Response, r: ResultadoDoEnvio): void {
  if (r.pedido) res.setHeader("ETag", `"v${r.pedido.versao}"`);
  if (r.envio.replay === true) res.setHeader("Idempotent-Replay", "true");
  res.status(200).json({ success: true, data: r });
}

/** `POST …/envios`: e-mail pelo servidor. `Idempotency-Key` OBRIGATÓRIA e `If-Match`; o desfecho é o corpo (200). */
export const enviarEmailHandler = guardado(async (req, res) => {
  const c = chaveDaRota(req);
  const idem = idempotenciaDe(req, `envio/${c.pedido}/${c.industria}`, true);
  enviarResultado(
    res,
    await enviarPorEmail(req, c, versaoDoIfMatch(req), corpoDe(req), idem),
  );
});

export const confirmarEnvioHandler = guardado(async (req, res) => {
  enviarResultado(
    res,
    await confirmarEnvio(
      req,
      chaveDaRota(req),
      String(req.params.id),
      versaoDoIfMatch(req),
      corpoDe(req),
    ),
  );
});

export const registrarEnvioHandler = guardado(async (req, res) => {
  enviarResultado(
    res,
    await registrarEnvioManual(
      req,
      chaveDaRota(req),
      versaoDoIfMatch(req),
      corpoDe(req),
    ),
  );
});

export const listarEnviosHandler = guardado(async (req, res) => {
  res
    .status(200)
    .json({ success: true, data: await listarEnvios(req, chaveDaRota(req)) });
});

export const reabrirHandler = guardado(async (req, res) => {
  const p = await reabrir(req, chaveDaRota(req), versaoDoIfMatch(req), {
    motivo: corpoDe(req).motivo as string | null | undefined,
  });
  enviarPedido(res, 200, p);
});

export const converterHandler = guardado(async (req, res) => {
  const p = await converterCotacao(
    req,
    chaveDaRota(req),
    versaoDoIfMatch(req),
    {
      motivo: corpoDe(req).motivo as string | null | undefined,
    },
  );
  enviarPedido(res, 200, p);
});

export const aceitarPortalHandler = guardado(async (req, res) => {
  const p = await aceitarDoPortal(req, chaveDaRota(req), versaoDoIfMatch(req), {
    motivo: corpoDe(req).motivo as string | null | undefined,
  });
  enviarPedido(res, 200, p);
});

export const excluirHandler = guardado(async (req, res) => {
  const p = await excluir(req, chaveDaRota(req), versaoDoIfMatch(req), {
    motivo: corpoDe(req).motivo as string | null | undefined,
  });
  enviarPedido(res, 200, p);
});

/** Duplicar GRAVA o pedido com número novo, situação `C` (Hamilton, 9ª leva, itens 2 e 3); `Idempotency-Key` obrigatória. */
export const duplicarHandler = guardado(async (req, res) => {
  const c = chaveDaRota(req);
  const idem = idempotenciaDe(req, `duplicar/${c.pedido}/${c.industria}`, true);
  const p = await duplicar(req, c, {
    ped_cliente: corpoDe(req).ped_cliente as number | string | undefined,
    idempotencia: idem,
  });
  enviarPedido(res, 201, p, true);
});

/**
 * `POST /orders/:p/:i/trocar-cliente` (Onda 1 B2): sem `confirmar: true` devolve só a PRÉVIA da diferença (200, nada gravado);
 * com `confirmar: true` + `previa_id` + `If-Match` grava a troca e devolve o pedido com o `ETag` novo.
 */
export const trocarClienteHandler = guardado(async (req, res) => {
  const r = await trocarClienteDoPedido(
    req,
    chaveDaRota(req),
    versaoDoIfMatch(req),
    corpoDe(req) as never,
  );
  if (r.pedido) res.setHeader("ETag", `"v${r.pedido.versao}"`);
  res.status(200).json({ success: true, data: r });
});

/** `POST /orders/:p/:i/duplicar-rascunho` (D-CV-08): prévia, ou — com `confirmar` + `previa_id` — cria o RASCUNHO (201). */
export const duplicarRascunhoHandler = guardado(async (req, res) => {
  const r = await duplicarParaRascunho(
    req,
    chaveDaRota(req),
    corpoDe(req) as never,
  );
  res.status(r.confirmado ? 201 : 200).json({ success: true, data: r });
});

/* ================================= faturamento ================================= */

/** `GET /orders/:p/:i/faturamento` (F10b): o resumo do faturamento do pedido (texto do servidor). */
export const faturamentoHandler = guardado(async (req, res) => {
  const resumo = await lerFaturamento(req, chaveDaRota(req));
  res.status(200).json({ success: true, data: resumo });
});

/** Lançar nota: `Idempotency-Key` OBRIGATÓRIA (clique duplo = 1 nota) e `If-Match`; 201 com `Location` da nota. */
export const lancarNotaHandler = guardado(async (req, res) => {
  const c = chaveDaRota(req);
  const idem = idempotenciaDe(req, `nota/${c.pedido}/${c.industria}`, true);
  const b = corpoDe(req);
  const p = await lancarNota(
    req,
    c,
    versaoDoIfMatch(req),
    {
      nf: b.nf,
      data: b.data,
      valor: b.valor,
      obs: b.obs,
      itens: b.itens,
      ultimo_faturamento: b.ultimo_faturamento,
    },
    { idempotencia: idem },
  );
  res.setHeader("ETag", `"v${p.versao}"`);
  res.setHeader(
    "Location",
    `/orders/${p.ped_pedido}/${p.ped_industria}/notas/${p.nota_lancto}`,
  );
  if (p.replay === true) res.setHeader("Idempotent-Replay", "true");
  res.status(201).json({ success: true, data: p });
});

export const excluirNotaHandler = guardado(async (req, res) => {
  const p = await excluirNota(
    req,
    chaveDaRota(req),
    req.params.lancto,
    versaoDoIfMatch(req),
    { motivo: corpoDe(req).motivo as string | null | undefined },
  );
  enviarPedido(res, 200, p);
});

/** Raspa R3b: editar UMA nota (`If-Match`); em branco preserva. */
export const editarNotaHandler = guardado(async (req, res) => {
  const b = corpoDe(req);
  const p = await editarNota(
    req,
    chaveDaRota(req),
    req.params.lancto,
    versaoDoIfMatch(req),
    b,
    { motivo: b.motivo as string | null | undefined },
  );
  enviarPedido(res, 200, p);
});

/** Raspa R3b: encerrar o saldo a faturar (`If-Match`; motivo da lista do V1). */
export const encerrarSaldoHandler = guardado(async (req, res) => {
  const p = await encerrarSaldo(
    req,
    chaveDaRota(req),
    versaoDoIfMatch(req),
    corpoDe(req),
  );
  enviarPedido(res, 200, p);
});

/** Raspa R3b: reabrir o saldo encerrado (`If-Match`). */
export const reabrirSaldoHandler = guardado(async (req, res) => {
  const p = await reabrirSaldo(req, chaveDaRota(req), versaoDoIfMatch(req), {
    motivo: corpoDe(req).motivo as string | null | undefined,
  });
  enviarPedido(res, 200, p);
});

/* ================================= rascunhos ================================= */

export const rascunhoCriarHandler = guardado(async (req, res) => {
  const b = corpoDe(req);
  const r = await salvarRascunho(req, {
    tipo: b.tipo as "novo" | "edicao",
    ped_pedido: b.ped_pedido as string | undefined,
    ped_industria: b.ped_industria as number | undefined,
    conteudo: b.conteudo as Record<string, unknown>,
    idNovo: typeof b.id === "string" ? b.id : undefined,
  });
  res.setHeader("ETag", `"v${r.versao}"`);
  res.status(201).json({ success: true, data: r });
});

/** `GET /orders/rascunhos` (F7.1): os rascunhos abertos DO USUÁRIO, do mais recente ao mais antigo. */
export const rascunhoListarHandler = guardado(async (req, res) => {
  // filtros opcionais (aplicados no SQL ANTES do limite): ?tipo=novo|edicao &pedido=XX000001 &industria=8
  const { tipo, pedido, industria } = req.query;
  const filtro: {
    tipo?: "novo" | "edicao";
    pedido?: string;
    industria?: number;
  } = {};
  if (tipo !== undefined) {
    if (tipo !== "novo" && tipo !== "edicao") {
      throw new ErroPedido(
        "ENTRADA_INVALIDA",
        "O tipo do rascunho deve ser novo ou edicao.",
        400,
      );
    }
    filtro.tipo = tipo;
  }
  if (pedido !== undefined) {
    if (
      typeof pedido !== "string" ||
      pedido.length === 0 ||
      pedido.length > 20
    ) {
      throw new ErroPedido(
        "ENTRADA_INVALIDA",
        "O pedido do filtro está inválido.",
        400,
      );
    }
    filtro.pedido = pedido;
  }
  if (industria !== undefined) {
    filtro.industria = inteiroPositivo(String(industria), "industria");
  }
  res
    .status(200)
    .json({ success: true, data: await listarRascunhos(req, filtro) });
});

export const rascunhoLerHandler = guardado(async (req, res) => {
  const r = await lerRascunho(req, String(req.params.id));
  res.setHeader("ETag", `"v${r.versao}"`);
  res.status(200).json({ success: true, data: r });
});

/**
 * Exige a permissão de tela do TIPO do rascunho (`incluir` para o novo, `modificar` para o de edição, RN-47), reusando o
 * `requirePermission` (mesma matriz, cache, master e modo sombra). `false` = ele já respondeu 403/503: o handler só retorna.
 */
function permissaoDoTipoDoRascunho(
  req: Request,
  res: Response,
  tipo: "novo" | "edicao",
): Promise<boolean> {
  return new Promise((ok, falha) => {
    res.once("finish", () => ok(false));
    requirePermission("pedidos", {
      flag: tipo === "edicao" ? "modificar" : "incluir",
    })(req, res, (err?: unknown) => (err ? falha(err) : ok(true)));
  });
}

export const rascunhoAtualizarHandler = guardado(async (req, res) => {
  const id = String(req.params.id);
  const versao = versaoDoIfMatch(req);
  const atual = await lerRascunho(req, id); // 404 se não for do dono
  if (!(await permissaoDoTipoDoRascunho(req, res, atual.tipo))) return;
  const r = await salvarRascunho(req, {
    id,
    tipo: atual.tipo,
    conteudo: corpoDe(req).conteudo as Record<string, unknown>,
    versao,
  });
  res.setHeader("ETag", `"v${r.versao}"`);
  res.status(200).json({ success: true, data: r });
});

export const rascunhoDescartarHandler = guardado(async (req, res) => {
  const id = String(req.params.id);
  const atual = await lerRascunho(req, id); // 404 se não for do dono
  if (!(await permissaoDoTipoDoRascunho(req, res, atual.tipo))) return;
  await descartarRascunho(req, id);
  res.status(204).end();
});
