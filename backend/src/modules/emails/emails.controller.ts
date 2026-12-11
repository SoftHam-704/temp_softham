import { schemaAtual } from "../../config/tenant";
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { colunaExiste } from "../../shared/catalogo";
import { ErroDeEntrada, responderErroDeEntrada } from "../../shared/entrada";
import { criarInterruptorDeEscrita } from "../../shared/interruptorDeEscrita";
import { decifrarSenha } from "../orders/envio/envio.cofre";
import { lerSmtpDoUsuario } from "../orders/envio/envio.repositorio";
import { LIMITE_ANEXO_BYTES } from "../orders/envio/envio.service";
import type { ConfigSmtp } from "../orders/envio/envio.transporte";
import { ErroPedido } from "../orders/pedido.tipos";
import {
  FILTROS,
  listarDestinatarios,
  resolverDestinatarios,
} from "./emails.destinatarios";
import {
  enviarLote,
  ErroEmails,
  modoDaMassa,
  type AnexoMassa,
  type DesfechoMassa,
  type MensagemMassa,
} from "./emails.transporte";

/**
 * ENVIO DE E-MAILS (Movimentações) — porte do V1 (`RepOne/backend/src/modules/email`: filter-options, filter-clients,
 * send-bulk; a tela `EnvioEmailsPage`). Rito (ver `corpus/referencia/modulo-envio-emails.md`):
 *  R-1 PRIVACIDADE: o V1 mandava UMA mensagem por lote com o 1º cliente no «Para» e os demais em Cco — todo mundo do lote
 *      via o endereço do primeiro. Aqui sai UMA mensagem por destinatário, só com o endereço dele.
 *  R-2 SEM RELAY: o navegador manda a CHAVE do destinatário, nunca o endereço; o servidor relê do cadastro, na carteira.
 *  R-3 CARTEIRA: os filtros recortam pela carteira de quem pede (o V1 listava a base inteira para qualquer usuário).
 *  R-4 SENHA: a do cofre (`par_emailsenha_cifra`, F10e-3), nunca a coluna em claro que o V1 lia.
 *  R-5 TETOS: até 50 destinatários por chamada (a tela manda em páginas e mostra o andamento) e 300 por usuário por hora;
 *      anexos somados até 5 MB (o mesmo teto do e-mail do pedido).
 *  R-6 interruptor próprio desligado por padrão (`EMAILS_MASSA_ENABLED` + `EMAILS_MASSA_TENANTS_ESCRITA`) e transporte
 *      com as guardas do pedido (`emails.transporte.ts`).
 * Não há registro em banco do que foi enviado (o V1 também não tinha; criar tabela é decisão pendente — ver o doc).
 */

export const emailsMassa = criarInterruptorDeEscrita("EMAILS_MASSA", {
  codigo: "EMAILS_MASSA_DESLIGADO",
  mensagem:
    "O envio de e-mails em massa ainda não está liberado para a sua empresa. Nada foi enviado.",
});

export const MAX_POR_CHAMADA = 50;
export const MAX_POR_HORA = 300;
const ASSUNTO_MAX = 200;
const TEXTO_MAX = 20_000;

/** Janela deslizante de 1 h por usuário, em MEMÓRIA do processo (mesmo desenho do teto de testes do pedido). */
const enviados = new Map<string, number[]>();
export const esquecerEnviados = (): void => enviados.clear();
function reservarCota(chave: string, n: number): void {
  const agora = Date.now();
  const recentes = (enviados.get(chave) ?? []).filter(
    (t) => agora - t < 3_600_000,
  );
  const teto = (() => {
    const v = Number.parseInt(
      process.env["EMAILS_MASSA_LIMITE_HORA"] ?? "",
      10,
    );
    return Number.isFinite(v) && v > 0
      ? Math.min(v, MAX_POR_HORA)
      : MAX_POR_HORA;
  })();
  if (recentes.length + n > teto) {
    enviados.set(chave, recentes);
    throw new ErroEmails(
      "EMAILS_LIMITE_DA_HORA",
      `O limite é de ${teto} e-mails por hora por usuário (protege a reputação do seu domínio). Faltam ${Math.max(0, teto - recentes.length)} nesta hora; tente o restante mais tarde.`,
      429,
    );
  }
  for (let i = 0; i < n; i++) recentes.push(agora);
  enviados.set(chave, recentes);
}

function falha(res: Response, rotulo: string, error: unknown): void {
  if (responderErroDeEntrada(res, error)) return;
  if (error instanceof ErroEmails || error instanceof ErroPedido) {
    res.status(error.http).json({
      success: false,
      code: error.codigo,
      message: error.message,
    });
    return;
  }
  const m = error instanceof Error ? error.message : String(error);
  console.error(`❌ [EMAILS] ${rotulo}:`, m);
  res
    .status(500)
    .json({ success: false, message: "Não foi possível concluir agora." });
}

/** GET /emails/opcoes — áreas de atuação e indústrias para os filtros (V1 `filter-options/*`) + estado do envio. */
export async function opcoesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const areas = await db(req).query(
      `SELECT atu_id AS id, atu_descricao AS nome FROM area_atu ORDER BY atu_descricao`,
    );
    const inds = await db(req).query(
      `SELECT for_codigo AS id, COALESCE(NULLIF(btrim(for_nomered), ''), for_nome) AS nome
         FROM fornecedores WHERE COALESCE(for_tipo2, 'A') <> 'I' ORDER BY 2`,
    );
    res.json({
      success: true,
      data: {
        filtros: FILTROS,
        areas: areas.rows,
        industrias: inds.rows,
        liberado: emailsMassa.podeEscrever(schemaAtual()),
        maxPorChamada: MAX_POR_CHAMADA,
        maxPorHora: MAX_POR_HORA,
        anexoMaxBytes: LIMITE_ANEXO_BYTES,
      },
    });
  } catch (e) {
    falha(res, "opcoes", e);
  }
}

/** GET /emails/destinatarios?filtro=&busca=&areas=&industria=&de=&ate= */
export async function destinatariosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const r = await listarDestinatarios(
      req,
      String(req.query["filtro"] ?? ""),
      req.query as Record<string, unknown>,
    );
    res.json({
      success: true,
      data: r.data.map(({ enderecos, ...d }) => ({
        ...d,
        email: enderecos.join(", "),
      })),
      total: r.data.length,
      semEmailValido: r.semEmailValido,
    });
  } catch (e) {
    falha(res, "destinatarios", e);
  }
}

/** A configuração SMTP do usuário do TOKEN, com a senha do cofre. Sem coluna/linha/senha = 422 honesto. */
async function configSmtp(
  req: Request,
): Promise<{ cfg: ConfigSmtp; de: string }> {
  const userId = req.user?.userId;
  if (!userId) throw new ErroEmails("SESSAO", "Sessão inválida.", 401);
  if (
    !(await colunaExiste(db(req).query, "parametros", "par_emailsenha_cifra"))
  )
    throw new ErroEmails(
      "EMAILS_INDISPONIVEL",
      "O envio de e-mails ainda não está disponível neste ambiente (falta a atualização do cofre de senhas).",
      503,
    );
  const p = await lerSmtpDoUsuario(
    db(req) as unknown as Parameters<typeof lerSmtpDoUsuario>[0],
    userId,
  );
  const server = (p?.server ?? "").trim();
  const email = (p?.email ?? p?.usuario ?? "").trim().toLowerCase();
  const porta = Number.parseInt(p?.porta ?? "", 10);
  if (
    !p ||
    server === "" ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
    !Number.isInteger(porta) ||
    porta <= 0 ||
    porta > 65535 ||
    p.cifra === null
  )
    throw new ErroEmails(
      "REMETENTE_NAO_CONFIGURADO",
      "Seu e-mail de envio não está configurado. Preencha servidor, porta, usuário e senha em Parâmetros.",
      422,
    );
  const senha = decifrarSenha(p.cifra, userId, req.user?.schema);
  let nome = "";
  try {
    const r = await db(req).query<{ n: string | null }>(
      "SELECT btrim(emp_nome) AS n FROM empresa_status ORDER BY emp_id LIMIT 1",
    );
    nome = (r.rows[0]?.n ?? "").replace(/[\r\n"<>]/g, " ").trim();
  } catch {
    nome = ""; // empresa é opcional no cabeçalho
  }
  return {
    cfg: {
      host: server,
      porta,
      usuario: (p.usuario ?? "").trim() || email,
      senha,
      remetente: email,
      tlsDireto: porta === 465 || p.ssl,
      exigeStarttls: p.tls,
    },
    de: nome ? `"${nome}" <${email}>` : email,
  };
}

/** Anexos do corpo: `{ nome, tipo, conteudo (base64) }[]`, soma até 5 MB. */
function lerAnexos(v: unknown): AnexoMassa[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 10)
    throw new ErroDeEntrada("Anexos inválidos (até 10 arquivos).");
  let total = 0;
  return v.map((a: Record<string, unknown>) => {
    const b64 = String(a?.["conteudo"] ?? "");
    if (!/^[A-Za-z0-9+/=\r\n]*$/.test(b64))
      throw new ErroDeEntrada("Anexo com conteúdo inválido.");
    const conteudo = Buffer.from(b64, "base64");
    total += conteudo.length;
    if (total > LIMITE_ANEXO_BYTES)
      throw new ErroDeEntrada("Os anexos somados passam de 5 MB.");
    return {
      nome: String(a?.["nome"] ?? "anexo").slice(0, 150),
      tipo: String(a?.["tipo"] ?? "application/octet-stream").slice(0, 100),
      conteudo,
    };
  });
}

/**
 * POST /emails/enviar — `{ assunto, mensagem, destinatarios: string[] (chaves), anexos? }`. Uma mensagem por destinatário.
 * Responde o desfecho de CADA um (enviado / recusado / incerto / nao_tentado / fora da carteira).
 */
export async function enviarHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!emailsMassa.podeEscrever(schemaAtual())) {
      res.status(403).json({
        success: false,
        code: emailsMassa.desligada.codigo,
        message: emailsMassa.desligada.mensagem,
      });
      return;
    }
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    const assunto = String(corpo["assunto"] ?? "")
      .replace(/[\r\n]+/g, " ")
      .trim();
    const texto = String(corpo["mensagem"] ?? "").trim();
    if (assunto === "" || assunto.length > ASSUNTO_MAX)
      throw new ErroDeEntrada(
        `Informe o assunto (até ${ASSUNTO_MAX} caracteres).`,
      );
    if (texto === "" || texto.length > TEXTO_MAX)
      throw new ErroDeEntrada(
        `Escreva a mensagem (até ${TEXTO_MAX} caracteres).`,
      );
    const chaves = Array.isArray(corpo["destinatarios"])
      ? [...new Set((corpo["destinatarios"] as unknown[]).map(String))]
      : [];
    if (chaves.length === 0)
      throw new ErroDeEntrada("Escolha ao menos um destinatário.");
    if (chaves.length > MAX_POR_CHAMADA)
      throw new ErroDeEntrada(
        `No máximo ${MAX_POR_CHAMADA} destinatários por envio (a tela divide a lista em partes).`,
      );
    const anexos = lerAnexos(corpo["anexos"]);
    const modo = modoDaMassa(req.user?.schema);
    const { cfg, de } = await configSmtp(req);
    const { ok, fora } = await resolverDestinatarios(req, chaves);
    reservarCota(`${schemaAtual()}:${req.user?.userId}`, ok.length);
    const mensagens: MensagemMassa[] = ok.map((d) => ({
      chave: d.chave,
      de,
      remetente: cfg.remetente,
      para: d.enderecos,
      assunto,
      texto,
      anexos,
    }));
    const desfechos: DesfechoMassa[] = await enviarLote(
      modo,
      cfg,
      mensagens,
      req.user?.schema,
    );
    const resultado = [
      ...desfechos,
      ...fora.map((chave) => ({
        chave,
        estado: "fora" as const,
        codigo: "DESTINATARIO_FORA",
        texto:
          "Destinatário fora da sua carteira, inativo ou sem e-mail válido no cadastro: não foi enviado.",
      })),
    ];
    const n = (e: string): number =>
      resultado.filter((r) => r.estado === e).length;
    console.log(
      `📧 [EMAILS] lote: ${n("enviado")} enviado(s), ${resultado.length - n("enviado")} não (modo ${modo})`,
    );
    res.json({
      success: true,
      data: {
        modo,
        simulado: modo !== "smtp",
        enviados: n("enviado"),
        naoEnviados: resultado.length - n("enviado"),
        resultado,
      },
    });
  } catch (e) {
    falha(res, "enviar", e);
  }
}
