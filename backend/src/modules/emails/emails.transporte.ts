/**
 * TRANSPORTE DO ENVIO DE E-MAILS EM MASSA (Onda 3). Reaproveita as GUARDAS do e-mail do pedido
 * (`orders/envio/envio.transporte.ts`, sem alterá-lo):
 *  - `exigirDestinoPermitido` — P-2/P-3: resolve o servidor SMTP do usuário UMA vez, recusa rede interna e porta fora de
 *    25/465/587/2525, e em tenant `*_ensaio` exige o desvio `PEDIDO_EMAIL_DESVIO` (o MESMO desvio do pedido: um servidor,
 *    um desvio);
 *  - `classificarErro` — o desfecho nosso (aceito/recusado/incerto), nunca o texto do servidor.
 * As opções do nodemailer espelham `opcoesDoSmtp` do pedido (TLS verificado ≥ 1.2, conexão ao IP já checado com o nome só
 * como SNI). Diferença deliberada: aqui o transporte é REUTILIZADO no lote (uma conexão, várias mensagens) — cada mensagem
 * continua sendo UMA tentativa, sem reenvio automático.
 *
 * Modo (`EMAILS_MASSA_TRANSPORTE`, padrão `arquivo`): `captura` (memória, testes) · `arquivo` (`.eml` numa pasta, ensaio) ·
 * `smtp` (real). Fora de tenant `*_ensaio` só `smtp` vale — simular onde o envio é de verdade = 503 (falha fechada).
 *
 * P-1 (desvio): com `PEDIDO_EMAIL_DESVIO` definido, TODO destinatário vira o desvio, o assunto ganha `[ENSAIO]` e o corpo
 * diz quem seriam os reais.
 */
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import nodemailer from "nodemailer";
import {
  classificarErro,
  exigirDestinoPermitido,
  type ConfigSmtp,
} from "../orders/envio/envio.transporte";
import { ErroPedido } from "../orders/pedido.tipos";

export type ModoMassa = "captura" | "arquivo" | "smtp";

export class ErroEmails extends Error {
  constructor(
    readonly codigo: string,
    mensagem: string,
    readonly http: number,
  ) {
    super(mensagem);
  }
}

export interface AnexoMassa {
  nome: string;
  tipo: string;
  conteudo: Buffer;
}

export interface MensagemMassa {
  /** chave do destinatário na resposta (ex.: `cliente:123`) */
  chave: string;
  de: string;
  remetente: string;
  para: string[];
  assunto: string;
  texto: string;
  anexos: AnexoMassa[];
}

export type DesfechoMassa =
  | { chave: string; estado: "enviado" }
  | {
      chave: string;
      estado: "recusado" | "incerto" | "nao_tentado";
      codigo: string;
      texto: string;
    };

const desligado = (motivo: string): ErroEmails =>
  new ErroEmails(
    "EMAILS_DESLIGADO_NO_AMBIENTE",
    `O envio de e-mails está desligado neste ambiente (${motivo}). Nada foi enviado.`,
    503,
  );

/** O modo do transporte para o schema do token (falha FECHADA fora do ensaio). */
export function modoDaMassa(schema: string | undefined): ModoMassa {
  const v = (process.env["EMAILS_MASSA_TRANSPORTE"] ?? "arquivo")
    .trim()
    .toLowerCase();
  if (v !== "captura" && v !== "arquivo" && v !== "smtp")
    throw desligado("modo de transporte desconhecido");
  if (v !== "smtp" && !(typeof schema === "string" && /_ensaio$/.test(schema)))
    throw desligado("o modo de simulação só vale em ambiente de ensaio");
  return v;
}

/** Modo captura: as mensagens ficam aqui (só testes). */
export const capturadasMassa: MensagemMassa[] = [];

const pasta = (): string =>
  process.env["EMAILS_MASSA_PASTA"]?.trim() ||
  path.resolve(__dirname, "../../../tmp/emails-massa");

const desvio = (): string | null => {
  const d = (process.env["PEDIDO_EMAIL_DESVIO"] ?? "").trim();
  return d === "" ? null : d;
};

const nomeSeguro = (s: string): string =>
  s.replace(/[\r\n"<>\\/]/g, " ").trim() || "anexo";

function paraNodemailer(m: MensagemMassa): Record<string, unknown> {
  const d = desvio();
  return {
    from: m.de,
    to: d ? [d] : m.para,
    subject: `${d ? "[ENSAIO] " : ""}${m.assunto}`,
    text: d
      ? `[ENSAIO] Desviado. Destinatário real: ${m.para.join(", ")}.\n\n${m.texto}`
      : m.texto,
    ...(d ? { envelope: { from: m.remetente, to: [d] } } : {}),
    attachments: m.anexos.map((a) => ({
      filename: nomeSeguro(a.nome),
      content: a.conteudo,
      contentType: a.tipo || "application/octet-stream",
    })),
  };
}

/** Teto total do lote (cada mensagem tem o seu prazo de socket). O que não couber volta `nao_tentado`. */
const prazoDoLoteMs = (): number => {
  const n = Number.parseInt(process.env["EMAILS_MASSA_PRAZO_MS"] ?? "", 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 150_000) : 150_000;
};

/** Erros que valem para o LOTE inteiro (servidor/credencial): não adianta martelar as próximas mensagens. */
const PARA_O_LOTE = new Set(["EMAIL_AUTH", "EMAIL_TLS", "EMAIL_CONEXAO"]);

/**
 * Envia as mensagens, UMA por destinatário, e devolve o desfecho de cada uma (na mesma ordem). Nunca lança por falha de
 * uma mensagem; lança `ErroEmails` só quando o lote nem pode começar (modo/destino recusados).
 */
export async function enviarLote(
  modo: ModoMassa,
  cfg: ConfigSmtp,
  mensagens: MensagemMassa[],
  schema: string | undefined,
): Promise<DesfechoMassa[]> {
  if (modo === "captura") {
    capturadasMassa.push(...mensagens);
    if (capturadasMassa.length > 500)
      capturadasMassa.splice(0, capturadasMassa.length - 500);
    return mensagens.map((m) => ({ chave: m.chave, estado: "enviado" }));
  }
  if (modo === "arquivo") {
    const t = nodemailer.createTransport({
      streamTransport: true,
      buffer: true,
      newline: "unix",
    });
    await mkdir(pasta(), { recursive: true });
    const out: DesfechoMassa[] = [];
    for (const m of mensagens) {
      const info = await t.sendMail(paraNodemailer(m) as never);
      const nome = `${Date.now()}-${m.chave.replace(/[^A-Za-z0-9_-]+/g, "_")}.eml`;
      await writeFile(
        path.join(pasta(), nome),
        (info as unknown as { message: Buffer }).message,
      );
      out.push({ chave: m.chave, estado: "enviado" });
    }
    return out;
  }

  // ---- smtp: a guarda do pedido vem ANTES de qualquer conexão
  let destino;
  try {
    destino = (await exigirDestinoPermitido(
      "smtp",
      cfg.host,
      cfg.porta,
      schema,
    ))!;
  } catch (e) {
    // a frase da guarda do pedido já é nossa (nunca cita host/usuário): passa adiante com o código dela
    if (e instanceof ErroPedido)
      throw new ErroEmails(e.codigo, e.message, e.http);
    throw e;
  }
  const tls: Record<string, unknown> = {
    rejectUnauthorized: true,
    minVersion: "TLSv1.2",
  };
  if (destino.nome !== null) tls["servername"] = destino.nome;
  const t = nodemailer.createTransport({
    host: destino.ip,
    port: cfg.porta,
    secure: cfg.tlsDireto,
    requireTLS: !cfg.tlsDireto && (!destino.local || cfg.exigeStarttls),
    auth: { user: cfg.usuario, pass: cfg.senha },
    tls,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 40_000,
    pool: true,
    maxConnections: 1,
    maxMessages: 100,
    logger: false,
  } as never);
  const limite = Date.now() + prazoDoLoteMs();
  const out: DesfechoMassa[] = [];
  let parou: { codigo: string; texto: string } | null = null;
  try {
    for (const m of mensagens) {
      if (parou || Date.now() > limite) {
        out.push({
          chave: m.chave,
          estado: "nao_tentado",
          codigo: parou?.codigo ?? "EMAILS_PRAZO_DO_LOTE",
          texto:
            parou?.texto ??
            "O lote passou do tempo máximo; esta mensagem não foi tentada. Envie de novo para quem ficou de fora.",
        });
        continue;
      }
      try {
        const info = (await t.sendMail(paraNodemailer(m) as never)) as {
          accepted?: unknown[];
        };
        out.push(
          (info.accepted ?? []).length > 0
            ? { chave: m.chave, estado: "enviado" }
            : {
                chave: m.chave,
                estado: "recusado",
                codigo: "EMAIL_DESTINATARIO",
                texto:
                  "O servidor de e-mail recusou o endereço deste destinatário.",
              },
        );
      } catch (e) {
        const d = classificarErro(e);
        if (d.estado === "aceito") {
          out.push({ chave: m.chave, estado: "enviado" });
          continue;
        }
        out.push({
          chave: m.chave,
          estado: d.estado,
          codigo: d.codigo,
          texto: d.texto,
        });
        if (PARA_O_LOTE.has(d.codigo))
          parou = { codigo: d.codigo, texto: d.texto };
      }
    }
  } finally {
    t.close();
  }
  return out;
}
