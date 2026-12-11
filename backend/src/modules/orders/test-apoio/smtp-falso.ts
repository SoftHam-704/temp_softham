/**
 * SERVIDOR SMTP FALSO LOCAL dos testes do envio (F10e-3). Só escuta em 127.0.0.1, porta efêmera; guarda tudo o que recebe e
 * deixa o teste escolher o comportamento (aceitar, recusar senha/destinatário, cair depois do DATA, travar, demorar).
 * NADA sai da máquina: é esta caixa, e só ela, que o transporte `smtp` pode alcançar no ensaio.
 */
import { SMTPServer } from "smtp-server";
import type { AddressInfo } from "net";

export type ComportamentoDoData = "ok" | "queda" | "travar" | "rejeitar";

export interface RecebidoPeloFalso {
  de: string;
  para: string[];
  bruto: string;
  usuario: string;
}

export class SmtpFalso {
  readonly recebidas: RecebidoPeloFalso[] = [];
  /** conexões abertas desde `zerar()` (prova de «nada conecta» quando a guarda barra) */
  conexoes = 0;
  comportamento: ComportamentoDoData = "ok";
  atrasoMs = 0;
  /** atraso da saudação (220) ao conectar */
  atrasoSaudacaoMs = 0;
  /** atraso da resposta ao AUTH */
  atrasoAuthMs = 0;
  /** atraso da resposta ao MAIL FROM */
  atrasoMailMs = 0;
  /** chamado quando o DATA termina, antes de responder (ex.: mexer no pedido «durante o envio») */
  aoReceberData: (() => Promise<void>) | null = null;
  senha = "senha-de-teste-9f3a";
  usuario = "smtp-teste";
  recusarDestino: (endereco: string) => boolean = (e) => /recusa/i.test(e);
  private servidor!: SMTPServer;
  private pendentes: ((e?: Error | null) => void)[] = [];
  porta = 0;

  constructor(
    private readonly opcoes: { tls?: { key: string; cert: string } } = {},
  ) {}

  async iniciar(): Promise<void> {
    this.servidor = new SMTPServer({
      authOptional: false,
      allowInsecureAuth: true,
      disabledCommands: this.opcoes.tls ? [] : ["STARTTLS"],
      secure: false,
      ...(this.opcoes.tls
        ? { key: this.opcoes.tls.key, cert: this.opcoes.tls.cert }
        : {}),
      logger: false,
      onConnect: (_s, cb) => {
        this.conexoes++;
        if (this.atrasoSaudacaoMs > 0)
          setTimeout(() => cb(), this.atrasoSaudacaoMs);
        else cb();
      },
      onAuth: (auth, _s, cb) => {
        const responder = (): void => {
          if (auth.username === this.usuario && auth.password === this.senha) {
            cb(null, { user: auth.username });
          } else {
            cb(new Error("credenciais recusadas"));
          }
        };
        if (this.atrasoAuthMs > 0) setTimeout(responder, this.atrasoAuthMs);
        else responder();
      },
      onMailFrom: (_a, _s, cb) => {
        if (this.atrasoMailMs > 0) setTimeout(() => cb(), this.atrasoMailMs);
        else cb();
      },
      onRcptTo: (a, _s, cb) => {
        if (this.recusarDestino(a.address)) {
          const e = new Error("destinatário recusado") as Error & {
            responseCode?: number;
          };
          e.responseCode = 550;
          cb(e);
        } else cb();
      },
      onData: (stream, session, cb) => {
        const partes: Buffer[] = [];
        stream.on("data", (c: Buffer) => partes.push(c));
        stream.on("end", () => {
          void (async () => {
            this.recebidas.push({
              de: session.envelope.mailFrom
                ? session.envelope.mailFrom.address
                : "",
              para: session.envelope.rcptTo.map((r) => r.address),
              bruto: Buffer.concat(partes).toString("utf8"),
              usuario: String(session.user ?? ""),
            });
            if (this.aoReceberData) await this.aoReceberData();
            if (this.atrasoMs > 0) {
              await new Promise((r) => setTimeout(r, this.atrasoMs));
            }
            if (this.comportamento === "queda") {
              // derruba o soquete sem responder ao DATA: o cliente não sabe se a mensagem foi aceita
              for (const c of (
                this.servidor as unknown as {
                  connections: Set<{ _socket?: { destroy(): void } }>;
                }
              ).connections) {
                c._socket?.destroy();
              }
              return;
            }
            if (this.comportamento === "travar") {
              this.pendentes.push(cb);
              return;
            }
            if (this.comportamento === "rejeitar") {
              const e = new Error("mensagem recusada") as Error & {
                responseCode?: number;
              };
              e.responseCode = 554;
              cb(e);
              return;
            }
            cb(null, "250 OK aceito");
          })();
        });
      },
    });
    await new Promise<void>((ok) =>
      this.servidor.listen(0, "127.0.0.1", () => ok()),
    );
    this.porta = (this.servidor.server.address() as AddressInfo).port;
  }

  /** conexões ainda abertas no servidor (prova de que um estouro de prazo DESTRUIU o socket do cliente) */
  abertas(): number {
    return (this.servidor as unknown as { connections: Set<unknown> })
      .connections.size;
  }

  zerar(): void {
    this.recebidas.length = 0;
    this.conexoes = 0;
    this.comportamento = "ok";
    this.atrasoMs = 0;
    this.atrasoSaudacaoMs = 0;
    this.atrasoAuthMs = 0;
    this.atrasoMailMs = 0;
    this.aoReceberData = null;
    this.senha = "senha-de-teste-9f3a";
    this.recusarDestino = (e) => /recusa/i.test(e);
    for (const cb of this.pendentes.splice(0)) cb(null);
  }

  async encerrar(): Promise<void> {
    for (const cb of this.pendentes.splice(0)) cb(null);
    await new Promise<void>((ok) => this.servidor.close(() => ok()));
  }
}

/* ============================ leitura da mensagem recebida ============================ */

const decodificarQP = (t: string): string => {
  const semQuebra = t.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < semQuebra.length; i++) {
    const c = semQuebra[i]!;
    if (c === "=" && /^[0-9A-Fa-f]{2}$/.test(semQuebra.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(semQuebra.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(...Buffer.from(c, "utf8"));
    }
  }
  return Buffer.from(bytes).toString("utf8");
};

/** O texto (parte `text/plain`) e o anexo PDF de uma mensagem MIME simples como a do nodemailer. */
export function lerMensagem(bruto: string): {
  cabecalhos: string;
  /** assunto já decodificado (RFC 2047) */
  assunto: string;
  texto: string;
  pdf: Buffer | null;
  nomeDoAnexo: string | null;
} {
  const [cabecalhos = ""] = bruto.split(/\r?\n\r?\n/, 1);
  const bm = /boundary="?([^"\r\n;]+)"?/i.exec(cabecalhos);
  const partes = bm ? bruto.split(`--${bm[1]}`) : [bruto];
  let texto = "";
  let pdf: Buffer | null = null;
  let nome: string | null = null;
  for (const p of partes) {
    const i = p.search(/\r?\n\r?\n/);
    if (i < 0) continue;
    const cab = p.slice(0, i);
    const corpo = p.slice(i).replace(/^\r?\n\r?\n/, "");
    if (/content-type:\s*text\/plain/i.test(cab)) {
      texto = /quoted-printable/i.test(cab)
        ? decodificarQP(corpo)
        : /base64/i.test(cab)
          ? Buffer.from(corpo.replace(/\s+/g, ""), "base64").toString("utf8")
          : corpo;
    }
    if (/content-type:\s*application\/pdf/i.test(cab)) {
      pdf = Buffer.from(corpo.replace(/\s+/g, ""), "base64");
      nome = /filename="?([^"\r\n;]+)"?/i.exec(cab)?.[1] ?? null;
    }
  }
  const assuntoBruto =
    /^Subject:(.*(?:\r?\n[ \t].*)*)/im.exec(cabecalhos)?.[1] ?? "";
  const assunto = assuntoBruto
    .replace(/\r?\n[ \t]/g, " ")
    .replace(/=\?UTF-8\?Q\?([^?]*)\?=\s*/gi, (_m, q: string) =>
      decodificarQP(q.replace(/_/g, " ")),
    )
    .trim();
  return { cabecalhos, assunto, texto, pdf, nomeDoAnexo: nome };
}
