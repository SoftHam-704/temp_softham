import {
  type CopiaAoCliente,
  type CorpoEmailEnvio,
  type DocumentoParaEnvio,
  type ErroPedidoApi,
  type ResultadoDoEnvio,
} from "./api";

/* ============================================================
   ENVIAR O PEDIDO À INDÚSTRIA no FRONT (F10e-4, spec §2 e §7). Funções PURAS (sem React, sem rede): habilitação, chave de
   idempotência por INTENÇÃO e leitura do desfecho. O servidor é dono do documento, do PDF, dos textos (WhatsApp e e-mail), dos
   destinatários sugeridos, do remetente e dos avisos: aqui NÃO existe formatação de dinheiro nem montagem de mensagem — só se
   escolhe COMO mostrar o que ele devolveu. Nenhum toast que some sozinho para desfecho: o resultado fica no diálogo.
   O canal «e-mail pelo sistema» é só do servidor: este arquivo nunca o envia nem o oferece.
   ============================================================ */

export interface Habilitacao {
  ok: boolean;
  motivo?: string;
}

/**
 * «Enviar à indústria» vale em QUALQUER situação (cotação, portal e excluído avisam no diálogo, D-ENV-09). Só trava sem pedido
 * gravado ou com edição não gravada na janela: o PDF sai do que está GRAVADO.
 */
export function habilitacaoDoEnvio(o: { gravado: boolean; edicaoPendente: boolean }): Habilitacao {
  if (!o.gravado) return { ok: false, motivo: "Grave o pedido antes de enviar." };
  if (o.edicaoPendente)
    return { ok: false, motivo: "Grave antes de enviar: o PDF sai do que está gravado." };
  return { ok: true };
}

/** O caminho «Por e-mail» precisa de remetente configurado e de ao menos um destinatário. */
export function habilitacaoDoEmail(
  doc: Pick<DocumentoParaEnvio, "envio">,
  para: string[],
): Habilitacao {
  const e = doc.envio;
  if (!e.envio_disponivel)
    return { ok: false, motivo: "O envio por e-mail ainda não está disponível neste ambiente." };
  if (!e.remetente.configurado)
    return {
      ok: false,
      motivo: e.remetente.motivo ?? "Seu e-mail de envio não está configurado. Veja em Parâmetros.",
    };
  if (para.length === 0)
    return { ok: false, motivo: "Informe ao menos um e-mail de destino para a indústria." };
  return { ok: true };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAO_ASCII = /[^ -~]/;

/** «a@x.com; b@y.com» → lista limpa. */
export function separarEnderecos(texto: string): string[] {
  const out: string[] = [];
  for (const t of texto.split(/[;,\s]+/)) {
    const e = t.trim().toLowerCase();
    if (e && !out.includes(e)) out.push(e);
  }
  return out;
}

/** Confere a FORMA dos endereços (o servidor reconfere): vazio é válido (decide a habilitação). */
export function conferirEnderecos(lista: string[]): string | null {
  for (const e of lista) {
    if (NAO_ASCII.test(e)) return `«${e}» tem acento: use o endereço sem acentos.`;
    if (!EMAIL.test(e)) return `«${e}» não parece um e-mail.`;
  }
  if (lista.length > 10) return "Informe até 10 endereços.";
  return null;
}

/* ---- ressalva 2: a linha «Envio à indústria» busca o resumo SEM rajada ---- */

export interface BuscaComDebounce<T> {
  /** agenda a busca de `chave`; uma nova chamada cancela a espera e ABORTA a requisição em voo da anterior */
  agendar(chave: string, receber: (r: T) => void): void;
  cancelar(): void;
}

/**
 * Navegar por 20 pedidos em sequência rápida faz no MÁXIMO 1–2 requisições: cada seleção reinicia o relógio (`ms`) e aborta a
 * busca anterior; só a última seleção estável chega ao servidor, e uma resposta velha nunca sobrescreve a nova.
 */
export function criarBuscaComDebounce<T>(
  buscar: (chave: string, sinal: AbortSignal) => Promise<T>,
  ms = 300,
  agendador: { set: (f: () => void, ms: number) => unknown; clear: (t: unknown) => void } = {
    set: (f, t) => setTimeout(f, t),
    clear: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  },
): BuscaComDebounce<T> {
  let timer: unknown = null;
  let ctl: AbortController | null = null;
  const parar = () => {
    if (timer !== null) agendador.clear(timer);
    timer = null;
    ctl?.abort();
    ctl = null;
  };
  return {
    agendar(chave, receber) {
      parar();
      timer = agendador.set(() => {
        timer = null;
        const meu = new AbortController();
        ctl = meu;
        buscar(chave, meu.signal).then(
          (r) => {
            if (!meu.signal.aborted) receber(r);
          },
          () => undefined,
        );
      }, ms);
    },
    cancelar: parar,
  };
}

/* ---- B-1: o texto do e-mail depois de reler o documento ---- */

export interface TextoDoEmail {
  assunto: string;
  mensagem: string;
}

/**
 * Depois de QUALQUER releitura do documento (409, «Já completei», desfecho): sem edição do REP, o texto é SEMPRE o do servidor
 * (traz o total e a conferência do documento de agora). Com edição e a conferência MUDADA, o texto do REP fica na tela, o
 * texto novo vira `pendente` e o envio fica travado até o REP decidir («Usar o texto atualizado» ou «Manter o meu texto»).
 * Primeira leitura (`confAnterior` ausente) = texto do servidor.
 */
export function reconciliarTexto(o: {
  editou: boolean;
  atual: TextoDoEmail;
  novo: TextoDoEmail;
  confAnterior: string | null;
  confNova: string;
}): { texto: TextoDoEmail; pendente: TextoDoEmail | null } {
  if (!o.editou || o.confAnterior === null) return { texto: o.novo, pendente: null };
  if (o.confAnterior === o.confNova) return { texto: o.atual, pendente: null };
  return { texto: o.atual, pendente: o.novo };
}

/**
 * I-c / spec §2.4-§2.5 / R-ENV-12: a conferência que o REP INFORMA (a do PDF que ele baixou/mandou) tem de ser a do documento
 * de agora; se for outra, ele precisa escrever uma observação explícita (o servidor também confere: 409 sem ela).
 */
export const exigeObservacaoDeConferencia = (informada: string | null, atual: string): boolean =>
  informada !== null && informada.trim().toUpperCase() !== atual.trim().toUpperCase();

/* ---- UMA INTENÇÃO = UMA CHAVE ---- */

export interface IntencaoDeEnvio {
  /** a chave desta intenção: a MESMA para o mesmo corpo; nova para um corpo diferente */
  chaveDe(corpo: CorpoEmailEnvio): string;
  /** só depois de um desfecho CONFERIDO pelo servidor (aceito, recusado ou incerto) */
  renovar(): void;
}

/**
 * A chave nasce com a abertura do diálogo e só troca depois de um desfecho conferido pelo servidor: clique duplo, reenvio de
 * rede incerta ou «tentar de novo» com o MESMO corpo = o mesmo envio (o servidor devolve o mesmo, sem mandar outro e-mail).
 */
export function criarIntencaoDeEnvio(
  gerar: () => string = () => crypto.randomUUID(),
): IntencaoDeEnvio {
  let chaves = new Map<string, string>();
  return {
    chaveDe(corpo) {
      const k = JSON.stringify([
        [...corpo.para].sort(),
        corpo.copia_para_mim,
        corpo.assunto,
        corpo.mensagem,
        corpo.conferencia,
        // a cópia ao cliente muda o que o servidor faz: outra intenção = outra chave
        corpo.copia_cliente === true ? (corpo.copia_cliente_para ?? "cadastro") : null,
      ]);
      let c = chaves.get(k);
      if (c === undefined) {
        c = gerar();
        chaves.set(k, c);
      }
      return c;
    },
    renovar() {
      chaves = new Map();
    },
  };
}

/* ---- o desfecho ---- */

export type TomDoDesfecho = "ok" | "regra" | "incerto" | "erro";
export type AcaoDoDesfecho =
  | "fechar"
  | "ajustar"
  | "confirmar-saiu"
  | "nao-saiu"
  | "parametros"
  | "conferir-pdf"
  | "outro-caminho";

export interface Desfecho {
  tom: TomDoDesfecho;
  titulo: string;
  texto: string;
  /** o pedido mudou/travou: a tela deve reler o servidor */
  releitura: boolean;
  /** só `true` quando o servidor confirmou o desfecho (aceito/recusado/incerto): libera uma NOVA chave */
  conferido: boolean;
  acoes: AcaoDoDesfecho[];
  avisos: { codigo: string; mensagem: string }[];
  /** Raspa R2: o que aconteceu com a cópia ao cliente (só quando o REP a pediu) — SEPARADO do envio à indústria */
  copia?: DesfechoDaCopia;
}

export interface DesfechoDaCopia {
  tom: "ok" | "regra" | "incerto";
  texto: string;
}

/**
 * Raspa R2: o desfecho da CÓPIA AO CLIENTE em uma frase, sempre dizendo que o envio à indústria não depende dela. O servidor
 * diz o que houve (`texto`); aqui só se escolhe o tom e se acrescenta quem recebeu.
 */
export function lerCopia(c: CopiaAoCliente): DesfechoDaCopia {
  if (c.estado === "aceito") {
    return c.simulado === true
      ? {
          tom: "regra",
          texto: `Cópia ao cliente SIMULADA: nada saiu de verdade para ${c.para}.`,
        }
      : { tom: "ok", texto: `Cópia enviada ao cliente: ${c.para}.` };
  }
  if (c.estado === "incerto") {
    return {
      tom: "incerto",
      texto: `Não sabemos se a cópia ao cliente (${c.para}) saiu${c.texto ? `: ${c.texto}` : "."} O envio à indústria não foi afetado.`,
    };
  }
  if (c.estado === "recusado") {
    return {
      tom: "regra",
      texto: `A cópia ao cliente (${c.para}) NÃO foi enviada${c.texto ? `: ${c.texto}` : "."} O envio à indústria não foi afetado.`,
    };
  }
  return { tom: "regra", texto: c.texto ?? "A cópia ao cliente não foi enviada." };
}

/** `2026-11-23T14:05:09` → `14:05` (hora do servidor; nenhuma conta). */
export function horaDoServidor(iso: string | null | undefined): string {
  const m = /T(\d{2}):(\d{2})/.exec(iso ?? "");
  return m ? `${m[1]}:${m[2]}` : "";
}

const tituloDoEnvio = (para: string[]): string =>
  para.length > 0 ? ` para ${para.join(", ")}` : "";

/** O desfecho de um envio por e-mail que o servidor respondeu (200). */
export function lerDesfecho(r: ResultadoDoEnvio): Desfecho {
  const d = lerDesfechoDoEnvio(r);
  return r.copia_cliente ? { ...d, copia: lerCopia(r.copia_cliente) } : d;
}

function lerDesfechoDoEnvio(r: ResultadoDoEnvio): Desfecho {
  const e = r.envio;
  const avisos = r.avisos ?? [];
  const simulado = r.simulado === true || e.simulado === true;
  if (e.estado === "aceito") {
    const hora = horaDoServidor(e.desfecho_em);
    return {
      tom: simulado ? "regra" : "ok",
      titulo: simulado ? "Simulado: nada foi enviado de verdade" : "Enviado à indústria",
      texto: simulado
        ? `Ambiente de teste: o e-mail${tituloDoEnvio(e.para)} foi apenas simulado, mas ficou registrado como enviado.`
        : e.destinatarios_nao_conferidos
          ? `Registrado como enviado pela SUA confirmação${tituloDoEnvio(e.para)}. Os destinatários não foram conferidos (o servidor de e-mail não confirmou a entrega); o pedido ficou travado para edição.`
          : `Enviado${hora ? ` às ${hora}` : ""}${tituloDoEnvio(e.entregues ?? e.para)}. Registrado como enviado à indústria; o pedido ficou travado para edição.`,
      releitura: true,
      conferido: true,
      acoes: ["fechar"],
      avisos,
    };
  }
  if (e.estado === "registrado") {
    return {
      tom: "ok",
      titulo: "Envio registrado",
      texto: `Registrado como enviado à indústria${tituloDoEnvio(e.para)}. O pedido ficou travado para edição.`,
      releitura: true,
      conferido: true,
      acoes: ["fechar"],
      avisos,
    };
  }
  if (e.estado === "incerto") {
    return {
      tom: "incerto",
      titulo: "Não conseguimos confirmar se o e-mail saiu",
      texto: `${e.erro?.texto ?? ""} Confira a cópia na sua caixa antes de mandar de novo.`.trim(),
      releitura: true,
      conferido: true,
      acoes: ["confirmar-saiu", "nao-saiu"],
      avisos,
    };
  }
  if (e.estado === "recusado") {
    const codigo = e.erro?.codigo ?? "";
    const acoes: AcaoDoDesfecho[] =
      codigo === "EMAIL_AUTH" || codigo === "EMAIL_TLS" || codigo === "EMAIL_CONEXAO"
        ? ["parametros", "ajustar", "outro-caminho"]
        : ["ajustar", "outro-caminho"];
    return {
      tom: "regra",
      titulo: "O e-mail não foi enviado",
      texto: `${e.erro?.texto ?? "O servidor de e-mail recusou o envio."} Nada foi registrado como enviado.`,
      releitura: false,
      conferido: true,
      acoes,
      avisos,
    };
  }
  return {
    tom: "erro",
    titulo: "Envio sem resposta definitiva",
    texto: "Confira a cópia na sua caixa antes de mandar de novo.",
    releitura: true,
    conferido: false,
    acoes: ["fechar"],
    avisos,
  };
}

/** O erro HTTP (4xx/5xx/rede) de uma tentativa de envio: o servidor diz; só trocamos o que precisa de decisão do REP. */
export function lerErroDoEnvio(e: ErroPedidoApi): Desfecho {
  const base = { avisos: [] as Desfecho["avisos"], releitura: false, conferido: false };
  switch (e.codigo) {
    case "PEDIDO_ALTERADO":
    case "VERSAO_DESATUALIZADA":
      return {
        ...base,
        tom: "regra",
        titulo: "O pedido foi alterado",
        texto:
          "O pedido foi alterado depois que você abriu esta tela; confira o PDF de novo. Nada foi enviado.",
        releitura: true,
        acoes: ["conferir-pdf"],
      };
    case "CONFERENCIA_DIFERENTE":
      return {
        ...base,
        tom: "regra",
        titulo: "O documento mudou",
        texto: `${e.mensagem} Nada foi enviado.`,
        releitura: true,
        acoes: ["conferir-pdf"],
      };
    case "ENVIO_EM_ANDAMENTO":
      return {
        ...base,
        tom: "regra",
        titulo: "Já existe um envio em andamento",
        texto: e.mensagem,
        acoes: ["fechar"],
      };
    case "REMETENTE_NAO_CONFIGURADO":
      return {
        ...base,
        tom: "regra",
        titulo: "Seu e-mail de envio não está configurado",
        texto: e.mensagem,
        acoes: ["parametros", "outro-caminho"],
      };
    case "INDUSTRIA_SEM_EMAIL":
      return {
        ...base,
        tom: "regra",
        titulo: "Falta o e-mail da indústria",
        texto: e.mensagem,
        acoes: ["ajustar", "outro-caminho"],
      };
    case "SEM_REDE":
      return {
        ...base,
        tom: "incerto",
        titulo: "Sem resposta do servidor",
        texto:
          "Não sabemos se o e-mail saiu. Confira a cópia na sua caixa e o histórico do pedido antes de mandar de novo.",
        releitura: true,
        acoes: ["ajustar"],
      };
    default:
      return {
        ...base,
        tom: e.status >= 500 || e.status === 0 ? "erro" : "regra",
        titulo: "Não foi possível enviar",
        texto: e.mensagem,
        acoes: ["ajustar", "outro-caminho"],
      };
  }
}

/** O 409 de «Confirmei: saiu» com o pedido mudado (`CONTEUDO_MUDOU`) pede confirmação explícita; o texto é do servidor. */
export const pedeConfirmacaoDaVersaoAnterior = (e: ErroPedidoApi): boolean =>
  e.status === 409 && e.codigo === "CONTEUDO_MUDOU";

/** Hoje: sem destinatário de indústria no cadastro? (aviso do servidor, não conta nossa) */
export const industriaSemEmail = (doc: DocumentoParaEnvio): boolean =>
  doc.avisos.some((a) => a.codigo === "INDUSTRIA_SEM_EMAIL");

/** Canais que o REP pode ANOTAR no «Outro meio» (a lista exclui o e-mail pelo sistema, que é só do servidor). */
export const CANAIS_DO_OUTRO_MEIO = [
  "email_externo",
  "arquivo_portal",
  "portal_industria",
  "telefone",
  "outro",
] as const;
