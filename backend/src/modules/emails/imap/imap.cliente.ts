/**
 * CLIENTE IMAP SOMENTE-LEITURA da Central de E-mails (o REP lê a caixa de entrada dele dentro do RepOne). Escrito à mão
 * sobre `tls`/`net`: o projeto não admite `imapflow`/`mailparser`.
 *
 * ── SÓ LEITURA, e por construção (não por promessa) ──────────────────────────────────────────────────────────────────
 *  Todo comando passa por UM ponto (`SessaoImap.comando` → `validarComandoImap`) que RECUSA qualquer verbo fora de
 *  CAPABILITY, LOGIN, EXAMINE (só INBOX), FETCH / UID FETCH / UID SEARCH, NOOP e LOGOUT. A caixa abre com EXAMINE (nunca
 *  SELECT: nada de `\Recent` zerado nem flag mexida) e o corpo só vem por `BODY.PEEK[...]` (o `BODY[...]` puro marcaria
 *  `\Seen` no servidor — também é recusado). STORE/EXPUNGE/COPY/MOVE/DELETE/APPEND/SELECT não existem aqui.
 *
 * ── A GUARDA DO DESTINO (mesma política do e-mail do pedido) ─────────────────────────────────────────────────────────
 *  O host do usuário é resolvido por DNS UMA vez, aqui; qualquer IP resolvido em rede interna (`motivoDoIpNegado`) = recusa
 *  e a conexão vai AO IP resolvido (sem segunda consulta = sem DNS rebinding), com o nome só como SNI/certificado.
 *  Porta: só 993 (TLS direto); 143/STARTTLS é recusado. TLS: `rejectUnauthorized: true`, TLS >= 1.2, sem recuo inseguro
 *  (o V1 desligava a verificação). Exceção de TESTE (`PEDIDO_EMAIL_MODO_TESTE=1`, ignorada em produção): loopback EXATO
 *  (127.0.0.1/::1), qualquer porta, TCP sem TLS — o servidor falso dos testes.
 *
 * ── Sigilo ───────────────────────────────────────────────────────────────────────────────────────────────────────────
 *  A linha de LOGIN nunca vai a log, erro ou mensagem. Nenhum erro devolvido carrega texto do servidor, host, usuário ou
 *  senha: só um código e uma frase NOSSA. (`IMAP_AUTH` é 502 e não 401 de propósito: 401 derrubaria a sessão do RepOne.)
 *
 * ── Limites ──────────────────────────────────────────────────────────────────────────────────────────────────────────
 *  30 s por operação (estourou = destrói o socket); mensagem > 15 MB não é baixada; buffer de resposta com teto de 20 MB.
 */
import { promises as dnsP } from "dns";
import net from "net";
import tls from "tls";
import {
  modoTeste,
  motivoDoIpNegado,
} from "../../orders/envio/envio.transporte";
import {
  analisarMensagem,
  cabecalhosDeBytes,
  extrairAnexo,
  resumoDoCabecalho,
} from "./imap.mime";

/* =================================== tipos =================================== */

export interface ConfigImap {
  host: string;
  porta: number;
  usuario: string;
  senha: string;
}

export interface ResumoMensagem {
  uid: number;
  de: string;
  deNome: string;
  assunto: string;
  data: string | null;
  lida: boolean;
  tamanho: number;
  temAnexo: boolean;
}

export interface MensagemLida extends ResumoMensagem {
  texto: string;
  anexos: { indice: number; nome: string; tipo: string; tamanho: number }[];
}

export class ErroImap extends Error {
  constructor(
    readonly codigo: string,
    mensagem: string,
    readonly http: number,
  ) {
    super(mensagem);
    this.name = "ErroImap";
  }
}

/* ================================== limites ================================== */

const TEMPO_PADRAO_MS = 30_000;
/** Só os testes BAIXAM o prazo (`EMAILS_IMAP_TEMPO_MS`), nunca o sobem. */
export const tempoImapMs = (): number => {
  const n = Number.parseInt(process.env["EMAILS_IMAP_TEMPO_MS"] ?? "", 10);
  return Number.isFinite(n) && n > 0
    ? Math.min(n, TEMPO_PADRAO_MS)
    : TEMPO_PADRAO_MS;
};
const TAMANHO_MAXIMO = 15 * 1024 * 1024;
const TETO_BUFFER = 20 * 1024 * 1024;
const PRAZO_DNS_MS = 5_000;
const PORTA_IMAPS = 993;

const GRANDE_DEMAIS = (): ErroImap =>
  new ErroImap(
    "IMAP_GRANDE_DEMAIS",
    "A mensagem é grande demais para ser aberta aqui (limite de 15 MB).",
    413,
  );
const PROTOCOLO = (): ErroImap =>
  new ErroImap(
    "IMAP_PROTOCOLO",
    "O servidor de e-mail respondeu de um jeito inesperado. Tente de novo.",
    502,
  );
const CONEXAO = (): ErroImap =>
  new ErroImap(
    "IMAP_CONEXAO",
    "Não foi possível conectar ao servidor de e-mail. Confira o servidor em Parâmetros.",
    502,
  );
const NEGADO = (): ErroImap =>
  new ErroImap(
    "IMAP_DESTINO_NEGADO",
    "O servidor de e-mail não está configurado ou não é um destino permitido.",
    503,
  );

/* ============================ guarda do destino (DNS) ============================ */

export type ResolvedorDnsImap = (host: string) => Promise<string[]>;
const resolvedorPadrao: ResolvedorDnsImap = async (host) =>
  (await dnsP.lookup(host, { all: true, verbatim: true })).map(
    (a) => a.address,
  );
let resolvedor: ResolvedorDnsImap = resolvedorPadrao;
/** Só para testes: troca a função que resolve DNS (`null` volta à padrão). */
export const definirResolvedorDnsImap = (r: ResolvedorDnsImap | null): void => {
  resolvedor = r ?? resolvedorPadrao;
};

const ehLoopback = (ip: string): boolean => ip === "127.0.0.1" || ip === "::1";

interface Destino {
  ip: string;
  /** nome do host (SNI/certificado); `null` quando o host já era um IP */
  nome: string | null;
  /** caixa de teste em loopback: TCP puro, qualquer porta */
  local: boolean;
}

async function resolverDestino(cfg: ConfigImap): Promise<Destino> {
  const h = (cfg.host ?? "").trim().toLowerCase();
  if (h === "" || !Number.isInteger(cfg.porta)) throw NEGADO();
  // 143/STARTTLS nunca; só a caixa de teste em loopback escapa (decidido depois de resolver)
  if (cfg.porta !== PORTA_IMAPS && !modoTeste())
    throw new ErroImap(
      "IMAP_PORTA",
      "Só a porta 993 (conexão segura) é aceita para ler e-mails.",
      503,
    );
  let ips: string[];
  if (net.isIP(h) !== 0) ips = [h];
  else if (h === "localhost") ips = modoTeste() ? ["127.0.0.1"] : [];
  else if (/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(h)) {
    try {
      ips = await Promise.race([
        resolvedor(h),
        new Promise<string[]>((_, no) =>
          setTimeout(() => no(new Error("dns")), PRAZO_DNS_MS).unref(),
        ),
      ]);
    } catch {
      throw CONEXAO();
    }
  } else ips = [];
  if (ips.length === 0) throw NEGADO();
  if (ips.some((ip) => motivoDoIpNegado(ip) !== null)) throw NEGADO();
  const ip = ips.find((x) => net.isIPv4(x)) ?? ips[0]!;
  const local = modoTeste() && ehLoopback(ip);
  if (!local && cfg.porta !== PORTA_IMAPS)
    throw new ErroImap(
      "IMAP_PORTA",
      "Só a porta 993 (conexão segura) é aceita para ler e-mails.",
      503,
    );
  return { ip, nome: net.isIP(h) !== 0 || h === "localhost" ? null : h, local };
}

/* =============================== guarda dos comandos =============================== */

const VERBOS = new Set([
  "CAPABILITY",
  "LOGIN",
  "EXAMINE",
  "FETCH",
  "UID",
  "NOOP",
  "LOGOUT",
]);

/**
 * A lista branca. Lança `ErroImap` para qualquer comando que possa ALTERAR a caixa (ou marcar `\Seen`). É a única porta de
 * saída de comandos do cliente (`SessaoImap.comando` chama isto antes de escrever no socket).
 */
export function validarComandoImap(texto: string): void {
  const recusa = (): ErroImap =>
    new ErroImap(
      "IMAP_COMANDO_PROIBIDO",
      "Comando IMAP não permitido: a Central de E-mails só lê.",
      500,
    );
  if (/[\r\n]/.test(texto)) throw recusa();
  const [v0 = "", v1 = "", ...resto] = texto.trim().split(/\s+/);
  const verbo = v0.toUpperCase();
  if (!VERBOS.has(verbo)) throw recusa();
  if (verbo === "UID" && !["FETCH", "SEARCH"].includes(v1.toUpperCase()))
    throw recusa();
  if (verbo === "EXAMINE" && (v1.toUpperCase() !== "INBOX" || resto.length > 0))
    throw recusa();
  if (verbo === "FETCH" || verbo === "UID") {
    // BODY[...] puro e RFC822/RFC822.TEXT marcam \Seen: só BODY.PEEK[...]
    if (/\bBODY\[/i.test(texto)) throw recusa();
    if (/\bRFC822\b(?!\.(?:SIZE|HEADER)\b)/i.test(texto)) throw recusa();
  }
}

/* ============================= respostas (parser próprio) ============================= */

type Item = string | Buffer | null | Item[];

/** Leitor de uma resposta IMAP: átomos, strings entre aspas, literais `{n}`, NIL e listas aninhadas. */
class Leitor {
  constructor(
    private readonly b: Buffer,
    public pos = 0,
  ) {}

  private pular(): void {
    while (this.b[this.pos] === 0x20) this.pos++;
  }

  valor(): Item {
    this.pular();
    const c = this.b[this.pos];
    if (c === undefined) throw PROTOCOLO();
    if (c === 0x28) {
      this.pos++;
      const lista: Item[] = [];
      for (;;) {
        this.pular();
        const d = this.b[this.pos];
        if (d === undefined) throw PROTOCOLO();
        if (d === 0x29) {
          this.pos++;
          return lista;
        }
        lista.push(this.valor());
      }
    }
    if (c === 0x22) {
      this.pos++;
      const bytes: number[] = [];
      for (;;) {
        const d = this.b[this.pos++];
        if (d === undefined) throw PROTOCOLO();
        if (d === 0x5c) {
          const e = this.b[this.pos++];
          if (e === undefined) throw PROTOCOLO();
          bytes.push(e);
        } else if (d === 0x22) break;
        else bytes.push(d);
      }
      return Buffer.from(bytes).toString("latin1");
    }
    if (c === 0x7b) {
      const fim = this.b.indexOf(0x7d, this.pos);
      const n = Number(this.b.subarray(this.pos + 1, fim).toString("latin1"));
      if (fim < 0 || !Number.isInteger(n) || n < 0) throw PROTOCOLO();
      const ini = fim + 3; // `}` + CRLF
      if (ini + n > this.b.length) throw PROTOCOLO();
      this.pos = ini + n;
      return this.b.subarray(ini, ini + n);
    }
    const ini = this.pos;
    let prof = 0; // `BODY[HEADER.FIELDS (A B)]`: espaços e parênteses dentro dos colchetes fazem parte do átomo
    while (this.pos < this.b.length) {
      const d = this.b[this.pos]!;
      if (d === 0x5b) prof++;
      else if (d === 0x5d) prof--;
      else if (
        prof <= 0 &&
        (d === 0x20 || d === 0x28 || d === 0x29 || d === 0x0d || d === 0x0a)
      )
        break;
      this.pos++;
    }
    if (this.pos === ini) throw PROTOCOLO();
    const s = this.b.subarray(ini, this.pos).toString("latin1");
    return s.toUpperCase() === "NIL" ? null : s;
  }
}

/** Fim da resposta completa no início de `b` (com todos os literais), ou quantos bytes faltam no mínimo. */
function fimDaResposta(b: Buffer): { fim: number } | { minimo: number } {
  let pos = 0;
  for (;;) {
    const i = b.indexOf("\r\n", pos);
    if (i < 0) return { minimo: b.length + 1 };
    // a linha termina em `{n}`? então vêm n bytes de literal e a linha continua
    let n: number | null = null;
    if (b[i - 1] === 0x7d) {
      let j = i - 2;
      while (j >= pos && b[j]! >= 0x30 && b[j]! <= 0x39) j--;
      if (j >= pos && b[j] === 0x7b && j < i - 2)
        n = Number(b.subarray(j + 1, i - 1).toString("latin1"));
    }
    if (n === null) return { fim: i + 2 };
    if (n > TETO_BUFFER) throw GRANDE_DEMAIS();
    const prox = i + 2 + n;
    if (prox > b.length) return { minimo: prox };
    pos = prox;
  }
}

interface RespostaFetch {
  seq: number;
  uid?: number;
  flags: string[];
  tamanho?: number;
  cabecalho?: Buffer;
  corpo?: Buffer;
}

interface Retorno {
  status: "OK" | "NO" | "BAD";
  fetches: RespostaFetch[];
  existe: number | null;
}

const comoBuffer = (v: Item | undefined): Buffer =>
  Buffer.isBuffer(v)
    ? v
    : typeof v === "string"
      ? Buffer.from(v, "latin1")
      : Buffer.alloc(0);

function lerFetch(resp: Buffer, aposFetch: number, seq: number): RespostaFetch {
  const lista = new Leitor(resp, aposFetch).valor();
  if (!Array.isArray(lista)) throw PROTOCOLO();
  const r: RespostaFetch = { seq, flags: [] };
  for (let i = 0; i + 1 < lista.length; i += 2) {
    const chave = String(lista[i]).toUpperCase();
    const v = lista[i + 1];
    if (chave === "UID") r.uid = Number(v);
    else if (chave === "RFC822.SIZE") r.tamanho = Number(v);
    else if (chave === "FLAGS")
      r.flags = Array.isArray(v) ? v.map((x) => String(x)) : [];
    else if (chave.startsWith("BODY[HEADER")) r.cabecalho = comoBuffer(v);
    else if (chave.startsWith("BODY[")) r.corpo = comoBuffer(v);
  }
  return r;
}

/* =================================== sessão =================================== */

/** Erro de socket → o nosso (sem repassar a mensagem original, que pode trazer host/IP). */
function erroDeRede(e: NodeJS.ErrnoException): ErroImap {
  if (
    /^(ERR_TLS|ERR_SSL|ERR_OSSL|CERT_|UNABLE_TO_|DEPTH_ZERO|SELF_SIGNED|HOSTNAME_MISMATCH|ERR_SSL)/.test(
      String(e.code ?? ""),
    )
  )
    return new ErroImap(
      "IMAP_TLS",
      "Não foi possível validar a segurança (certificado) do servidor de e-mail.",
      502,
    );
  return CONEXAO();
}

export class SessaoImap {
  private pedacos: Buffer[] = [];
  private total = 0;
  private minimo = 1;
  private erro: ErroImap | null = null;
  private acordar: (() => void) | null = null;
  private conectado = false;
  private seq = 0;

  constructor(
    readonly socket: net.Socket,
    eventoDeConexao: "connect" | "secureConnect",
  ) {
    socket.once(eventoDeConexao, () => {
      this.conectado = true;
      this.sinal();
    });
    socket.on("data", (d: Buffer) => {
      this.pedacos.push(d);
      this.total += d.length;
      if (this.total > TETO_BUFFER) this.falhar(GRANDE_DEMAIS());
      else this.sinal();
    });
    socket.on("error", (e: NodeJS.ErrnoException) =>
      this.falhar(erroDeRede(e)),
    );
    socket.on("close", () => this.falhar(CONEXAO()));
  }

  private sinal(): void {
    const a = this.acordar;
    this.acordar = null;
    a?.();
  }

  private aguardar(): Promise<void> {
    return new Promise<void>((r) => {
      this.acordar = r;
    });
  }

  falhar(e: ErroImap): void {
    if (!this.erro) this.erro = e;
    this.socket.destroy();
    this.sinal();
  }

  async esperarConexao(): Promise<void> {
    while (!this.conectado) {
      if (this.erro) throw this.erro;
      await this.aguardar();
    }
  }

  /** Próxima resposta COMPLETA (com literais), ou lança o erro que derrubou a sessão. */
  async resposta(): Promise<Buffer> {
    for (;;) {
      if (this.erro) throw this.erro;
      if (this.total >= this.minimo) {
        if (this.pedacos.length > 1)
          this.pedacos = [Buffer.concat(this.pedacos)];
        const b = this.pedacos[0] ?? Buffer.alloc(0);
        let r: { fim: number } | { minimo: number };
        try {
          r = fimDaResposta(b);
        } catch (e) {
          const erro = e instanceof ErroImap ? e : PROTOCOLO();
          this.falhar(erro);
          throw erro;
        }
        if ("fim" in r) {
          const resto = b.subarray(r.fim);
          this.pedacos = resto.length > 0 ? [resto] : [];
          this.total = resto.length;
          this.minimo = 1;
          return b.subarray(0, r.fim);
        }
        this.minimo = r.minimo;
      }
      await this.aguardar();
    }
  }

  private escrever(dados: string | Buffer): void {
    this.socket.write(dados);
  }

  /**
   * Envia UM comando (pedaços de texto e literais `Buffer`, enviados como `{n}` esperando o `+`) e espera a resposta
   * marcada. NADA do que é enviado vai a log ou erro.
   */
  async comando(partes: (string | Buffer)[]): Promise<Retorno> {
    validarComandoImap(partes.filter((p) => typeof p === "string").join(""));
    const verbo = String(partes[0]).trim().split(/\s+/)[0]!.toUpperCase();
    const tag = `A${String(++this.seq).padStart(4, "0")}`;
    let acum = `${tag} `;
    for (const p of partes) {
      if (typeof p === "string") {
        acum += p;
        continue;
      }
      this.escrever(`${acum}{${p.length}}\r\n`);
      const r = await this.resposta();
      if (r[0] !== 0x2b) return this.classificar(r, tag, []); // recusou antes do literal (já veio marcada)
      this.escrever(p);
      acum = "";
    }
    this.escrever(`${acum}\r\n`);
    const fetches: RespostaFetch[] = [];
    let existe: number | null = null;
    for (;;) {
      const r = await this.resposta();
      const cab = r.subarray(0, 48).toString("latin1");
      if (cab.startsWith(`${tag} `))
        return this.classificar(r, tag, fetches, existe);
      if (r[0] === 0x2a) {
        if (/^\* BYE\b/i.test(cab)) {
          if (verbo === "LOGOUT") continue;
          const erro = CONEXAO();
          this.falhar(erro);
          throw erro;
        }
        const ex = /^\* (\d+) EXISTS\b/i.exec(cab);
        if (ex) {
          existe = Number(ex[1]);
          continue;
        }
        const fe = /^\* (\d+) FETCH /i.exec(cab);
        if (fe) fetches.push(lerFetch(r, fe[0].length, Number(fe[1])));
        continue; // CAPABILITY, OK [..], FLAGS... não interessam
      }
      throw PROTOCOLO();
    }
  }

  private classificar(
    r: Buffer,
    tag: string,
    fetches: RespostaFetch[],
    existe: number | null = null,
  ): Retorno {
    const m = new RegExp(`^${tag} (OK|NO|BAD)\\b`, "i").exec(
      r.subarray(0, 24).toString("latin1"),
    );
    if (!m) throw PROTOCOLO();
    return {
      status: m[1]!.toUpperCase() as Retorno["status"],
      fetches,
      existe,
    };
  }

  /** LOGOUT de cortesia (se falhar, não importa) e fecha o socket. */
  async sair(): Promise<void> {
    try {
      await this.comando(["LOGOUT"]);
    } catch {
      /* a conexão vai ser destruída de qualquer jeito */
    } finally {
      this.socket.destroy();
    }
  }
}

/** String entre aspas (ASCII imprimível) ou literal `{n}` (CR/LF/não-ASCII). */
function argumento(v: string): string | Buffer {
  return /^[\x20-\x7e]*$/.test(v)
    ? `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
    : Buffer.from(v, "utf8");
}

/**
 * Conecta (guarda de destino + TLS), lê a saudação e faz LOGIN. Exportada para os testes provarem a guarda de comandos
 * na sessão real; o código de produção usa `executar`.
 */
export async function abrirSessao(
  cfg: ConfigImap,
  aoCriar?: (s: SessaoImap) => void,
): Promise<SessaoImap> {
  const destino = await resolverDestino(cfg);
  const sessao = destino.local
    ? new SessaoImap(
        net.connect({ host: destino.ip, port: cfg.porta }),
        "connect",
      )
    : new SessaoImap(
        tls.connect({
          host: destino.ip,
          port: cfg.porta,
          ...(destino.nome ? { servername: destino.nome } : {}),
          rejectUnauthorized: true,
          minVersion: "TLSv1.2",
        }),
        "secureConnect",
      );
  aoCriar?.(sessao);
  await sessao.esperarConexao();
  const saudacao = (await sessao.resposta()).subarray(0, 16).toString("latin1");
  if (!/^\* (OK|PREAUTH)\b/i.test(saudacao)) throw CONEXAO();
  const login = await sessao.comando([
    "LOGIN ",
    argumento(cfg.usuario ?? ""),
    " ",
    argumento(cfg.senha ?? ""),
  ]);
  if (login.status === "NO")
    throw new ErroImap(
      "IMAP_AUTH",
      "O servidor recusou o usuário ou a senha do e-mail. Confira em Parâmetros.",
      502,
    );
  if (login.status !== "OK") throw PROTOCOLO();
  return sessao;
}

/** Roda `fn` numa sessão autenticada, com o prazo total da operação (estourou = destrói o socket). */
async function executar<T>(
  cfg: ConfigImap,
  fn: (s: SessaoImap) => Promise<T>,
): Promise<T> {
  const ref: { s: SessaoImap | null } = { s: null };
  let relogio: NodeJS.Timeout | undefined;
  const prazo = new Promise<never>((_, no) => {
    relogio = setTimeout(() => {
      ref.s?.socket.destroy();
      no(
        new ErroImap(
          "IMAP_TEMPO_ESGOTADO",
          "O servidor de e-mail demorou demais para responder. Tente de novo.",
          502,
        ),
      );
    }, tempoImapMs());
  });
  const trabalho = (async () => {
    const s = await abrirSessao(cfg, (x) => {
      ref.s = x;
    });
    const r = await fn(s);
    await s.sair();
    return r;
  })();
  trabalho.catch(() => undefined); // se o prazo vencer, o erro tardio do trabalho não pode ficar sem dono
  try {
    return await Promise.race([trabalho, prazo]);
  } catch (e) {
    throw e instanceof ErroImap ? e : CONEXAO();
  } finally {
    clearTimeout(relogio);
    ref.s?.socket.destroy();
  }
}

/** EXAMINE INBOX (somente leitura) → quantas mensagens existem. */
async function abrirCaixa(s: SessaoImap): Promise<number> {
  const r = await s.comando(["EXAMINE INBOX"]);
  if (r.status !== "OK")
    throw new ErroImap(
      "IMAP_PROTOCOLO",
      "Não foi possível abrir a caixa de entrada do e-mail.",
      502,
    );
  return r.existe ?? 0;
}

const resumoDaResposta = (
  f: RespostaFetch,
  cabecalho: Buffer | undefined,
): ResumoMensagem => ({
  uid: f.uid ?? 0,
  ...resumoDoCabecalho(cabecalhosDeBytes(cabecalho ?? Buffer.alloc(0))),
  lida: f.flags.some((x) => x.toLowerCase() === "\\seen"),
  tamanho: f.tamanho ?? 0,
});

/* ================================== operações ================================== */

export async function listarCaixa(
  cfg: ConfigImap,
  limite: number,
): Promise<{ total: number; mensagens: ResumoMensagem[] }> {
  const lim = Number.isFinite(limite)
    ? Math.min(100, Math.max(1, Math.trunc(limite)))
    : 20;
  return executar(cfg, async (s) => {
    const n = await abrirCaixa(s);
    if (n <= 0) return { total: 0, mensagens: [] };
    const ini = Math.max(1, n - lim + 1);
    const r = await s.comando([
      `FETCH ${ini}:${n} (UID FLAGS RFC822.SIZE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE CONTENT-TYPE)])`,
    ]);
    if (r.status !== "OK") throw PROTOCOLO();
    const mensagens = r.fetches
      .filter((f) => f.uid !== undefined)
      .sort((a, b) => b.seq - a.seq)
      .map((f) => resumoDaResposta(f, f.cabecalho));
    return { total: n, mensagens };
  });
}

/** Confere existência/tamanho e baixa o corpo (BODY.PEEK[]). `null` = uid inexistente. */
async function buscarFonte(
  s: SessaoImap,
  uid: number,
): Promise<{ meta: RespostaFetch; fonte: Buffer } | null> {
  await abrirCaixa(s);
  const m = await s.comando([`UID FETCH ${uid} (UID FLAGS RFC822.SIZE)`]);
  if (m.status !== "OK") throw PROTOCOLO();
  const meta = m.fetches.find((f) => f.uid === uid);
  if (!meta) return null;
  if ((meta.tamanho ?? 0) > TAMANHO_MAXIMO) throw GRANDE_DEMAIS();
  const c = await s.comando([`UID FETCH ${uid} (BODY.PEEK[])`]);
  if (c.status !== "OK") throw PROTOCOLO();
  const corpo = c.fetches.find((f) => f.corpo !== undefined)?.corpo;
  if (!corpo) throw PROTOCOLO();
  return { meta, fonte: corpo };
}

const uidValido = (uid: number): boolean =>
  Number.isInteger(uid) && uid > 0 && uid <= 0xffffffff;

export async function lerMensagem(
  cfg: ConfigImap,
  uid: number,
): Promise<MensagemLida | null> {
  if (!uidValido(uid)) return null;
  return executar(cfg, async (s) => {
    const b = await buscarFonte(s, uid);
    if (!b) return null;
    const a = analisarMensagem(b.fonte);
    return {
      ...resumoDaResposta(b.meta, undefined),
      ...resumoDoCabecalho(a.cabecalhos),
      uid,
      lida: b.meta.flags.some((x) => x.toLowerCase() === "\\seen"),
      tamanho: b.meta.tamanho ?? b.fonte.length,
      texto: a.texto,
      anexos: a.anexos,
    };
  });
}

export async function baixarAnexo(
  cfg: ConfigImap,
  uid: number,
  indice: number,
): Promise<{ nome: string; tipo: string; conteudo: Buffer } | null> {
  if (!uidValido(uid) || !Number.isInteger(indice) || indice < 0) return null;
  return executar(cfg, async (s) => {
    const b = await buscarFonte(s, uid);
    return b ? extrairAnexo(b.fonte, indice) : null;
  });
}

/** Conecta + LOGIN + LOGOUT. Nunca lança: devolve o código nosso e a frase nossa. */
export async function testarImap(
  cfg: ConfigImap,
): Promise<{ ok: boolean; codigo?: string; texto?: string }> {
  try {
    await executar(cfg, async () => undefined);
    return { ok: true };
  } catch (e) {
    const erro = e instanceof ErroImap ? e : CONEXAO();
    return { ok: false, codigo: erro.codigo, texto: erro.message };
  }
}
