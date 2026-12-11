import { schemaAtual } from "../../config/tenant";
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { colunaExiste } from "../../shared/catalogo";
import { carteiraClienteClause } from "../../shared/carteira";
import {
  inteiroEntre,
  inteiroPositivo,
  responderErroDeEntrada,
} from "../../shared/entrada";
import { criarInterruptorDeEscrita } from "../../shared/interruptorDeEscrita";
import { decifrarSenha } from "../orders/envio/envio.cofre";
import { reservarTeste } from "../orders/envio/envio.service";
import { ErroPedido } from "../orders/pedido.tipos";
import {
  baixarAnexo,
  ErroImap,
  lerMensagem,
  listarCaixa,
  testarImap,
  type ConfigImap,
} from "./imap/imap.cliente";

/**
 * CENTRAL DE E-MAILS — a caixa de entrada do REP dentro do RepOne, SÓ LEITURA. Porte do V1
 * (`RepOne/backend/src/modules/email-central`: inbox-raw, anexo, test-connection), com o Rito
 * (ver `corpus/referencia/modulo-central-emails.md`):
 *  R-1 SÓ LEITURA, provada no cliente IMAP (`imap/imap.cliente.ts`: EXAMINE + BODY.PEEK; STORE/EXPUNGE recusados). O V1
 *      também apagava a mensagem do servidor e trocava a marca de lida — não portado.
 *  R-2 SENHA DO COFRE (`par_emailsenha_cifra`), a MESMA conta do envio (o V1 também usava a senha SMTP no IMAP), nunca a
 *      coluna em claro. Sem cofre = indisponível.
 *  R-3 DESTINO GUARDADO: mesma política de rede do e-mail do pedido (sem rede interna, TLS verificado, só a porta 993).
 *  R-4 o texto chega SEM HTML (a tela nunca renderiza HTML de terceiro).
 *  R-5 os «leads» do V1 (classificação por IA gravada em `email_lead`, 0 linhas no clone) NÃO foram portados: é trabalho
 *      da IRIS (tool candidata), não uma tabela que enche sozinha.
 *  R-6 liberação própria desligada por padrão (`EMAILS_CENTRAL_ENABLED` + `EMAILS_CENTRAL_TENANTS_ESCRITA`): ler a caixa
 *      abre conexão para fora com a senha do REP.
 */

export const emailsCentral = criarInterruptorDeEscrita("EMAILS_CENTRAL", {
  codigo: "EMAILS_CENTRAL_DESLIGADA",
  mensagem: "A Central de E-mails ainda não está liberada para a sua empresa.",
});

class ErroCentral extends Error {
  constructor(
    readonly codigo: string,
    mensagem: string,
    readonly http: number,
  ) {
    super(mensagem);
  }
}

function falha(res: Response, rotulo: string, error: unknown): void {
  if (responderErroDeEntrada(res, error)) return;
  if (
    error instanceof ErroCentral ||
    error instanceof ErroImap ||
    error instanceof ErroPedido
  ) {
    res.status(error.http).json({
      success: false,
      code: error.codigo,
      message: error.message,
    });
    return;
  }
  const m = error instanceof Error ? error.message : String(error);
  console.error(`❌ [EMAILS-CENTRAL] ${rotulo}:`, m.slice(0, 200));
  res
    .status(500)
    .json({ success: false, message: "Não foi possível concluir agora." });
}

interface EstadoCentral {
  liberada: boolean;
  ativa: boolean;
  configurada: boolean;
  servidor: string | null;
  porta: number | null;
  conta: string | null;
}

/** A configuração IMAP do usuário do TOKEN (Parâmetros), sem a senha. */
async function lerConfig(
  req: Request,
): Promise<{ estado: EstadoCentral; cifra: Buffer | null; usuario: string }> {
  const userId = req.user?.userId;
  const liberada = emailsCentral.podeEscrever(schemaAtual());
  const cofre = await colunaExiste(
    db(req).query,
    "parametros",
    "par_emailsenha_cifra",
  );
  const r = await db(req).query(
    `SELECT COALESCE(par_email_central_ativo, false) AS ativa,
            NULLIF(btrim(COALESCE(par_imap_server, par_emailserver)), '') AS servidor,
            COALESCE(par_imap_porta, 993) AS porta,
            NULLIF(btrim(COALESCE(NULLIF(btrim(par_emailuser), ''), par_email)), '') AS usuario
            ${cofre ? ", par_emailsenha_cifra AS cifra" : ", NULL::bytea AS cifra"}
       FROM parametros WHERE par_usuario = $1 ORDER BY par_id LIMIT 1`,
    [userId],
  );
  const l = r.rows[0] as
    | {
        ativa: boolean;
        servidor: string | null;
        porta: number;
        usuario: string | null;
        cifra: Buffer | null;
      }
    | undefined;
  const cifra = l?.cifra ?? null;
  return {
    estado: {
      liberada,
      ativa: l?.ativa === true,
      configurada: !!l?.servidor && !!l?.usuario && cifra !== null,
      servidor: l?.servidor ?? null,
      porta: l ? Number(l.porta) : null,
      conta: l?.usuario ?? null,
    },
    cifra,
    usuario: l?.usuario ?? "",
  };
}

/** Config pronta para conectar, ou erro honesto dizendo O QUE falta. */
async function configImap(req: Request): Promise<ConfigImap> {
  const { estado, cifra, usuario } = await lerConfig(req);
  if (!estado.liberada)
    throw new ErroCentral(
      emailsCentral.desligada.codigo,
      emailsCentral.desligada.mensagem,
      403,
    );
  if (!estado.ativa)
    throw new ErroCentral(
      "CENTRAL_NAO_ATIVADA",
      "A Central de E-mails está desligada no seu usuário. Ligue em Parâmetros › Central de e-mails (IMAP).",
      422,
    );
  if (!estado.configurada || cifra === null)
    throw new ErroCentral(
      "CENTRAL_NAO_CONFIGURADA",
      "Falta o servidor, a conta ou a senha do seu e-mail em Parâmetros.",
      422,
    );
  return {
    host: estado.servidor!,
    porta: estado.porta ?? 993,
    usuario,
    senha: decifrarSenha(cifra, req.user!.userId, req.user?.schema),
  };
}

/** GET /emails/central/estado — o que a tela precisa para dizer por que não abre (nunca a senha). */
export async function estadoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    res.json({ success: true, data: (await lerConfig(req)).estado });
  } catch (e) {
    falha(res, "estado", e);
  }
}

/** Marca quais remetentes são clientes da CARTEIRA (casamento exato do e-mail do cadastro, sem palpite). */
async function clientesPorEmail(
  req: Request,
  enderecos: string[],
): Promise<Map<string, { id: number; nome: string }>> {
  const unicos = [
    ...new Set(enderecos.map((e) => e.toLowerCase()).filter(Boolean)),
  ];
  if (unicos.length === 0) return new Map();
  const params: unknown[] = [unicos];
  const carteira = await carteiraClienteClause(req, params, "c.cli_vendedor");
  const r = await db(req).query(
    `SELECT DISTINCT ON (lower(btrim(c.cli_email))) lower(btrim(c.cli_email)) AS email, c.cli_codigo AS id,
            COALESCE(NULLIF(btrim(c.cli_nomred), ''), c.cli_nome) AS nome
       FROM clientes c
      WHERE lower(btrim(c.cli_email)) = ANY($1::text[]) ${carteira}
      ORDER BY lower(btrim(c.cli_email)), c.cli_codigo`,
    params,
  );
  return new Map(
    (r.rows as { email: string; id: number; nome: string }[]).map((l) => [
      l.email,
      { id: l.id, nome: l.nome },
    ]),
  );
}

/** GET /emails/central/caixa?limite= — as mais recentes da INBOX (padrão 30, até 100). */
export async function caixaHandler(req: Request, res: Response): Promise<void> {
  try {
    const limite = inteiroEntre(req.query["limite"], "limite", 1, 100, 30);
    const cfg = await configImap(req);
    const r = await listarCaixa(cfg, limite);
    const clientes = await clientesPorEmail(
      req,
      r.mensagens.map((m) => m.de),
    );
    res.json({
      success: true,
      total: r.total,
      data: r.mensagens.map((m) => ({
        ...m,
        cliente: clientes.get(m.de.toLowerCase()) ?? null,
      })),
    });
  } catch (e) {
    falha(res, "caixa", e);
  }
}

/** GET /emails/central/mensagens/:uid — o texto (sem HTML) e a lista de anexos. Não marca como lida. */
export async function mensagemHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const uid = inteiroPositivo(req.params["uid"], "mensagem");
    const cfg = await configImap(req);
    const m = await lerMensagem(cfg, uid);
    if (!m) {
      res
        .status(404)
        .json({ success: false, message: "Mensagem não encontrada na caixa." });
      return;
    }
    const clientes = await clientesPorEmail(req, [m.de]);
    res.json({
      success: true,
      data: { ...m, cliente: clientes.get(m.de.toLowerCase()) ?? null },
    });
  } catch (e) {
    falha(res, "mensagem", e);
  }
}

/** GET /emails/central/mensagens/:uid/anexos/:indice — baixa um anexo (sempre como download, nunca inline). */
export async function anexoHandler(req: Request, res: Response): Promise<void> {
  try {
    const uid = inteiroPositivo(req.params["uid"], "mensagem");
    const indice = inteiroEntre(req.params["indice"], "anexo", 0, 499, 0);
    const cfg = await configImap(req);
    const a = await baixarAnexo(cfg, uid, indice);
    if (!a) {
      res
        .status(404)
        .json({ success: false, message: "Anexo não encontrado." });
      return;
    }
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(a.nome)}`,
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.end(a.conteudo);
  } catch (e) {
    falha(res, "anexo", e);
  }
}

/** POST /emails/central/testar — conecta e faz LOGIN (com o teto de testes do pedido: 5 a cada 10 min). Só lê. */
export async function testarHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cfg = await configImap(req);
    reservarTeste(schemaAtual(), req.user!.userId);
    res.json({ success: true, data: await testarImap(cfg) });
  } catch (e) {
    falha(res, "testar", e);
  }
}
