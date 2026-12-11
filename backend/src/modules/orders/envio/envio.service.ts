/**
 * ENVIO DO PEDIDO À INDÚSTRIA (F10e-3, spec §4 e §5): e-mail pelo SERVIDOR, com reserva antes e desfecho depois.
 *
 * ── O ciclo de um envio por e-mail (spec §4.3) ───────────────────────────────────────────────────────────────────────
 *  T1 (uma transação curta): escopo K3 + trava do cabeçalho, chave de idempotência (replay devolve o envio que já
 *     existe), versão (If-Match), PDF e hashes do GRAVADO, `INSERT pedido_envio (enviando)`. COMMIT. Nenhuma conexão de
 *     e-mail com transação aberta.
 *  ENVIO (fora de transação): UMA tentativa, no máximo 45 s. Sem nova tentativa automática (D-ENV-06).
 *  T2: aceito  -> UPDATE do envio para `aceito` ANTES de `registrarMudancaDeEstado` (o `SET CONSTRAINTS ALL IMMEDIATE` do
 *                 `fecharEResponder` dispara os dois gatilhos diferidos: o envio já tem de estar aceito e a transmissão
 *                 inserida, com `trn_envio_id` e o MESMO hash do envio — nunca recalculado);
 *      recusado/incerto -> só o desfecho do envio (nenhuma transmissão).
 *     T2 que falha: 3 tentativas em processo; esgotadas, a linha fica `enviando` e vale `incerto` pela idade (2 min).
 *
 * «E-mail pelo sistema» nunca é anotado sem e-mail real: o banco recusa (gatilhos da F10e-2 + o CHECK do ATIVAR).
 * Lei VENDAS: nada aqui lê ou escreve percentual do REP; a mensagem sai só da fotografia do documento.
 */
import { createHash, randomUUID } from "crypto";
import type { Request } from "express";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../../shared/scope";
import {
  abrirPedido,
  autorDe,
  erroCanalReservado,
  registrarMudancaDeEstado,
  type Autor,
} from "../pedido.ciclo";
import * as repo from "../pedido.repositorio";
import type { Cx, Linha } from "../pedido.repositorio";
import {
  emTransacao,
  exigirPedidoVisivel,
  exigirTenantDeEscrita,
  exigirTenantDeLeituraV2,
  fecharEResponder,
  traduzirErroPg,
  validarChave,
  validarChaveEVersao,
} from "../pedido.service";
import {
  ErroPedido,
  type Idempotencia,
  type PedidoGravado,
} from "../pedido.tipos";
import { validarTransmissao } from "../pedido.regras";
import { lerDadosDoDocumento } from "../documento/documento.leitor";
import { canonico, montarDocumento } from "../documento/documento.fotografia";
import {
  resolverFormato,
  type FormatoDocumento,
} from "../documento/documento.formato";
import {
  nomeDoArquivo,
  pdfDoPedido,
  type DocumentoDoPedido,
} from "../documento/documento.service";
import { comVagaDeDocumento } from "../documento/documento.semaforo";
import { db } from "../../../shared/db";
import { decifrarSenha } from "./envio.cofre";
import {
  montarAssunto,
  montarCorpo,
  montarCorpoCopiaCliente,
} from "./envio.mensagem";
import * as erepo from "./envio.repositorio";
import {
  ehSimulado,
  enviarMensagem,
  PROVEDOR_SIMULADO,
  exigirDestinoPermitido,
  modoDoTransporte,
  testarConexao,
  type ConfigSmtp,
  type DesfechoDoEnvio,
  avisoDosRecusados,
  type MensagemEmail,
  type ModoDoTransporte,
} from "./envio.transporte";

/** Soma máxima dos anexos de um e-mail (RN-ENV-P8): acima disto, 422 `ANEXO_GRANDE` (nunca corte silencioso). */
export const LIMITE_ANEXO_BYTES = 5 * 1024 * 1024;
/** O teto vale sempre; só os testes o BAIXAM (`PEDIDO_EMAIL_ANEXO_MAX_BYTES`), nunca o sobem. */
function limiteDoAnexo(): number {
  const n = Number.parseInt(
    process.env["PEDIDO_EMAIL_ANEXO_MAX_BYTES"] ?? "",
    10,
  );
  return Number.isFinite(n) && n > 0
    ? Math.min(n, LIMITE_ANEXO_BYTES)
    : LIMITE_ANEXO_BYTES;
}
/**
 * P-3: «Testar conexão» abre uma conexão e tenta login com a senha do usuário: sem teto vira martelo de senha/varredura.
 * Janela deslizante em MEMÓRIA do processo (cada decisão é síncrona = atômica no Node). Com várias instâncias do servidor o
 * teto efetivo é por instância (sem DDL não há onde gravar a contagem; o limite de 60/h dos envios usa o banco).
 * O teto vale sempre; só os testes o BAIXAM (`PEDIDO_EMAIL_TESTAR_LIMITE`), nunca o sobem.
 */
export const LIMITE_TESTES = 5;
export const JANELA_TESTES_MS = 10 * 60_000;
const testesFeitos = new Map<string, number[]>();
export const esquecerTestes = (): void => testesFeitos.clear();
export function reservarTeste(schema: string, userId: number): void {
  const n = Number.parseInt(
    process.env["PEDIDO_EMAIL_TESTAR_LIMITE"] ?? "",
    10,
  );
  const teto =
    Number.isFinite(n) && n > 0 ? Math.min(n, LIMITE_TESTES) : LIMITE_TESTES;
  const chave = `${schema}:${userId}`;
  const agora = Date.now();
  const recentes = (testesFeitos.get(chave) ?? []).filter(
    (t) => agora - t < JANELA_TESTES_MS,
  );
  if (recentes.length >= teto) {
    testesFeitos.set(chave, recentes);
    throw new ErroPedido(
      "LIMITE_DE_TESTES",
      "Muitos testes de conexão em pouco tempo. Aguarde alguns minutos e tente de novo.",
      429,
    );
  }
  recentes.push(agora);
  testesFeitos.set(chave, recentes);
}

/** Proteção da reputação do domínio do REP (spec §5.6) [proposta; PENDENTE de aprovação do Hamilton]. */
export const LIMITE_EMAILS_POR_HORA = 60;
/** O teto vale sempre; só os testes o BAIXAM (`PEDIDO_EMAIL_LIMITE_HORA`), nunca o sobem. */
function limiteDaHora(): number {
  const n = Number.parseInt(process.env["PEDIDO_EMAIL_LIMITE_HORA"] ?? "", 10);
  return Number.isFinite(n) && n > 0
    ? Math.min(n, LIMITE_EMAILS_POR_HORA)
    : LIMITE_EMAILS_POR_HORA;
}
const MAX_DESTINATARIOS = 10;
const TENTATIVAS_T2 = 3;
const ESPERA_T2_MS = 200;

/* =================================== tipos =================================== */

export interface EnvioDto {
  id: string;
  meio: string;
  finalidade: string;
  /** `enviando` há mais de 2 min aparece como `incerto` (quem lê enxerga o abandono). */
  estado: string;
  para: string[];
  cco: string[];
  remetente: string | null;
  conferencia: string;
  por: string;
  canal: string | null;
  /** só em envio por e-mail ACEITO: `smtp` (de verdade) ou `captura`/`arquivo` (SIMULADO, lido do `env_provedor_id` gravado) */
  modo?: string;
  /** `true` = o envio foi SIMULADO: nenhum e-mail saiu de verdade */
  simulado?: boolean;
  aceito_por: string | null;
  /** I-f: só em envio ACEITO PARCIAL: os endereços que o servidor de e-mail recusou (derivado de `env_para − trn_destinatarios`) */
  recusados?: string[];
  /** I-f: quem de fato recebeu (aceito): `trn_destinatarios` do registro de transmissão */
  entregues?: string[];
  /** ressalva 5: aceite por «Confirmei: saiu» — os destinatários NÃO foram conferidos */
  destinatarios_nao_conferidos?: true;
  erro: { codigo: string; texto: string } | null;
  criado_em: string;
  desfecho_em: string | null;
  /** o servidor devolveu o envio que já existia para esta chave (nada foi enviado de novo) */
  replay?: true;
}

export interface ResultadoDoEnvio {
  envio: EnvioDto;
  pedido?: PedidoGravado;
  /** como o servidor «enviou»: `smtp` = e-mail de verdade; `arquivo`/`captura` = SIMULADO (nada saiu da máquina) */
  modo?: string;
  /** `true` fora do `smtp`: a tela deve dizer «simulado — nada foi enviado», nunca «enviado» */
  simulado?: boolean;
  /** avisos do documento (ex.: `SITUACAO_NAO_E_VENDA`: cotação/portal/excluído PODEM ir, com aviso — D-ENV-09) */
  avisos?: { codigo: string; mensagem: string }[];
  /** Raspa R2: o desfecho da CÓPIA AO CLIENTE (e-mail separado, só depois de a indústria aceitar). Ausente = não foi pedida. */
  copia_cliente?: CopiaAoCliente;
}

/**
 * A cópia ao cliente é OUTRO e-mail, com desfecho PRÓPRIO: nunca transmite, nunca entra em `pedido_transmissao`, e a falha
 * dela NÃO desfaz o envio à indústria (que já está aceito e registrado). `nao_enviada` = nem tentou (a razão vai no texto).
 */
export interface CopiaAoCliente {
  estado: "aceito" | "recusado" | "incerto" | "nao_enviada";
  /** o endereço do cliente pedido pelo REP (em ensaio o servidor desvia a entrega real; este campo é o pedido) */
  para: string;
  /** `pedido_envio.env_id` da cópia (finalidade `cliente`); ausente quando nem chegou a reservar */
  envio_id?: string;
  codigo?: string;
  texto?: string;
  /** o e-mail da cópia foi SIMULADO (nada saiu de verdade) */
  simulado?: boolean;
  /** o servidor devolveu a cópia que já existia para esta chave */
  replay?: true;
}

export interface EntradaDoEmail {
  para?: unknown;
  copia_para_mim?: unknown;
  assunto?: unknown;
  mensagem?: unknown;
  conferencia?: unknown;
  /** Raspa R2: «Enviar cópia ao cliente» — `true` liga; qualquer outra coisa além de ausente/`false` é 400. DESLIGADA por padrão. */
  copia_cliente?: unknown;
  /** Raspa R2: o endereço do cliente SÓ para este envio (editável na tela); ausente = o do cadastro (`cli_email`, senão `cli_emailnfe`) */
  copia_cliente_para?: unknown;
}

/* ================================ apresentação ================================ */

/** Linha de `pedido_envio` -> o que o cliente vê. Nunca segredo, host nem usuário do servidor de e-mail. */
export function paraDto(l: Linha & { canal?: string | null }): EnvioDto {
  const abandonado = String(l.abandonado) === "true";
  const estado = abandonado ? "incerto" : l.env_estado!;
  const marca = marcaDoProvedor(l.env_provedor_id);
  return {
    id: l.id!,
    meio: l.env_meio!,
    finalidade: l.env_finalidade!,
    estado,
    para: arrayDe(l.env_para),
    cco: arrayDe(l.env_cco),
    remetente: l.env_remetente ?? null,
    conferencia: (l.env_hash_documento ?? "").slice(0, 8).toUpperCase(),
    por: l.env_user_nome ?? "",
    canal: l.canal ?? null,
    ...(marca.simulado ? { modo: marca.modo, simulado: true } : {}),
    ...(() => {
      const { naoConferidos, ...resto } = entregaDoEnvio(l, estado);
      return naoConferidos
        ? { ...resto, destinatarios_nao_conferidos: true as const }
        : resto;
    })(),
    aceito_por: l.env_aceito_por ?? null,
    erro: abandonado
      ? {
          codigo: "EMAIL_SEM_DESFECHO",
          texto:
            "O envio ficou sem resposta registrada: confira a cópia na sua caixa e diga se o e-mail saiu.",
        }
      : l.env_erro_codigo
        ? { codigo: l.env_erro_codigo, texto: l.env_erro_texto ?? "" }
        : null,
    criado_em: l.criado_em!,
    desfecho_em: l.desfecho_em ?? null,
  };
}

/** I-f: quem recebeu e quem foi recusado, derivados do banco SEM coluna nova: `env_para − trn_destinatarios` do envio aceito. */
export function entregaDoEnvio(
  l: Linha,
  estado: string,
): {
  entregues?: string[];
  recusados?: string[];
  naoConferidos?: true;
} {
  if (estado !== "aceito") return {};
  const naoConferidos = String(l.nao_conferidos) === "true";
  if (naoConferidos) {
    const base = entregaDoEnvio({ ...l, nao_conferidos: "false" }, estado);
    return { ...base, naoConferidos: true };
  }
  const entregues = arrayDe(l.entregues);
  if (entregues.length === 0) return {};
  const ok = new Set(entregues.map((e) => e.toLowerCase()));
  const recusados = arrayDe(l.env_para).filter((e) => !ok.has(e.toLowerCase()));
  return recusados.length > 0 ? { entregues, recusados } : { entregues };
}

/** N-2: `env_provedor_id = 'simulado:<modo>'` marca o envio simulado; qualquer outro valor (Message-ID) é e-mail de verdade. */
export function marcaDoProvedor(v: unknown): {
  simulado: boolean;
  modo: string | undefined;
} {
  const t = typeof v === "string" ? v : "";
  return t.startsWith(PROVEDOR_SIMULADO)
    ? { simulado: true, modo: t.slice(PROVEDOR_SIMULADO.length) }
    : { simulado: false, modo: undefined };
}

/**
 * R-3: o que mudou entre a entrada do hash GRAVADA no envio e a de agora é SÓ cadastro (quem emite, indústria, cliente,
 * cobrança, transportadora, logotipos)? As partes DO PEDIDO (título, número, metadados, colunas, itens, totais, observação,
 * seções) precisam estar idênticas. O `resumo` (cabeçalho da página 2) fica de fora: leva o NOME do cliente.
 */
export function soOCadastroMudou(
  gravada: Record<string, unknown>,
  agora: { fotografia: unknown; formato: unknown; imagens: unknown },
): boolean {
  const g = (gravada["fotografia"] ?? {}) as Record<string, unknown>;
  const a = agora.fotografia as Record<string, unknown>;
  const DO_PEDIDO = [
    "titulo",
    "numero",
    "meta",
    "colunas",
    "grupos",
    "totais",
    "observacao",
    "observacao_titulo",
    "secoes",
  ];
  return (
    canonico(agora.formato) === canonico(gravada["formato"] ?? null) &&
    DO_PEDIDO.every((c) => canonico(g[c] ?? null) === canonico(a[c] ?? null))
  );
}

/** `pg` devolve `text[]` como array, mas a camada de linhas tipa tudo como texto: aceita os dois. */
function arrayDe(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string" && v.startsWith("{")) {
    return v
      .slice(1, -1)
      .split(",")
      .map((s) => s.replace(/^"|"$/g, ""))
      .filter((s) => s !== "");
  }
  return [];
}

/* ================================== entrada =================================== */

const EMAIL = /^[^@\s,;<>"()[\]\\]+@[^@\s,;<>"()[\]\\]+\.[^@\s,;<>"()[\]\\]+$/;

/** Endereço com acento/não-ASCII (IDN): o servidor pode aceitar em punycode e entregar, mas não conseguimos conferir. Recusado na ENTRADA. */
const NAO_ASCII = /[^\x21-\x7e]/;
const enderecoComAcento = (campo: string): ErroPedido =>
  new ErroPedido(
    "ENDERECO_NAO_ASCII",
    "Há um endereço de e-mail com acento ou caractere especial (ex.: «indústria»). Use o endereço sem acentos, como ele aparece no cabeçalho do e-mail da indústria.",
    422,
    {
      campos: [
        { campo, mensagem: "Endereço de e-mail só com letras sem acento." },
      ],
    },
  );

const entradaInvalida = (campo: string, mensagem: string): ErroPedido =>
  new ErroPedido("ENTRADA_INVALIDA", mensagem, 400, {
    campos: [{ campo, mensagem }],
  });

/** Lista de e-mails: minúsculas, sem repetição, formato conferido. `null` = não veio. */
function listaDeEmails(v: unknown, campo: string): string[] | null {
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v) || v.length > MAX_DESTINATARIOS) {
    throw entradaInvalida(
      campo,
      `Informe até ${MAX_DESTINATARIOS} endereços de e-mail.`,
    );
  }
  const out: string[] = [];
  for (const x of v) {
    const e = typeof x === "string" ? x.trim().toLowerCase() : "";
    if (e !== "" && NAO_ASCII.test(e)) throw enderecoComAcento(campo);
    if (e === "" || e.length > 254 || !EMAIL.test(e)) {
      throw entradaInvalida(campo, "Há um endereço de e-mail inválido.");
    }
    if (!out.includes(e)) out.push(e);
  }
  return out;
}

/** O campo `e-mail` do cadastro da indústria pode trazer mais de um endereço. */
export function enderecosDoCadastro(t: string | null): string[] {
  if (t === null) return [];
  return t
    .split(/[;,\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s !== "" && !NAO_ASCII.test(s) && EMAIL.test(s));
}

/**
 * Raspa R2 — o endereço do cliente para a cópia: `cli_email`, senão `cli_emailnfe` (V1 `SendEmailDialog.tsx:109`:
 * `cli_email || cli_emailnfe`). Um endereço só (o primeiro válido do campo); o cadastro pode trazer vários.
 */
export function enderecoDoClienteParaCopia(
  cli:
    | { cli_email?: string | null; cli_emailnfe?: string | null }
    | null
    | undefined,
): string | null {
  return (
    enderecosDoCadastro(cli?.cli_email ?? null)[0] ??
    enderecosDoCadastro(cli?.cli_emailnfe ?? null)[0] ??
    null
  );
}

/**
 * A chave de idempotência da cópia deriva da chave do envio à indústria (determinística): repetir o POST com a mesma chave
 * não manda a cópia de novo, e a cópia nunca disputa a chave com o envio principal (`ux_pedido_envio_chave`).
 */
export function chaveDaCopia(chaveDoEnvio: string): string {
  const h = createHash("sha1")
    .update(`copia-cliente:${chaveDoEnvio}`)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function textoOpcional(
  v: unknown,
  campo: string,
  max: number,
  umaLinha: boolean,
): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") throw entradaInvalida(campo, "Informe um texto.");
  const t = v.trim();
  if (t === "") return null;
  if (t.length > max) {
    throw entradaInvalida(campo, `Aceita no máximo ${max} caracteres.`);
  }
  if (umaLinha && /[\r\n]/.test(t)) {
    throw entradaInvalida(campo, "Deve caber em uma linha.");
  }
  return t;
}

function conferenciaDoCorpo(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !/^[0-9a-fA-F]{8}$/.test(v.trim())) {
    throw entradaInvalida(
      "conferencia",
      "O código de conferência deve ter 8 letras/dígitos (o do rodapé do PDF).",
    );
  }
  return v.trim().toUpperCase();
}

/* ================================ configuração ================================ */

/** Tira a configuração SMTP do usuário do TOKEN. Sem ela (ou sem senha) = 422 `REMETENTE_NAO_CONFIGURADO`. */
async function configDoUsuario(
  cx: Cx,
  userId: number,
  schema: string | undefined,
): Promise<{ cfg: ConfigSmtp; nomeDe: string }> {
  const p = await erepo.lerSmtpDoUsuario(cx, userId);
  const faltando = (): ErroPedido =>
    new ErroPedido(
      "REMETENTE_NAO_CONFIGURADO",
      "Seu e-mail de envio não está configurado. Preencha servidor, porta, usuário e senha em Parâmetros.",
      422,
    );
  const server = (p?.server ?? "").trim();
  const email = (p?.email ?? p?.usuario ?? "").trim().toLowerCase();
  const porta = Number.parseInt(p?.porta ?? "", 10);
  if (
    !p ||
    server === "" ||
    !EMAIL.test(email) ||
    !Number.isInteger(porta) ||
    porta <= 0 ||
    porta > 65535 ||
    p.cifra === null
  ) {
    throw faltando();
  }
  const senha = decifrarSenha(p.cifra, userId, schema); // 503 sem chave do cofre; nunca texto plano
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
    nomeDe: "",
  };
}

const nomeNoCabecalho = (s: string): string =>
  s.replace(/[\r\n"<>]/g, " ").trim();

/* ============================= enviar por e-mail ============================== */

interface Reserva {
  tipo: "novo";
  envioId: string;
  cfg: ConfigSmtp;
  mensagem: MensagemEmail;
  modo: ModoDoTransporte;
  hashConteudo: string;
  conferencia: string;
  para: string[];
  versao: number;
  avisos: { codigo: string; mensagem: string }[];
  /** Raspa R2: o plano da cópia ao cliente (só quando o REP a pediu) */
  copia?: PlanoDaCopia;
}

/** Tudo o que a cópia precisa, montado na T1 (onde o documento existe) e usado DEPOIS de a indústria aceitar. */
interface PlanoDaCopia {
  para: string;
  chave: string;
  /** o cliente já é destinatário do e-mail da indústria: a cópia seria o mesmo e-mail duas vezes */
  dispensada: boolean;
  mensagem: MensagemEmail;
  dominio: string;
  userNome: string;
  versaoPedido: number;
  hashConteudo: string;
  hashDocumento: string;
  fotografia: unknown;
}

/**
 * `POST …/envios`: reserva, envia e registra. Devolve o DESFECHO (aceito/recusado/incerto) como resultado normal; só
 * entrada, escopo, versão e regra viram erro (4xx).
 */
export async function enviarPorEmail(
  req: Request,
  chave: { pedido: string; industria: number | string },
  versao: number | string | null | undefined,
  entrada: EntradaDoEmail,
  idem: Idempotencia | undefined,
): Promise<ResultadoDoEnvio> {
  try {
    return await enviarPorEmailInterno(req, chave, versao, entrada, idem);
  } catch (e) {
    // ressalva 7: o 2º envio do MESMO pedido (outra janela) espera a trava do pedido enquanto o 1º gera o PDF; estourou o
    // `lock_timeout` = o pedido já está sendo enviado: o código honesto é ENVIO_EM_ANDAMENTO, não «já está sendo gravado»
    if (e instanceof ErroPedido && e.codigo === "CRIACAO_EM_ANDAMENTO") {
      throw new ErroPedido(
        "ENVIO_EM_ANDAMENTO",
        "Este pedido já está sendo enviado à indústria (em outra janela ou por outra pessoa). Aguarde o resultado antes de tentar de novo; nada foi enviado por esta tela.",
        409,
      );
    }
    throw e;
  }
}

async function enviarPorEmailInterno(
  req: Request,
  chave: { pedido: string; industria: number | string },
  versao: number | string | null | undefined,
  entrada: EntradaDoEmail,
  idem: Idempotencia | undefined,
): Promise<ResultadoDoEnvio> {
  const user = exigirTenantDeEscrita(req);
  if (idem === undefined) {
    throw new ErroPedido(
      "CHAVE_OBRIGATORIA",
      "Falta a chave de envio. Recarregue a janela e envie de novo.",
      400,
    );
  }
  const k = validarChaveEVersao(chave, versao);
  const para = listaDeEmails(entrada.para, "para");
  const assunto = textoOpcional(entrada.assunto, "assunto", 200, true);
  const mensagemLivre = textoOpcional(
    entrada.mensagem,
    "mensagem",
    5000,
    false,
  );
  const conferenciaVista = conferenciaDoCorpo(entrada.conferencia);
  const copiaParaMim = entrada.copia_para_mim !== false; // padrão LIGADO (D-ENV-05)
  // Raspa R2: a cópia ao cliente é DESLIGADA por padrão (decisão do V2; no V1 vinha marcada e misturava cliente e indústria
  // no mesmo `to[]`). Valor que não é booleano é erro de entrada, nunca «ligado por engano».
  if (
    entrada.copia_cliente !== undefined &&
    entrada.copia_cliente !== null &&
    typeof entrada.copia_cliente !== "boolean"
  ) {
    throw entradaInvalida("copia_cliente", "Informe sim ou não.");
  }
  const pedeCopia = entrada.copia_cliente === true;
  const copiaParaInformada = pedeCopia
    ? (listaDeEmails(
        entrada.copia_cliente_para === undefined ||
          entrada.copia_cliente_para === null ||
          entrada.copia_cliente_para === ""
          ? null
          : [entrada.copia_cliente_para],
        "copia_cliente_para",
      )?.[0] ?? null)
    : null;
  const formato = resolverFormato(req.query as Record<string, unknown>); // 400 antes de abrir transação
  const modo = modoDoTransporte(req.user?.schema); // 503 antes de reservar qualquer coisa

  const t1 = await emTransacao(
    req,
    async (cx): Promise<ResultadoDoEnvio | Reserva> => {
      await repo.travarChaveDeEnvio(cx, user.userId, idem.chave);
      const existente = await erepo.lerEnvioPorChave(
        cx,
        user.userId,
        idem.chave,
      );
      if (existente) {
        const dto = paraDto(existente);
        const mesmo =
          existente.env_pedido === k.pedido &&
          Number.parseInt(existente.industria!, 10) === k.industria &&
          (para === null ||
            [...dto.para].sort().join(",") === [...para].sort().join(","));
        if (!mesmo) {
          throw new ErroPedido(
            "CHAVE_REUTILIZADA",
            "Esta chave de envio já foi usada em outra operação, com outros dados.",
            422,
          );
        }
        const copiaJa = await erepo.lerEnvioPorChave(
          cx,
          user.userId,
          chaveDaCopia(idem.chave),
        );
        return comModo({
          envio: { ...dto, replay: true },
          ...(copiaJa ? { copia_cliente: copiaDoEnvio(copiaJa) } : {}),
        });
      }

      const atual = await abrirPedido(
        req,
        cx,
        user,
        k.pedido,
        k.industria,
        k.versaoEsperada,
      );
      await erepo.marcarAbandonados(cx, k.pedido, k.industria);
      if (await repo.envioEmCurso(cx, k.pedido, k.industria)) {
        throw new ErroPedido(
          "ENVIO_EM_ANDAMENTO",
          "Este pedido já está sendo enviado à indústria. Aguarde o resultado antes de tentar de novo.",
          409,
        );
      }
      // remetente = o usuário do TOKEN (D-ENV-04); a guarda de destino vem antes de reservar
      const { cfg, nomeDe } = await configDoUsuario(
        cx,
        user.userId,
        req.user?.schema,
      );
      await exigirDestinoPermitido(modo, cfg.host, cfg.porta, req.user?.schema);

      const destinatarios =
        para ??
        enderecosDoCadastro(await erepo.emailDaIndustria(cx, k.industria));
      if (destinatarios.length === 0) {
        throw new ErroPedido(
          "INDUSTRIA_SEM_EMAIL",
          "A indústria não tem e-mail no cadastro. Informe um endereço para este envio ou complete o cadastro.",
          422,
        );
      }

      // documento do GRAVADO, na mesma transação; o PDF sai ANTES do INSERT (para o hash ser o do PDF que vai)
      const dados = await lerDadosDoDocumento(cx, k.pedido, k.industria);
      const doc: DocumentoDoPedido = {
        montado: montarDocumento(dados, formato.formato),
        dados,
        formato,
        versao: k.versaoEsperada,
        geradoEm: new Date(),
      };
      const pdf = await comVagaDeDocumento(() => pdfDoPedido(doc));
      if (pdf.length > limiteDoAnexo()) {
        throw new ErroPedido(
          "ANEXO_GRANDE",
          "O PDF do pedido passa de 5 MB e não pode ir por e-mail. Nada foi enviado.",
          422,
        );
      }
      const conferencia = doc.montado.conferencia;
      if (conferenciaVista !== null && conferenciaVista !== conferencia) {
        throw new ErroPedido(
          "CONFERENCIA_DIFERENTE",
          `O PDF que você viu (conferência ${conferenciaVista}) não é o conteúdo atual do pedido (${conferencia}). Confira o PDF de novo.`,
          409,
        );
      }

      const autor = await autorDe(cx, user, "janela");
      const hashConteudo = await repo.hashDoConteudo(cx, k.pedido, k.industria);
      const cco = copiaParaMim ? [cfg.remetente] : [];
      const envioId = randomUUID();
      const dominio = cfg.remetente.split("@")[1] ?? "repone.local";
      const nomeRep = nomeNoCabecalho(
        nomeDe || doc.montado.fotografia.rep.nome,
      );
      const mensagem: MensagemEmail = {
        de: nomeRep ? `"${nomeRep}" <${cfg.remetente}>` : cfg.remetente,
        remetente: cfg.remetente,
        para: destinatarios,
        cco,
        assunto: assunto ?? montarAssunto(doc),
        texto: mensagemLivre ?? montarCorpo(doc, autor.nome || "usuário"),
        anexo: { nome: nomeDoArquivo(doc), conteudo: pdf },
        messageId: `<${envioId}@${dominio}>`,
        conferencia,
      };
      // Raspa R2: o plano da cópia (outro e-mail, mesmo PDF). O endereço vem DESTE envio (editado na tela) ou do cadastro; sem
      // endereço nenhum é 422 ANTES de enviar qualquer coisa: o REP pediu a cópia e ela não tem para onde ir.
      let copia: PlanoDaCopia | undefined;
      if (pedeCopia) {
        const para1 =
          copiaParaInformada ?? enderecoDoClienteParaCopia(dados.cliente);
        if (para1 === null) {
          throw new ErroPedido(
            "CLIENTE_SEM_EMAIL",
            "O cliente não tem e-mail no cadastro. Informe um endereço para a cópia ou desligue «Enviar cópia ao cliente».",
            422,
            {
              campos: [
                {
                  campo: "copia_cliente_para",
                  mensagem: "Informe o e-mail do cliente.",
                },
              ],
            },
          );
        }
        copia = {
          para: para1,
          chave: chaveDaCopia(idem.chave),
          dispensada: destinatarios.some((d) => d.toLowerCase() === para1),
          mensagem: {
            ...mensagem,
            para: [para1],
            cco: [], // quem pediu «cópia para mim» já a recebe no e-mail da indústria
            assunto: `Cópia: ${montarAssunto(doc)}`.slice(0, 200),
            texto: montarCorpoCopiaCliente(doc, autor.nome || "usuário"),
          },
          dominio,
          userNome: autor.nome || String(user.userId),
          versaoPedido: Number.parseInt(atual.ped_versao!, 10),
          hashConteudo,
          hashDocumento: doc.montado.hashDocumento,
          fotografia: JSON.parse(
            canonico(doc.montado.entradaDoHash),
          ) as unknown,
        };
      }
      // a contagem e a reserva são UMA decisão: o lock por usuário (até o COMMIT) impede que dois envios em paralelo
      // contem 59 ao mesmo tempo e passem os dois do limite
      // I-a: a trava só envolve contagem + INSERT (o PDF já foi gerado ANTES): quem espera não passa do `lock_timeout`
      try {
        await erepo.travarLimiteDoUsuario(cx, user.userId);
      } catch (e) {
        if ((e as { code?: string })?.code === "55P03") {
          throw new ErroPedido(
            "LIMITE_EM_VERIFICACAO",
            "Há outros envios seus sendo conferidos neste instante. Aguarde alguns segundos e tente de novo; nada foi enviado.",
            429,
          );
        }
        throw e;
      }
      if ((await erepo.contarEnviosDaHora(cx, user.userId)) >= limiteDaHora()) {
        throw new ErroPedido(
          "LIMITE_DE_ENVIOS",
          `Limite de ${limiteDaHora()} e-mails de pedido por hora atingido. Tente mais tarde.`,
          429,
        );
      }

      const id = await erepo.inserirEnvio(cx, {
        userId: user.userId,
        userNome: autor.nome || String(user.userId),
        pedido: k.pedido,
        industria: k.industria,
        meio: "email",
        estado: "enviando",
        chave: idem.chave,
        versao: Number.parseInt(atual.ped_versao!, 10),
        hashConteudo,
        hashDocumento: doc.montado.hashDocumento,
        fotografia: JSON.parse(canonico(doc.montado.entradaDoHash)) as unknown,
        remetente: cfg.remetente,
        para: destinatarios,
        cco: cco.length > 0 ? cco : null,
        provedorId: ehSimulado(modo) ? PROVEDOR_SIMULADO + modo : null,
      });
      // o id gerado pelo banco manda; o Message-ID derivado dele (D-4.4: o mesmo envio tem a mesma identidade)
      mensagem.messageId = `<${id}@${dominio}>`;
      return {
        tipo: "novo",
        envioId: id,
        cfg,
        mensagem,
        modo,
        hashConteudo,
        conferencia,
        para: destinatarios,
        versao: k.versaoEsperada,
        avisos: doc.montado.avisos.map((a) => ({
          codigo: a.codigo,
          mensagem: a.mensagem,
        })),
        ...(copia ? { copia } : {}),
      };
    },
  );
  if (!("tipo" in t1)) return t1; // replay

  // ---- envio: fora de transação, UMA tentativa
  let desfecho: DesfechoDoEnvio;
  try {
    desfecho = await enviarMensagem(
      t1.modo,
      t1.cfg,
      t1.mensagem,
      req.user?.schema,
    );
  } catch (e) {
    if (e instanceof ErroPedido) {
      desfecho = {
        estado: "recusado",
        codigo: "EMAIL_BLOQUEADO",
        texto: e.message.slice(0, 300),
      };
    } else {
      console.error(
        `❌ [envio] falha inesperada no transporte (${(e as { code?: string })?.code ?? "sem código"})`,
      );
      desfecho = {
        estado: "incerto",
        codigo: "EMAIL_ERRO_DESCONHECIDO",
        texto:
          "O envio terminou de um jeito que não sabemos classificar: confira a cópia na sua caixa.",
      };
    }
  }
  // a senha não precisa mais ficar na memória — exceto se a cópia ao cliente ainda vai usá-la (a cópia a limpa ao terminar)
  const senhaDaCopia = t1.copia ? t1.cfg.senha : "";
  t1.cfg.senha = "";

  // ---- T2 (3 tentativas); esgotadas, o envio fica `enviando` e vale `incerto` pela idade
  let ultimoErro: unknown;
  for (let i = 0; i < TENTATIVAS_T2; i++) {
    try {
      const r = await fecharT2(req, user, k, t1, desfecho);
      // Raspa R2: SÓ DEPOIS de a indústria aceitar (já registrada) e NUNCA dentro da transação do envio principal
      const copia_cliente = await tratarCopia(
        req,
        user,
        k,
        t1,
        r,
        senhaDaCopia,
      );
      return comModo(
        {
          ...r,
          ...(copia_cliente ? { copia_cliente } : {}),
          avisos: [
            ...t1.avisos,
            ...(r.avisos ?? []),
            ...(r.pedido?.avisos ?? []),
          ],
        },
        t1.modo,
      );
    } catch (e) {
      ultimoErro = e;
      // erro de REGRA do T2 (não de infraestrutura) não melhora repetindo
      if (e instanceof ErroPedido && e.http < 500) break;
      await new Promise((r) => setTimeout(r, ESPERA_T2_MS));
    }
  }
  console.error(
    `❌ [envio] T2 não fechou (${t1.envioId}): ${ultimoErro instanceof Error ? ultimoErro.message.slice(0, 120) : "?"}`,
  );
  return comModo(
    {
      envio: {
        id: t1.envioId,
        meio: "email",
        finalidade: "industria",
        estado: "incerto",
        para: t1.para,
        cco: t1.mensagem.cco,
        remetente: t1.cfg.remetente,
        conferencia: t1.conferencia,
        por: "",
        canal: null,
        aceito_por: null,
        erro: {
          codigo: "EMAIL_REGISTRO_FALHOU",
          texto:
            desfecho.estado === "aceito"
              ? "O servidor de e-mail aceitou a mensagem, mas não conseguimos registrar o envio. Confira a cópia na sua caixa e use «Confirmei: saiu»."
              : "Não conseguimos registrar o desfecho do envio. Confira a cópia na sua caixa antes de enviar de novo.",
        },
        criado_em: "",
        desfecho_em: null,
      },
      avisos: t1.avisos,
      ...(t1.copia
        ? {
            copia_cliente: {
              estado: "nao_enviada" as const,
              para: t1.copia.para,
              codigo: "INDUSTRIA_NAO_ACEITOU",
              texto: TEXTO_SEM_ACEITE,
            },
          }
        : {}),
    },
    t1.modo,
  );
}

/**
 * Marca a resposta com o modo; fora do `smtp` acrescenta o aviso `ENVIO_SIMULADO` (nada foi enviado de verdade). O que vale é
 * o que está GRAVADO no envio (replay de um envio simulado continua simulado mesmo que o servidor já esteja em `smtp`);
 * `modoDaVez` só vale para o envio que acabou de ser feito agora (recusado/incerto não têm marca gravada).
 */
function comModo(
  r: ResultadoDoEnvio,
  modoDaVez?: ModoDoTransporte,
): ResultadoDoEnvio {
  const modo = r.envio.modo ?? modoDaVez;
  const simulado =
    r.envio.simulado === true || (modo !== undefined && ehSimulado(modo));
  // I-f: o aviso do aceite parcial vem do BANCO (vale também no replay), nunca só da memória do desfecho
  const deRecusados =
    r.envio.recusados && r.envio.recusados.length > 0
      ? [avisoDosRecusados(r.envio.recusados)]
      : [];
  r = {
    ...r,
    avisos: [
      ...(r.avisos ?? []).filter((a) => a.codigo !== "DESTINATARIO_RECUSADO"),
      ...deRecusados,
    ],
  };
  return {
    ...r,
    ...(modo !== undefined ? { modo } : {}),
    simulado,
    avisos: simulado
      ? [
          {
            codigo: "ENVIO_SIMULADO",
            mensagem:
              "SIMULADO: o servidor está em modo de teste e nenhum e-mail foi enviado de verdade.",
          },
          ...(r.avisos ?? []),
        ]
      : r.avisos,
  };
}

/** T2: grava o desfecho (e, se aceito, a transmissão) numa transação nova. */
async function fecharT2(
  req: Request,
  user: { userId: number; role: string | undefined },
  k: { pedido: string; industria: number; versaoEsperada: number },
  r: Reserva,
  d: DesfechoDoEnvio,
): Promise<ResultadoDoEnvio> {
  return emTransacao(req, async (cx) => {
    const versaoAtual = await erepo.travarCabecalho(cx, k.pedido, k.industria);
    if (versaoAtual === null) {
      throw new ErroPedido(
        "PEDIDO_NAO_ENCONTRADO",
        "Pedido não encontrado.",
        404,
      );
    }
    if (d.estado !== "aceito") {
      await erepo.gravarDesfecho(cx, r.envioId, "enviando", {
        estado: d.estado,
        codigo: d.codigo,
        texto: d.texto,
      });
      return { envio: await dtoDoEnvio(cx, r.envioId) };
    }
    // ordem da F10e-2 R.4: o UPDATE do envio vem ANTES da transmissão
    const gravou = await erepo.gravarDesfecho(cx, r.envioId, "enviando", {
      estado: "aceito",
      por: "provedor",
      provedorId: d.provedorId,
    });
    const aceitos = d.aceitos && d.aceitos.length > 0 ? d.aceitos : r.para;
    const recusados = r.para.filter(
      (e) => !aceitos.some((a) => a.toLowerCase() === e.toLowerCase()),
    );
    if (!gravou) {
      // já decidido por outra transação (ex.: abandono -> incerto): o e-mail saiu; quem confirma é o REP
      return { envio: await dtoDoEnvio(cx, r.envioId) };
    }
    const pedido = await registrarTransmissaoDoEnvio(cx, req, user, {
      pedido: k.pedido,
      industria: k.industria,
      versaoAtual,
      envioId: r.envioId,
      canal: "email_sistema",
      destinatarios: aceitos,
      diffExtra: recusados.length > 0 ? { recusados } : undefined,
      observacao: null,
      hash: r.hashConteudo,
      motivo: null,
      versaoDoConteudo: r.versao,
      conferencia: r.conferencia,
    });
    return {
      envio: await dtoDoEnvio(cx, r.envioId),
      pedido,
    };
  });
}

async function dtoDoEnvio(cx: Cx, id: string): Promise<EnvioDto> {
  const l = await erepo.lerEnvio(cx, id);
  if (!l)
    throw new ErroPedido("ENVIO_NAO_ENCONTRADO", "Envio não encontrado.", 404);
  return paraDto(l);
}

/**
 * A transmissão que nasce do envio (mesma transação do aceite): evento `transmitido` + detalhe com `trn_envio_id` e o hash
 * do ENVIO (nunca recalculado). Termina no `fecharEResponder` (SET CONSTRAINTS ALL IMMEDIATE + resposta do pedido).
 */
async function registrarTransmissaoDoEnvio(
  cx: Cx,
  req: Request,
  user: { userId: number; role: string | undefined },
  p: {
    pedido: string;
    industria: number;
    versaoAtual: number;
    envioId: string;
    canal: string;
    destinatarios: string[] | null;
    observacao: string | null;
    hash: string;
    motivo: string | null;
    versaoDoConteudo: number;
    conferencia: string;
    autor?: Autor;
    diffExtra?: Record<string, unknown>;
    /** o conteúdo atual NÃO é o que saiu: logo depois da transmissão, um `reaberto` mantém «precisa retransmitir» */
    continuaPedindoRetransmissao?: boolean;
  },
): Promise<PedidoGravado> {
  const atual = (await repo.lerCabecalho(cx, p.pedido, p.industria))!;
  const autor = p.autor ?? (await autorDe(cx, user, "janela"));
  const industriaInfo = await repo.lerIndustria(cx, p.industria);
  const avisos: PedidoGravado["avisos"] = [];
  if ((await repo.contarItens(cx, p.pedido, p.industria)) === 0) {
    avisos.push({
      codigo: "PEDIDO_SEM_ITENS",
      mensagem: "Este pedido não tem nenhum produto.",
    });
  }
  const hashAgora = await repo.hashDoConteudo(cx, p.pedido, p.industria);
  if (hashAgora !== p.hash) {
    avisos.push({
      codigo: "CONTEUDO_MUDOU_DURANTE_ENVIO",
      mensagem:
        "O pedido mudou enquanto o envio acontecia: o que foi enviado é o conteúdo de antes. Envie de novo se for preciso.",
    });
  }
  const { versaoNova } = await registrarMudancaDeEstado(cx, {
    pedido: p.pedido,
    industria: p.industria,
    atual,
    versaoEsperada: p.versaoAtual,
    tipo: "transmitido",
    colunas: [],
    autor,
    motivo: p.motivo,
    transmissao: {
      canal: p.canal,
      destinatarios: p.destinatarios,
      observacao: p.observacao,
      hash: p.hash,
      envioId: p.envioId,
    },
    diff: {
      canal: p.canal,
      destinatarios: p.destinatarios,
      observacao: p.observacao,
      versao_do_conteudo: p.versaoDoConteudo,
      situacao_no_envio: atual.ped_situacao,
      envio_id: p.envioId,
      conferencia: p.conferencia,
      ...(p.diffExtra ?? {}),
    },
  });
  if (p.continuaPedindoRetransmissao) {
    await registrarMudancaDeEstado(cx, {
      pedido: p.pedido,
      industria: p.industria,
      atual,
      versaoEsperada: versaoNova,
      tipo: "reaberto",
      colunas: [],
      autor,
      motivo:
        "A indústria recebeu a versão anterior do pedido (envio confirmado pelo usuário); a versão atual ainda precisa ser enviada.",
      diff: { origem: "confirmacao_de_versao_anterior", envio_id: p.envioId },
    });
    avisos.push({
      codigo: "PEDIDO_PRECISA_RETRANSMITIR",
      mensagem:
        "A indústria recebeu a versão anterior deste pedido. Envie a versão atual.",
    });
  }
  void req;
  return fecharEResponder(
    cx,
    p.pedido,
    p.industria,
    avisos,
    [],
    industriaInfo?.pedidoMinimo ?? null,
  );
}

/* ============================ confirmar o incerto ============================= */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `POST …/envios/:id/confirmar` — o REP conferiu a caixa: «Confirmei: saiu» (`saiu: true`, registra a transmissão ligada a
 * ESTE envio) ou «Não saiu» (`saiu: false`, envio recusado; a tela oferece nova tentativa com nova chave).
 */
export async function confirmarEnvio(
  req: Request,
  chave: { pedido: string; industria: number | string },
  envioId: string,
  versao: number | string | null | undefined,
  entrada: { saiu?: unknown; confirmoVersaoAnterior?: unknown },
): Promise<ResultadoDoEnvio> {
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  if (!UUID.test(envioId)) {
    throw entradaInvalida("id", "O identificador do envio está inválido.");
  }
  if (typeof entrada.saiu !== "boolean") {
    throw entradaInvalida(
      "saiu",
      "Diga se o e-mail saiu (true) ou não (false).",
    );
  }
  const saiu = entrada.saiu;
  const confirmoAnterior = entrada.confirmoVersaoAnterior === true;
  return emTransacao(req, async (cx) => {
    const atual = await abrirPedido(
      req,
      cx,
      user,
      k.pedido,
      k.industria,
      k.versaoEsperada,
    );
    await erepo.marcarAbandonados(cx, k.pedido, k.industria);
    const e = await erepo.lerEnvio(cx, envioId, true);
    if (
      !e ||
      e.env_pedido !== k.pedido ||
      Number.parseInt(e.industria!, 10) !== k.industria
    ) {
      throw new ErroPedido(
        "ENVIO_NAO_ENCONTRADO",
        "Envio não encontrado.",
        404,
      );
    }
    // Raspa R2: a cópia ao cliente NUNCA vira transmissão (o gatilho do banco só a exige da indústria): sem «Confirmei: saiu»
    if (e.env_finalidade === "cliente") {
      throw new ErroPedido(
        "ENVIO_DE_COPIA",
        "Este é o e-mail de cópia ao cliente: ele não conta como envio à indústria e não precisa de confirmação.",
        422,
      );
    }
    if (e.env_estado !== "incerto") {
      throw new ErroPedido(
        "ENVIO_NAO_ESTA_INCERTO",
        e.env_estado === "enviando"
          ? "Este envio ainda está em andamento. Aguarde o resultado."
          : "Este envio já tem desfecho definitivo; não há o que confirmar.",
        409,
      );
    }
    if (!saiu) {
      await erepo.gravarDesfecho(cx, envioId, "incerto", {
        estado: "recusado",
        codigo: "EMAIL_NAO_SAIU_CONFIRMADO",
        texto: "O usuário conferiu a caixa e confirmou que o e-mail não saiu.",
      });
      return { envio: await dtoDoEnvio(cx, envioId) };
    }
    // I-3: o e-mail incerto levou o conteúdo de ANTES. Se o pedido mudou depois, «saiu» marcaria como transmitido um
    // conteúdo que a indústria não recebeu: pede-se confirmação explícita e o pedido segue pedindo retransmissão.
    // «conteúdo» = o dinheiro/itens (hash do conteúdo) E o documento que a indústria leu (hash do documento, com o MESMO
    // formato do envio): editar só a observação, o nº na indústria ou a data também muda o que a indústria recebeu.
    const formatoDoEnvio = await erepo.lerFormatoDoEnvio(cx, envioId);
    const dadosAgora = await lerDadosDoDocumento(cx, k.pedido, k.industria);
    const montadoAgora =
      formatoDoEnvio === null
        ? null
        : montarDocumento(dadosAgora, formatoDoEnvio as FormatoDocumento);
    const documentoAgora = montadoAgora?.hashDocumento ?? null;
    const conteudoMudou =
      (await repo.hashDoConteudo(cx, k.pedido, k.industria)) !==
      e.env_hash_conteudo;
    const mudou =
      conteudoMudou ||
      documentoAgora === null ||
      documentoAgora !== e.env_hash_documento;
    if (mudou && !confirmoAnterior) {
      // R-3: «só o cadastro mudou» (o pedido em si é o mesmo) não é «o pedido mudou»: a mensagem diz o que de fato mudou
      const gravada = await erepo.lerEntradaDoEnvio(cx, envioId);
      const soCadastro =
        !conteudoMudou &&
        montadoAgora !== null &&
        gravada !== null &&
        soOCadastroMudou(gravada, montadoAgora.entradaDoHash);
      throw new ErroPedido(
        "CONTEUDO_MUDOU",
        soCadastro
          ? "O cadastro (cliente, indústria ou transportadora) mudou depois deste envio, mas o pedido em si é o mesmo; a indústria recebeu o documento com os dados antigos do cadastro. Para anotar que o envio saiu, confirme de novo; o pedido continuará pedindo o envio com o cadastro atual."
          : "O pedido mudou depois deste envio; a indústria recebeu a versão anterior. Para anotar que a versão anterior saiu, confirme de novo; o pedido continuará pedindo o envio da versão atual.",
        409,
      );
    }
    await erepo.gravarDesfecho(cx, envioId, "incerto", {
      estado: "aceito",
      por: "usuario",
      provedorId: null,
    });
    const pedido = await registrarTransmissaoDoEnvio(cx, req, user, {
      pedido: k.pedido,
      industria: k.industria,
      versaoAtual: Number.parseInt(atual.ped_versao!, 10),
      envioId,
      canal: "email_sistema",
      destinatarios: arrayDe(e.env_para),
      observacao: null,
      hash: e.env_hash_conteudo!,
      motivo: "confirmado pelo usuário",
      diffExtra: { destinatarios_nao_conferidos: true },
      versaoDoConteudo: Number.parseInt(e.versao!, 10),
      conferencia: (e.env_hash_documento ?? "").slice(0, 8).toUpperCase(),
      continuaPedindoRetransmissao: mudou,
    });
    return { envio: await dtoDoEnvio(cx, envioId), pedido };
  });
}

/* ============================ cópia ao cliente (Raspa R2) ============================ */

const TEXTO_SEM_ACEITE =
  "A cópia ao cliente só sai depois de a indústria aceitar o pedido. Como o envio à indústria não ficou aceito, nada foi enviado ao cliente.";

/** Linha de `pedido_envio` (finalidade `cliente`) -> o desfecho da cópia que a tela mostra. */
function copiaDoEnvio(l: Linha): CopiaAoCliente {
  const abandonado = String(l.abandonado) === "true";
  const estado = (abandonado ? "incerto" : l.env_estado) as
    "aceito" | "recusado" | "incerto" | "enviando";
  const marca = marcaDoProvedor(l.env_provedor_id);
  return {
    estado: estado === "enviando" ? "incerto" : estado,
    para: arrayDe(l.env_para)[0] ?? "",
    envio_id: l.id!,
    ...(abandonado
      ? {
          codigo: "EMAIL_SEM_DESFECHO",
          texto:
            "A cópia ao cliente ficou sem resposta registrada: confira sua caixa de enviados.",
        }
      : l.env_erro_codigo
        ? { codigo: l.env_erro_codigo, texto: l.env_erro_texto ?? "" }
        : {}),
    ...(marca.simulado ? { simulado: true as const } : {}),
    replay: true,
  };
}

/**
 * Raspa R2 — a CÓPIA AO CLIENTE, depois do aceite da indústria. Três tempos, como o envio principal e pelo mesmo motivo
 * (nenhuma conexão de e-mail com transação aberta): reserva (`pedido_envio`, finalidade `cliente`, `enviando`) → envio →
 * desfecho. NUNCA lança: o que acontecer com a cópia é um desfecho a mostrar, não um erro do envio à indústria.
 * Não chama `registrarTransmissaoDoEnvio`: a cópia não é transmissão (o gatilho do banco só exige transmissão para
 * `finalidade = 'industria'`). Respeita o limite por hora (conta como e-mail), a chave idempotente derivada, o modo simulado
 * e as travas de destino/SSRF (`enviarMensagem` as aplica; em `*_ensaio` o desvio troca o destinatário real).
 */
async function tratarCopia(
  req: Request,
  user: { userId: number; role: string | undefined },
  k: { pedido: string; industria: number },
  t1: Reserva,
  r: ResultadoDoEnvio,
  senha: string,
): Promise<CopiaAoCliente | undefined> {
  const plano = t1.copia;
  if (!plano) return undefined;
  const nao = (codigo: string, texto: string): CopiaAoCliente => ({
    estado: "nao_enviada",
    para: plano.para,
    codigo,
    texto,
  });
  // a regra de ouro: só depois de a indústria ACEITAR (aceito e aceito em parte chegam aqui como `aceito`)
  if (r.envio.estado !== "aceito") {
    return nao("INDUSTRIA_NAO_ACEITOU", TEXTO_SEM_ACEITE);
  }
  if (plano.dispensada) {
    return nao(
      "CLIENTE_JA_E_DESTINATARIO",
      "O cliente já está entre os destinatários do e-mail da indústria; a cópia não foi enviada de novo.",
    );
  }
  try {
    const reserva = await emTransacao(
      req,
      async (cx): Promise<{ id: string } | { pronto: CopiaAoCliente }> => {
        await repo.travarChaveDeEnvio(cx, user.userId, plano.chave);
        const ja = await erepo.lerEnvioPorChave(cx, user.userId, plano.chave);
        if (ja) return { pronto: copiaDoEnvio(ja) };
        await erepo.travarLimiteDoUsuario(cx, user.userId);
        if (
          (await erepo.contarEnviosDaHora(cx, user.userId)) >= limiteDaHora()
        ) {
          return {
            pronto: nao(
              "LIMITE_DE_ENVIOS",
              `O envio à indústria foi feito, mas o limite de ${limiteDaHora()} e-mails de pedido por hora foi atingido: a cópia ao cliente não saiu. Envie a cópia mais tarde.`,
            ),
          };
        }
        const id = await erepo.inserirEnvio(cx, {
          userId: user.userId,
          userNome: plano.userNome,
          pedido: k.pedido,
          industria: k.industria,
          meio: "email",
          estado: "enviando",
          chave: plano.chave,
          versao: plano.versaoPedido,
          hashConteudo: plano.hashConteudo,
          hashDocumento: plano.hashDocumento,
          fotografia: plano.fotografia,
          remetente: t1.cfg.remetente,
          para: [plano.para],
          cco: null,
          provedorId: ehSimulado(t1.modo) ? PROVEDOR_SIMULADO + t1.modo : null,
          finalidade: "cliente",
        });
        return { id };
      },
    );
    if ("pronto" in reserva) return reserva.pronto;
    return await enviarEFecharCopia(req, t1, plano, reserva.id, senha);
  } catch (e) {
    const x = e as { code?: string };
    console.error(
      `❌ [envio] cópia ao cliente não saiu (${x.code ?? (e instanceof ErroPedido ? e.codigo : "sem código")})`,
    );
    return nao(
      e instanceof ErroPedido ? e.codigo : "COPIA_FALHOU",
      "O envio à indústria foi feito, mas a cópia ao cliente não pôde ser preparada. Nada foi enviado ao cliente; envie a cópia por conta própria se for preciso.",
    );
  }
}

/** O envio da cópia (fora de transação) e o desfecho gravado (3 tentativas, como a T2 do principal). */
async function enviarEFecharCopia(
  req: Request,
  t1: Reserva,
  plano: PlanoDaCopia,
  envioId: string,
  senha: string,
): Promise<CopiaAoCliente> {
  const base = {
    para: plano.para,
    envio_id: envioId,
    ...(ehSimulado(t1.modo) ? { simulado: true as const } : {}),
  };
  let d: DesfechoDoEnvio;
  const cfg: ConfigSmtp = { ...t1.cfg, senha };
  try {
    d = await enviarMensagem(
      t1.modo,
      cfg,
      { ...plano.mensagem, messageId: `<${envioId}@${plano.dominio}>` },
      req.user?.schema,
    );
  } catch (e) {
    d =
      e instanceof ErroPedido
        ? {
            estado: "recusado",
            codigo: "EMAIL_BLOQUEADO",
            texto: e.message.slice(0, 300),
          }
        : {
            estado: "incerto",
            codigo: "EMAIL_ERRO_DESCONHECIDO",
            texto:
              "O envio da cópia terminou de um jeito que não sabemos classificar: confira sua caixa de enviados.",
          };
  } finally {
    cfg.senha = "";
  }
  for (let i = 0; i < TENTATIVAS_T2; i++) {
    try {
      await emTransacao(req, async (cx) => {
        await erepo.gravarDesfecho(
          cx,
          envioId,
          "enviando",
          d.estado === "aceito"
            ? { estado: "aceito", por: "provedor", provedorId: d.provedorId }
            : { estado: d.estado, codigo: d.codigo, texto: d.texto },
        );
      });
      return d.estado === "aceito"
        ? { estado: "aceito", ...base }
        : { estado: d.estado, ...base, codigo: d.codigo, texto: d.texto };
    } catch (e) {
      if (e instanceof ErroPedido && e.http < 500) break;
      await new Promise((res) => setTimeout(res, ESPERA_T2_MS));
    }
  }
  return {
    estado: "incerto",
    ...base,
    codigo: "EMAIL_REGISTRO_FALHOU",
    texto:
      d.estado === "aceito"
        ? "O servidor de e-mail aceitou a cópia, mas não conseguimos registrar o desfecho. Confira sua caixa de enviados."
        : "Não conseguimos registrar o desfecho da cópia ao cliente. Confira sua caixa de enviados.",
  };
}

/* ========================= registrar envio por fora ========================== */

/**
 * `POST …/envios/registrar` — o REP mandou por fora (WhatsApp, portal, telefone, e-mail por fora, outro) e anota. Cria o
 * envio `registrado` (com a fotografia do que existia, D-ENV-07 (b)) e a transmissão ligada a ele, na mesma transação.
 * `email_sistema` é reservado (422 `CANAL_RESERVADO`). Se vier `conferencia` e o documento atual for outro, 409
 * `CONFERENCIA_DIFERENTE` — a menos que o REP explique na observação.
 */
export async function registrarEnvioManual(
  req: Request,
  chave: { pedido: string; industria: number | string },
  versao: number | string | null | undefined,
  entrada: unknown,
): Promise<ResultadoDoEnvio> {
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  const t = validarTransmissao(entrada);
  const motivo = textoOpcional(
    (entrada as Record<string, unknown>)["motivo"],
    "motivo",
    500,
    false,
  );
  const vista = conferenciaDoCorpo(
    (entrada as Record<string, unknown>)["conferencia"],
  );
  const formato = resolverFormato(req.query as Record<string, unknown>);
  return emTransacao(req, async (cx) => {
    const atual = await abrirPedido(
      req,
      cx,
      user,
      k.pedido,
      k.industria,
      k.versaoEsperada,
    );
    // depois do escopo/existência (404 idêntico para pedido alheio), antes de qualquer outra regra
    if (t.canal === "email_sistema") throw erroCanalReservado();
    const dados = await lerDadosDoDocumento(cx, k.pedido, k.industria);
    const montado = montarDocumento(dados, formato.formato);
    if (
      vista !== null &&
      vista !== montado.conferencia &&
      t.observacao === null
    ) {
      throw new ErroPedido(
        "CONFERENCIA_DIFERENTE",
        `O PDF que você enviou (conferência ${vista}) não é o conteúdo atual do pedido (${montado.conferencia}). Gere o PDF de novo, ou registre assim mesmo explicando na observação.`,
        409,
      );
    }
    const autor = await autorDe(cx, user, "janela");
    const hashConteudo = await repo.hashDoConteudo(cx, k.pedido, k.industria);
    const id = await erepo.inserirEnvio(cx, {
      userId: user.userId,
      userNome: autor.nome || String(user.userId),
      pedido: k.pedido,
      industria: k.industria,
      meio: t.canal === "whatsapp" ? "whatsapp" : "manual",
      estado: "registrado",
      chave: null,
      versao: Number.parseInt(atual.ped_versao!, 10),
      hashConteudo,
      hashDocumento: montado.hashDocumento,
      fotografia: JSON.parse(canonico(montado.entradaDoHash)) as unknown,
      remetente: null,
      para: t.destinatarios,
      cco: null,
    });
    const pedido = await registrarTransmissaoDoEnvio(cx, req, user, {
      pedido: k.pedido,
      industria: k.industria,
      versaoAtual: k.versaoEsperada,
      envioId: id,
      canal: t.canal,
      destinatarios: t.destinatarios,
      observacao: t.observacao,
      hash: hashConteudo,
      motivo,
      versaoDoConteudo: k.versaoEsperada,
      conferencia: montado.conferencia,
      autor,
      diffExtra: vista !== null ? { conferencia_informada: vista } : undefined,
    });
    return { envio: await dtoDoEnvio(cx, id), pedido };
  });
}

/* ================================== leitura =================================== */

/** `GET …/envios`: os envios do pedido (e as transmissões anotadas à mão). Só leitura; mesmo escopo do GET do pedido. */
export async function listarEnvios(
  req: Request,
  chave: { pedido: string; industria: number | string },
): Promise<{
  envios: EnvioDto[];
  manuais: {
    canal: string;
    destinatarios: string[];
    observacao: string | null;
    por: string;
    em: string;
  }[];
}> {
  const user = exigirTenantDeLeituraV2(req);
  const k = validarChave(chave);
  return emTransacao(req, async (cx) => {
    await cx.query("SET TRANSACTION READ ONLY");
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    await exigirPedidoVisivel(
      req,
      cx,
      escopo,
      user,
      k.pedido,
      k.industria,
      false,
    );
    const envios = (
      await erepo.listarEnviosDoPedido(cx, k.pedido, k.industria)
    ).map((l) => paraDto(l as Linha & { canal?: string | null }));
    const manuais = (
      await erepo.transmissoesManuais(cx, k.pedido, k.industria)
    ).map((l) => ({
      canal: l.canal!,
      destinatarios: arrayDe(l.destinatarios),
      observacao: l.observacao ?? null,
      por: l.por ?? "",
      em: l.em!,
    }));
    return { envios, manuais };
  });
}

/* ============================= testar a conexão ============================== */

/**
 * `POST /parametros/email/testar`: conexão + TLS + login com a configuração GRAVADA do usuário do token (nunca host/senha do
 * corpo: o V1 deixava o servidor falar com qualquer host). Não envia mensagem. Em `captura`/`arquivo` não conecta.
 */
export async function testarConexaoDoUsuario(
  req: Request,
): Promise<{ ok: boolean; codigo?: string; texto?: string; modo: string }> {
  const userId = Number(req.user?.userId);
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new ErroPedido("NAO_AUTENTICADO", "Faça login novamente.", 401);
  }
  const modo = modoDoTransporte(req.user?.schema);
  try {
    const cx = {
      query: (...a: unknown[]) =>
        (db(req).query as (...x: unknown[]) => unknown)(...a),
    } as unknown as Cx;
    const { cfg } = await configDoUsuario(cx, userId, req.user?.schema);
    try {
      if (modo === "smtp") reservarTeste(req.user?.schema ?? "", userId); // 429 antes de abrir qualquer conexão
      return await testarConexao(modo, cfg, req.user?.schema);
    } finally {
      cfg.senha = "";
    }
  } catch (e) {
    throw traduzirErroPg(e);
  }
}
