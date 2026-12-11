/**
 * TRANSPORTE DO E-MAIL DO PEDIDO (F10e-3, spec §5): uma interface, três implementações.
 *   captura — guarda a mensagem em memória (testes);   arquivo — grava `.eml` numa pasta local (ensaio, PADRÃO);
 *   smtp    — fala SMTP de verdade (nodemailer).
 *
 * ── A GUARDA (Onda 1-C; F10e-3 §7 P-1/P-2/P-3) ───────────────────────────────────────────────────────────────────────
 *  O modo `smtp` só vale com `PEDIDO_EMAIL_TRANSPORTE=smtp` (interruptor explícito; o padrão é `arquivo`). A guarda olha o
 *  DESTINO FINAL, não o nome: o host configurado pelo usuário é resolvido por DNS AQUI, no servidor; qualquer endereço
 *  resolvido em rede interna (loopback, privada, link-local, CGNAT, multicast, reservada, IPv6 equivalentes, mapeados e o
 *  próprio IP do servidor) = recusa; e a conexão é feita AO IP resolvido (a MESMA resolução que foi checada: nenhuma segunda
 *  consulta entre checar e conectar = sem DNS rebinding), com o nome original só como SNI/verificação do certificado.
 *  Portas: só 25/465/587/2525. Em tenant `*_ensaio` (ou schema desconhecido: falha FECHADA) o desvio `PEDIDO_EMAIL_DESVIO` é
 *  OBRIGATÓRIO: TODO destinatário (Para e Cco) é trocado por ele e o corpo diz quem seriam os reais; sem desvio = 503.
 *  Exceção de TESTE (`PEDIDO_EMAIL_MODO_TESTE=1`, ignorada com NODE_ENV=production): a caixa SMTP falsa local (loopback).
 *
 * ── TLS ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
 *  `rejectUnauthorized: true`, TLS >= 1.2, sem recuo para inseguro (o V1 desligava a verificação). 465 = TLS direto;
 *  demais portas = STARTTLS obrigatório — exceto em máquina local sem TLS configurado (o servidor falso dos testes).
 *
 * ── Desfecho (D-ENV-06: UMA tentativa, sem reenvio automático) ───────────────────────────────────────────────────────
 *  aceito   — o servidor aceitou a mensagem para TODOS os destinatários «Para»;
 *  recusado — certeza de que NADA saiu (falha antes do DATA, ou resposta de rejeição);
 *  incerto  — a conexão caiu/esgotou DEPOIS do DATA, ou erro que não sabemos classificar: o REP confere e decide.
 *  O texto do servidor NUNCA vai ao registro: só um código nosso e uma frase nossa (nenhuma senha/host/usuário).
 */
import { promises as dnsP } from "dns";
import { mkdir, readFile, writeFile } from "fs/promises";
import { createRequire } from "module";
import net from "net";
import os from "os";
import path from "path";
import nodemailer from "nodemailer";
import { ErroPedido } from "../pedido.tipos";

/* =================================== tipos =================================== */

export interface ConfigSmtp {
  host: string;
  porta: number;
  usuario: string;
  senha: string;
  /** endereço de quem envia (`par_email`) */
  remetente: string;
  /** 465 ou `par_emailssl`: TLS direto */
  tlsDireto: boolean;
  /** `par_emailtls`: exige STARTTLS mesmo em máquina local */
  exigeStarttls: boolean;
}

export interface MensagemEmail {
  /** `"Nome" <endereço>` */
  de: string;
  remetente: string;
  para: string[];
  cco: string[];
  assunto: string;
  texto: string;
  anexo: { nome: string; conteudo: Buffer };
  messageId: string;
  conferencia: string;
}

export type DesfechoDoEnvio =
  | {
      estado: "aceito";
      provedorId: string;
      /** I-2 (a): aceito PARCIAL — o aviso NOMEIA o(s) endereço(s) que o servidor recusou */
      avisos?: { codigo: string; mensagem: string }[];
      /** I-f: só quem o servidor ACEITOU (parcial); ausente = todos os «Para» */
      aceitos?: string[];
    }
  | { estado: "recusado"; codigo: string; texto: string }
  | { estado: "incerto"; codigo: string; texto: string };

export type ModoDoTransporte = "captura" | "arquivo" | "smtp";

/* ============================ configuração / guarda ============================ */

const TEMPO_TOTAL_PADRAO_MS = 45_000;
/** Só os testes BAIXAM o teto total (`PEDIDO_EMAIL_TEMPO_TOTAL_MS`), nunca o sobem. */
const tempoTotalMs = (): number => {
  const n = Number.parseInt(
    process.env["PEDIDO_EMAIL_TEMPO_TOTAL_MS"] ?? "",
    10,
  );
  return Number.isFinite(n) && n > 0
    ? Math.min(n, TEMPO_TOTAL_PADRAO_MS)
    : TEMPO_TOTAL_PADRAO_MS;
};
const DESLIGADO = (motivo: string): ErroPedido =>
  new ErroPedido(
    "EMAIL_DESLIGADO_NO_ENSAIO",
    `O envio de e-mail está desligado neste ambiente (${motivo}). Nada foi enviado nem registrado.`,
    503,
  );

/**
 * `schema` = o tenant do token. Fora de um tenant de ENSAIO (`*_ensaio`), só o modo `smtp` é aceito: `arquivo`/`captura`
 * SIMULAM o envio (declaram «aceito» sem e-mail real) e não podem valer onde pedido é de verdade — falha FECHADA (503).
 */
export function modoDoTransporte(schema: string | undefined): ModoDoTransporte {
  const v = (process.env["PEDIDO_EMAIL_TRANSPORTE"] ?? "arquivo")
    .trim()
    .toLowerCase();
  if (v !== "captura" && v !== "arquivo" && v !== "smtp") {
    throw DESLIGADO("modo de transporte desconhecido");
  }
  if (
    v !== "smtp" &&
    !(typeof schema === "string" && /_ensaio$/.test(schema))
  ) {
    throw DESLIGADO("o modo de simulação só vale em ambiente de ensaio");
  }
  return v;
}

/**
 * N-2: a marca do envio simulado fica GRAVADA no `env_provedor_id` (sem DDL): `simulado:<modo>`. Quem lê o envio depois
 * (listar, replay, mensagens) deriva `simulado`/`modo` dela, nunca do modo ATUAL do servidor.
 */
export const PROVEDOR_SIMULADO = "simulado:";

/** Os modos `captura`/`arquivo` não enviam nada: a resposta e a tela precisam dizer «simulado». */
export const ehSimulado = (modo: string): boolean => modo !== "smtp";

/**
 * A REGRA do aceite (decisão do Hamilton, I-2 (a), 23/11/2026): com PARTE dos «Para» aceitos, o envio vale como `aceito`
 * (a indústria recebeu) e a resposta leva o aviso `DESTINATARIO_RECUSADO`, que NOMEIA o(s) endereço(s) recusado(s). Se
 * NENHUM foi aceito, é `recusado`. Para mudar a regra troque SÓ esta função. Devolve `null` quando todos foram aceitos.
 */
export function desfechoDosDestinatarios(
  esperados: string[],
  aceitos: string[],
  provedorId = "",
): DesfechoDoEnvio | null {
  const ok = new Set(aceitos.map((a) => a.toLowerCase()));
  const faltou = esperados.filter((p) => !ok.has(p.toLowerCase()));
  if (faltou.length === 0) return null;
  if (faltou.length === esperados.length) {
    return recusado(
      "EMAIL_DESTINATARIO",
      "O servidor de e-mail recusou o endereço de destino da indústria. Confira o e-mail e tente de novo.",
    );
  }
  return {
    estado: "aceito",
    provedorId,
    aceitos: esperados.filter((p) => ok.has(p.toLowerCase())),
    avisos: [avisoDosRecusados(faltou)],
  };
}

/** O aviso do aceite parcial (também derivado do banco no histórico, no preparo e no replay): NOMEIA quem não recebeu. */
export function avisoDosRecusados(faltou: string[]): {
  codigo: string;
  mensagem: string;
} {
  return {
    codigo: "DESTINATARIO_RECUSADO",
    mensagem: `O pedido foi enviado, mas o servidor de e-mail recusou ${faltou.length === 1 ? "este endereço" : "estes endereços"}: ${faltou.join(", ")}. ${faltou.length === 1 ? "Essa pessoa não recebeu" : "Essas pessoas não receberam"} o pedido; confira o cadastro ou avise por outro meio.`,
  };
}

const LOCAIS = new Set(["127.0.0.1", "::1", "localhost"]);
export const ehHostLocal = (host: string): boolean =>
  LOCAIS.has(host.trim().toLowerCase());

/** Modo de TESTE explícito: libera SÓ a caixa SMTP falsa em loopback. Nunca vale com NODE_ENV=production. */
export const modoTeste = (): boolean =>
  process.env["PEDIDO_EMAIL_MODO_TESTE"] === "1" &&
  process.env["NODE_ENV"] !== "production";

/** P-3: só estas portas de submissão (a exceção de teste é a porta efêmera do falso, em loopback). */
export const PORTAS_PERMITIDAS = new Set([25, 465, 587, 2525]);

/** P-3: faixas que NUNCA são destino de e-mail do usuário. */
// duas listas: a regra de IPv4 mapeado (::ffff:0:0/96) casaria TODO IPv4 se estivesse na mesma lista
const NEGADAS = new net.BlockList();
const NEGADAS6 = new net.BlockList();
for (const [r, n] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // link-local (inclui metadados de nuvem)
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reservada + broadcast
] as [string, number][])
  NEGADAS.addSubnet(r, n, "ipv4");
for (const [r, n] of [
  ["::", 96], // não especificado, ::1, compatível com IPv4
  ["::ffff:0:0", 96], // IPv4 mapeado (nunca é o jeito certo de falar com um servidor de e-mail)
  ["64:ff9b::", 96], // NAT64
  ["2002::", 16], // 6to4
  ["2001:db8::", 32],
  ["fc00::", 7], // ULA
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as [string, number][])
  NEGADAS6.addSubnet(r, n, "ipv6");

const ipsDoServidor = (): Set<string> => {
  const s = new Set<string>();
  for (const l of Object.values(os.networkInterfaces()))
    for (const a of l ?? []) s.add(a.address.split("%")[0]!.toLowerCase());
  return s;
};

// só os dois endereços EXATOS da caixa local (127.0.0.2 etc. continuam negados)
const ehLoopback = (ip: string): boolean => ip === "127.0.0.1" || ip === "::1";

/** P-3: `null` = pode; senão o motivo (só para teste/diagnóstico, nunca vai ao usuário). */
export function motivoDoIpNegado(ip: string): string | null {
  const v = net.isIP(ip);
  if (v === 0) return "não é um endereço IP";
  if (modoTeste() && ehLoopback(ip)) return null;
  if ((v === 4 ? NEGADAS : NEGADAS6).check(ip, v === 4 ? "ipv4" : "ipv6"))
    return "rede interna ou reservada";
  if (ipsDoServidor().has(ip.toLowerCase())) return "o próprio servidor";
  return null;
}

export type ResolvedorDns = (host: string) => Promise<string[]>;
const PRAZO_DNS_MS = 5_000;
const resolvedorPadrao: ResolvedorDns = async (host) =>
  (await dnsP.lookup(host, { all: true, verbatim: true })).map(
    (a) => a.address,
  );
let resolvedor: ResolvedorDns = resolvedorPadrao;
/** Só para testes: troca a função que resolve DNS (`null` volta à padrão). */
export const definirResolvedorDns = (r: ResolvedorDns | null): void => {
  resolvedor = r ?? resolvedorPadrao;
};

/** O destino JÁ resolvido e checado: a conexão vai ao `ip`; `nome` (se houver) é só SNI/certificado. */
export interface DestinoSmtp {
  ip: string;
  nome: string | null;
  /** caixa de teste em loopback (só com o modo de teste). Só a caixa LITERAL (`nome` nulo) dispensa o desvio */
  local: boolean;
}

/** P-2/P-3: resolve UMA vez, checa TODOS os endereços e devolve o que será conectado. */
export async function resolverDestino(
  host: string | null,
  porta: number,
): Promise<DestinoSmtp> {
  const h = (host ?? "").trim().toLowerCase();
  if (h === "")
    throw DESLIGADO("o servidor de e-mail do usuário não está configurado");
  let ips: string[];
  if (net.isIP(h) !== 0) ips = [h];
  else if (LOCAIS.has(h))
    ips = modoTeste() ? [h === "::1" ? h : "127.0.0.1"] : [];
  else if (/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(h)) {
    try {
      ips = await Promise.race([
        resolvedor(h),
        new Promise<string[]>((_, no) =>
          setTimeout(() => no(new Error("dns")), PRAZO_DNS_MS).unref(),
        ),
      ]);
    } catch {
      throw DESLIGADO("não foi possível localizar o servidor de e-mail");
    }
  } else ips = [];
  if (ips.length === 0)
    throw DESLIGADO(
      "o servidor de e-mail do usuário não é um destino permitido",
    );
  if (ips.some((ip) => motivoDoIpNegado(ip) !== null))
    throw DESLIGADO("o servidor de e-mail do usuário está em rede interna");
  const ip = ips.find((x) => net.isIPv4(x)) ?? ips[0]!;
  const local = modoTeste() && ehLoopback(ip);
  if (!local && !PORTAS_PERMITIDAS.has(porta))
    throw DESLIGADO("porta de e-mail não permitida");
  return { ip, nome: net.isIP(h) !== 0 || LOCAIS.has(h) ? null : h, local };
}

const ehEnsaio = (schema: string | undefined): boolean =>
  !(typeof schema === "string" && !/_ensaio$/.test(schema));

const desvio = (): string | null => {
  const d = (process.env["PEDIDO_EMAIL_DESVIO"] ?? "").trim();
  return d === "" ? null : d;
};
const ENDERECO_SIMPLES = /^[^\s,;<>"()]+@[^\s,;<>"()]+\.[^\s,;<>"()]+$/;

/**
 * A guarda do modo `smtp` (ver o cabeçalho): resolve e checa o destino FINAL e, em ensaio, exige o desvio. Chamada ANTES de
 * reservar o envio e de novo ao conectar (a conexão usa o destino devolvido AQUI, sem resolver outra vez).
 * Em `captura`/`arquivo` não há conexão, então não há o que guardar (`null`).
 */
export async function exigirDestinoPermitido(
  modo: ModoDoTransporte,
  host: string | null,
  porta: number,
  schema?: string,
  /** «Testar conexão» não leva destinatário: não precisa do desvio */
  exigeDesvio = true,
): Promise<DestinoSmtp | null> {
  if (modo !== "smtp") return null;
  const destino = await resolverDestino(host, porta);
  const d = desvio();
  if (d !== null && !ENDERECO_SIMPLES.test(d))
    throw DESLIGADO("o endereço de desvio configurado é inválido");
  if (
    exigeDesvio &&
    ehEnsaio(schema) &&
    d === null &&
    !(destino.local && destino.nome === null)
  )
    throw DESLIGADO("em ensaio o desvio de destinatários é obrigatório");
  return destino;
}

/** pasta dos `.eml` do modo `arquivo` (padrão `backend/tmp/emails`) */
const pastaDeEmails = (): string =>
  process.env["PEDIDO_EMAIL_PASTA"]?.trim() ||
  path.resolve(__dirname, "../../../../tmp/emails");

/* ================================ modo captura ================================ */

/** teto do modo captura (memória do processo): os mais antigos saem */
const TETO_CAPTURADOS = 200;
export const capturados: MensagemEmail[] = [];
export const limparCapturados = (): void => {
  capturados.length = 0;
};

/* ============================ classificação do erro ============================ */

const recusado = (codigo: string, texto: string): DesfechoDoEnvio => ({
  estado: "recusado",
  codigo,
  texto,
});
const incerto = (codigo: string, texto: string): DesfechoDoEnvio => ({
  estado: "incerto",
  codigo,
  texto,
});

/**
 * Erro do nodemailer -> desfecho NOSSO. Nunca devolve a mensagem do servidor/biblioteca (pode citar host, usuário, endereço).
 * Só é «recusado» quando se SABE que nada saiu; o resto é «incerto» (ninguém afirma o que não sabe).
 */
export function classificarErro(
  e: unknown,
  fase: FaseDoEnvio = { data: false },
): DesfechoDoEnvio {
  const x = e as {
    code?: string;
    command?: string;
    responseCode?: number;
    message?: string;
  };
  const code = x?.code ?? "";
  const msg = x?.message ?? "";
  if (code === "EAUTH") {
    return recusado(
      "EMAIL_AUTH",
      "O servidor de e-mail recusou o usuário ou a senha. Confira em Parâmetros.",
    );
  }
  if (code === "EENVELOPE") {
    return recusado(
      "EMAIL_DESTINATARIO",
      "O servidor de e-mail recusou o endereço de destino. Confira o e-mail da indústria.",
    );
  }
  if (
    code === "ETLS" ||
    /certificate|self[- ]signed|CERT_|ERR_TLS|SSL routines|wrong version number/i.test(
      msg + code,
    )
  ) {
    return recusado(
      "EMAIL_TLS",
      "O certificado do servidor de e-mail é inválido ou a conexão segura foi recusada. Nada foi enviado.",
    );
  }
  if (fase.data) {
    // o comando DATA já foi enviado: a mensagem pode ter chegado. Só uma RESPOSTA de rejeição prova que não.
    if (typeof x.responseCode === "number" && x.responseCode >= 400) {
      return recusado(
        "EMAIL_RECUSADO_PELO_SERVIDOR",
        "O servidor de e-mail recusou a mensagem. Nada foi enviado.",
      );
    }
    return incerto(
      "EMAIL_SEM_CONFIRMACAO",
      "A conexão com o servidor de e-mail caiu ou demorou depois do envio da mensagem: não dá para saber se saiu.",
    );
  }
  // antes do DATA nenhuma mensagem foi transmitida: certeza de que nada saiu
  return recusado(
    "EMAIL_CONEXAO",
    "Não foi possível falar com o servidor de e-mail. Nada foi enviado.",
  );
}

/**
 * Em que ponto a conversa SMTP estava quando falhou. O `command` do erro do nodemailer fica em `CONN` mesmo depois do DATA
 * (medido), então a fase é lida do log da biblioteca: o logger abaixo guarda DOIS fatos (o cliente mandou `MAIL FROM` /
 * `DATA`) e descarta o resto — inclusive a linha `AUTH PLAIN <base64 da senha>`, que NUNCA pode ir para log nenhum.
 * Com PIPELINING (RFC 2920) o nodemailer manda `MAIL FROM`, `RCPT TO` e `DATA` na MESMA leva, sem esperar as respostas:
 * `data` significa «o comando DATA saiu» (o corpo pode ter seguido), nunca «o servidor aceitou o envelope».
 */
export interface FaseDoEnvio {
  /** o cliente já mandou `MAIL FROM` (a conversa passou da conexão/saudação/autenticação) */
  mail?: boolean;
  data: boolean;
}
function logDaFase(fase: FaseDoEnvio): Record<string, unknown> {
  const nada = (): void => undefined;
  return {
    level: nada,
    trace: nada,
    info: nada,
    warn: nada,
    error: nada,
    fatal: nada,
    debug: (d: { tnx?: string } | undefined, m: unknown) => {
      if (d?.tnx !== "client" || typeof m !== "string") return;
      if (m === "DATA") fase.data = true;
      else if (m.startsWith("MAIL FROM")) fase.mail = true;
    },
  };
}

/* ================================ implementações ================================ */

function opcoesDoSmtp(
  cfg: ConfigSmtp,
  fase: FaseDoEnvio,
  destino: DestinoSmtp,
): Record<string, unknown> {
  const local = destino.local;
  const ms = Number.parseInt(process.env["PEDIDO_EMAIL_TIMEOUT_MS"] ?? "", 10);
  const socket = Number.isFinite(ms) && ms > 0 ? ms : 40_000;
  const tls: Record<string, unknown> = {
    rejectUnauthorized: true,
    minVersion: "TLSv1.2",
  };
  // P-2: o certificado é conferido contra o NOME configurado (SNI), mesmo conectando ao IP já checado
  if (destino.nome !== null) tls["servername"] = destino.nome;
  // Confiança EXTRA (nunca menos): CA da caixa de teste local. Só vale em máquina local.
  const ca = (process.env["PEDIDO_EMAIL_TLS_CA"] ?? "").trim();
  if (local && ca !== "") tls["ca"] = ca;
  return {
    host: destino.ip, // P-2: o IP que a guarda resolveu e checou — nunca o nome (sem 2ª resolução)
    port: cfg.porta,
    secure: cfg.tlsDireto,
    requireTLS: !cfg.tlsDireto && (!local || cfg.exigeStarttls),
    auth: { user: cfg.usuario, pass: cfg.senha },
    tls,
    connectionTimeout: Math.min(socket, 15_000),
    greetingTimeout: Math.min(socket, 15_000),
    socketTimeout: socket,
    debug: true,
    // estourou o prazo (ou abortou): destrói o socket na hora, sem despedida (QUIT) nem espera
    socketCloseTimeout: 0,
    logger: logDaFase(fase),
    // sem pool, sem nova tentativa: UMA tentativa (D-ENV-06)
  };
}

/**
 * Prazo total de uma operação SMTP. Estourou = ABORTA DE VERDADE (`AbortController` → o nodemailer 10 fecha e destrói o
 * socket; sem isso o `sendMail` seguia em segundo plano e ENTREGAVA depois de o desfecho já ter sido «recusado»).
 */
function comPrazo<T>(
  fazer: (sinal: AbortSignal) => Promise<T>,
  ms: number,
  aoEstourar: () => void,
): Promise<T> {
  const ac = new AbortController();
  const timer = setTimeout(() => {
    aoEstourar();
    ac.abort();
  }, ms);
  return fazer(ac.signal).finally(() => clearTimeout(timer));
}

const nomeSeguro = (s: string): string => s.replace(/[\r\n"<>]/g, " ");

function paraNodemailer(
  m: MensagemEmail,
  prefixo: string,
): Record<string, unknown> {
  return {
    from: m.de,
    to: m.para,
    bcc: m.cco,
    subject: `${prefixo}${m.assunto}`,
    text: m.texto,
    messageId: m.messageId,
    headers: { "X-RepOne-Conferencia": m.conferencia },
    attachments: [
      {
        filename: nomeSeguro(m.anexo.nome),
        content: m.anexo.conteudo,
        contentType: "application/pdf",
      },
    ],
  };
}

export async function enviarMensagem(
  modo: ModoDoTransporte,
  cfg: ConfigSmtp,
  m: MensagemEmail,
  schema?: string,
): Promise<DesfechoDoEnvio> {
  if (modo === "captura") {
    capturados.push(m);
    if (capturados.length > TETO_CAPTURADOS) capturados.shift();
    return { estado: "aceito", provedorId: PROVEDOR_SIMULADO + "captura" };
  }
  if (modo === "arquivo") {
    const t = nodemailer.createTransport({
      streamTransport: true,
      buffer: true,
      newline: "unix",
    });
    const info = await t.sendMail(paraNodemailer(m, "") as never);
    const pasta = pastaDeEmails();
    await mkdir(pasta, { recursive: true });
    const nome = m.messageId.replace(/[^A-Za-z0-9@._-]+/g, "_");
    await writeFile(
      path.join(pasta, `${nome}.eml`),
      (info as unknown as { message: Buffer }).message,
    );
    return { estado: "aceito", provedorId: PROVEDOR_SIMULADO + "arquivo" };
  }

  // ---- smtp: a guarda vem ANTES de qualquer conexão
  const destino = (await exigirDestinoPermitido(
    modo,
    cfg.host,
    cfg.porta,
    schema,
  ))!;
  const d = desvio();
  const opcoes = paraNodemailer(m, d ? "[ENSAIO] " : "");
  if (d) {
    // P-1: TODOS os destinatários (Para, Cco) viram o desvio; o corpo diz quem seriam os reais
    opcoes["to"] = [d];
    opcoes["bcc"] = [];
    opcoes["text"] =
      `[ENSAIO] Desviado. Destinatários reais: Para: ${m.para.join(", ") || "—"}; Cco: ${m.cco.join(", ") || "—"}.

${m.texto}`;
    opcoes["envelope"] = { from: m.remetente, to: [d] };
  }
  const fase: FaseDoEnvio = { data: false };
  const t = nodemailer.createTransport(
    opcoesDoSmtp(cfg, fase, destino) as never,
  );
  // a fase no INSTANTE do estouro: é ela (não a de depois) que diz se a conversa já tinha chegado ao MAIL FROM
  let estourou: { mail: boolean; data: boolean } | null = null;
  try {
    const info = (await comPrazo(
      (signal) => t.sendMail({ ...opcoes, signal } as never),
      tempoTotalMs(),
      () => {
        estourou = { mail: fase.mail === true, data: fase.data };
      },
    )) as unknown as {
      accepted?: (string | { address: string })[];
      messageId?: string;
    };
    const aceitos = (info.accepted ?? []).map((a) =>
      typeof a === "string" ? a : a.address,
    );
    const provedorId = String(info.messageId ?? m.messageId).slice(0, 250);
    return (
      desfechoDosDestinatarios(d ? [d] : m.para, aceitos, provedorId) ?? {
        estado: "aceito",
        provedorId,
      }
    );
  } catch (e) {
    const est = estourou as { mail: boolean; data: boolean } | null;
    if (est) {
      // «recusado» só com PROVA de que nada saiu: o prazo estourou ANTES do MAIL FROM (ainda conectando, na saudação
      // ou na autenticação) e o socket foi destruído (abort) — nenhum comando seguinte é enviado. Dali em diante: incerto.
      return est.mail || est.data
        ? incerto(
            "EMAIL_TEMPO_ESGOTADO",
            "O servidor de e-mail não respondeu a tempo: não dá para saber se a mensagem saiu.",
          )
        : recusado(
            "EMAIL_CONEXAO",
            "O servidor de e-mail não respondeu a tempo. A conexão foi encerrada e nada foi enviado.",
          );
    }
    return classificarErro(e, fase);
  } finally {
    t.close();
  }
}

/** A classe de conexão SMTP do nodemailer (a mesma que o `verify()` usa), para poder DESTRUIR o socket no estouro do prazo. */
interface ConexaoSmtp {
  once(ev: string, fn: (e?: unknown) => void): void;
  connect(cb: (e?: unknown) => void): void;
  login(auth: { user: string; pass: string }, cb: (e?: unknown) => void): void;
  allowsAuth: boolean;
  quit(): void;
  close(): void;
}
const NovaConexaoSmtp = createRequire(__filename)(
  "nodemailer/lib/smtp-connection",
) as new (o: Record<string, unknown>) => ConexaoSmtp;

/** Conexão + TLS + autenticação, com prazo total; estourou = `close()` (socketCloseTimeout 0 = destrói o socket) e `TEMPO_ESGOTADO`. */
function verificarConexao(
  opcoes: Record<string, unknown>,
  auth: { user: string; pass: string },
  ms: number,
): Promise<boolean> {
  return new Promise<boolean>((ok, falha) => {
    const c = new NovaConexaoSmtp(opcoes);
    let fim = false;
    const terminar = (e?: unknown, autenticou = false): void => {
      if (fim) return;
      fim = true;
      clearTimeout(timer);
      if (e === undefined) {
        c.quit();
        ok(autenticou);
      } else {
        c.close();
        falha(e);
      }
    };
    const timer = setTimeout(() => terminar({ code: "TEMPO_ESGOTADO" }), ms);
    c.once("error", (e) => terminar(e ?? new Error("erro")));
    c.once("end", () => terminar(new Error("Connection closed")));
    c.connect((e) => {
      if (e) return terminar(e);
      // R-5: sem AUTH anunciado NÃO houve conferência de credencial (estado distinto, nunca «ok» de senha)
      if (!c.allowsAuth) return terminar(undefined, false);
      c.login(auth, (e2) => (e2 ? terminar(e2) : terminar(undefined, true)));
    });
  });
}

/** «Testar conexão»: conexão + TLS + autenticação, sem mensagem. Fora do modo `smtp` não testa nada: `simulado`. */
export async function testarConexao(
  modo: ModoDoTransporte,
  cfg: ConfigSmtp,
  schema?: string,
): Promise<{
  ok: boolean;
  codigo?: string;
  texto?: string;
  modo: string;
  simulado?: true;
  /** R-5: `true` só quando o servidor ANUNCIOU AUTH e aceitou a credencial; `false` = conectou mas a senha NÃO foi conferida */
  autenticou?: boolean;
}> {
  if (modo !== "smtp")
    return { ok: true, simulado: true, modo, autenticou: false };
  let destino: DestinoSmtp;
  try {
    destino = (await exigirDestinoPermitido(
      modo,
      cfg.host,
      cfg.porta,
      schema,
      false,
    ))!;
  } catch (e) {
    if (e instanceof ErroPedido) throw e;
    throw DESLIGADO("o servidor de e-mail não pôde ser verificado");
  }
  try {
    const autenticou = await verificarConexao(
      opcoesDoSmtp(cfg, { data: false }, destino),
      { user: cfg.usuario, pass: cfg.senha },
      tempoTotalMs(),
    );
    return autenticou
      ? { ok: true, modo, autenticou: true }
      : {
          ok: true,
          modo,
          autenticou: false,
          texto:
            "A conexão funcionou, mas o servidor de e-mail não pediu senha: a sua senha NÃO foi conferida.",
        };
  } catch (e) {
    const c =
      (e as { code?: string })?.code === "TEMPO_ESGOTADO"
        ? recusado(
            "EMAIL_CONEXAO",
            "O servidor de e-mail não respondeu a tempo.",
          )
        : classificarErro(e);
    return {
      ok: false,
      codigo: (c as { codigo: string }).codigo,
      texto: (c as { texto: string }).texto,
      modo,
    };
  }
}

/** Só para testes: o `.eml` gravado pelo modo `arquivo`. */
export async function lerEml(messageId: string): Promise<string> {
  const nome = messageId.replace(/[^A-Za-z0-9@._-]+/g, "_");
  return readFile(path.join(pastaDeEmails(), `${nome}.eml`), "utf8");
}
