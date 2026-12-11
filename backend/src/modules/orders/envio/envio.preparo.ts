/**
 * PREPARO DO ENVIO (F10e-4, spec §6 `GET …/documento`): tudo o que o diálogo «Enviar à indústria» precisa, JÁ PRONTO — a tela
 * não formata dinheiro nem monta texto. Só LEITURA, transação somente-leitura, mesmo escopo do GET do pedido.
 *
 * Roda também onde o DDL da F10e não existe (o `softhamdev`): `pedido_envio`, `trn_envio_id` e `par_emailsenha_cifra` só são
 * citados DEPOIS da sonda do catálogo (`shared/catalogo.ts`, SEM cache). NUNCA lê nem devolve senha: só diz se há ou não.
 */
import type { Request } from "express";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../../shared/scope";
import { colunaExiste, tabelaExiste } from "../../../shared/catalogo";
import { autorDe } from "../pedido.ciclo";
import type { Cx, Linha } from "../pedido.repositorio";
import {
  emTransacao,
  exigirPedidoVisivel,
  exigirTenantDeLeituraV2,
  validarChave,
} from "../pedido.service";
import type { DocumentoDoPedido } from "../documento/documento.service";
import * as erepo from "./envio.repositorio";
import { ROTULO_DO_CANAL } from "./envio.canais";
import {
  montarAssunto,
  montarCorpo,
  montarTextoWhatsApp,
} from "./envio.mensagem";
import {
  enderecoDoClienteParaCopia,
  enderecosDoCadastro,
  entregaDoEnvio,
  marcaDoProvedor,
} from "./envio.service";

const q = async (
  cx: Cx,
  sql: string,
  params: unknown[] = [],
): Promise<Linha[]> => (await cx.query(sql, params)).rows as Linha[];

export { ROTULO_DO_CANAL };

export interface AvisoDoPreparo {
  codigo: string;
  mensagem: string;
}

export interface PreparoDoEnvio {
  destinatarios: {
    /** e-mails do cadastro da indústria (só os válidos, sem acento) */
    industria: string[];
    /** contatos da indústria com e-mail */
    contatos_email: { nome: string; cargo: string | null; email: string }[];
    /** contatos com celular: `link` já pronto para abrir o WhatsApp COM o texto */
    contatos_whatsapp: {
      nome: string;
      cargo: string | null;
      celular: string;
      link: string;
    }[];
  };
  remetente: {
    configurado: boolean;
    /** o endereço de onde o e-mail sai (nunca a senha) */
    endereco: string | null;
    /** por que não está configurado (frase pronta) */
    motivo: string | null;
  };
  /** o envio por e-mail existe neste ambiente (DDL da F10e)? */
  envio_disponivel: boolean;
  avisos: AvisoDoPreparo[];
  whatsapp: { texto: string; link_sem_numero: string };
  email: { assunto: string; mensagem: string };
  industria_nome: string;
  /** Raspa R2: o cliente do pedido e o endereço sugerido para a «cópia ao cliente» (`cli_email`, senão `cli_emailnfe`; `null` = sem e-mail) */
  cliente?: { nome: string; email: string | null };
  /** o preparo falhou por infraestrutura: o histórico NÃO foi lido (a tela desliga os três caminhos) */
  historico_indisponivel?: boolean;
  envios: {
    id: string | null;
    quando: string;
    por: string;
    canal: string;
    meio: string;
    /** Raspa R2: `cliente` = a cópia ao cliente (NÃO é envio à indústria: não entra em «já foi enviado») */
    finalidade: string;
    estado: string;
    /** quem RECEBEU (envio aceito) ou os destinatários pedidos */
    para: string[];
    /** I-f: os endereços recusados do aceite parcial (derivado do banco) */
    recusados: string[];
    /** «Confirmei: saiu» (ressalva 5): os destinatários NÃO foram conferidos */
    nao_conferidos: boolean;
    /** `igual`/`diferente` ao conteúdo atual (código de conferência); `null` quando não dá para comparar */
    conteudo: "igual" | "diferente" | null;
    simulado: boolean;
  }[];
}

/** `2026-11-23T14:05:09` -> `23/11/2026 14:05` */
const quandoBR = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : iso;
};

/** só dígitos do celular -> número do `wa.me` (DDI 55 quando vier só DDD+número); fora do padrão = `null`. */
export function numeroWhatsApp(celular: string): string | null {
  const d = celular.replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return d;
  return null;
}

const arr = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.map(String)
    : typeof v === "string" && v.startsWith("{")
      ? v
          .slice(1, -1)
          .split(",")
          .map((s) => s.replace(/^"|"$/g, ""))
          .filter((s) => s !== "")
      : [];

export async function preparoDoEnvio(
  req: Request,
  chave: { pedido: string; industria: number | string },
  doc: DocumentoDoPedido,
): Promise<PreparoDoEnvio> {
  const user = exigirTenantDeLeituraV2(req);
  const k = validarChave(chave);
  const f = doc.montado.fotografia;
  const texto = montarTextoWhatsApp(doc);
  const conferenciaAtual = doc.montado.conferencia;
  const linkWa = (numero: string): string =>
    `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;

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

    // sondas do catálogo (SEM cache): o DDL da F10e só existe no ensaio
    const consulta = cx.query.bind(cx) as never;
    const temCifra = await colunaExiste(
      consulta,
      "parametros",
      "par_emailsenha_cifra",
    );
    const temEnvio = await tabelaExiste(consulta, "pedido_envio");
    const temVinculo =
      temEnvio &&
      (await colunaExiste(consulta, "pedido_transmissao", "trn_envio_id"));

    // ---- destinatários
    const industria = enderecosDoCadastro(
      await erepo.emailDaIndustria(cx, k.industria),
    );
    const contatos = await q(
      cx,
      `SELECT btrim(con_nome) AS nome, NULLIF(btrim(con_cargo), '') AS cargo, NULLIF(btrim(con_email), '') AS email,
              NULLIF(btrim(con_celular), '') AS celular
         FROM contato_for WHERE con_fornec = $1 ORDER BY con_nome`,
      [k.industria],
    );
    const contatos_email = contatos
      .flatMap((c) =>
        enderecosDoCadastro(c.email ?? null).map((email) => ({
          nome: c.nome ?? "",
          cargo: c.cargo ?? null,
          email,
        })),
      )
      .filter((c) => !industria.includes(c.email));
    const contatos_whatsapp = contatos.flatMap((c) => {
      const n = c.celular ? numeroWhatsApp(c.celular) : null;
      return n
        ? [
            {
              nome: c.nome ?? "",
              cargo: c.cargo ?? null,
              celular: c.celular!,
              link: linkWa(n),
            },
          ]
        : [];
    });

    // ---- remetente (nunca a senha: só se existe)
    let remetente: PreparoDoEnvio["remetente"];
    const MOTIVO =
      "Seu e-mail de envio não está configurado. Preencha servidor, porta, usuário e senha em Parâmetros.";
    if (!temCifra) {
      remetente = {
        configurado: false,
        endereco: null,
        motivo: "O envio por e-mail ainda não está disponível neste ambiente.",
      };
    } else {
      const p = await erepo.lerSmtpDoUsuario(cx, user.userId);
      const porta = Number.parseInt(p?.porta ?? "", 10);
      const email = (p?.email ?? p?.usuario ?? "").trim().toLowerCase();
      const ok =
        !!p &&
        (p.server ?? "").trim() !== "" &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
        Number.isInteger(porta) &&
        porta > 0 &&
        porta <= 65535 &&
        p.cifra !== null;
      remetente = ok
        ? { configurado: true, endereco: email, motivo: null }
        : {
            configurado: false,
            endereco: email !== "" ? email : null,
            motivo: MOTIVO,
          };
    }

    // ---- histórico (últimos 5): envios do sistema/registrados + o que foi anotado à mão
    type Item = PreparoDoEnvio["envios"][number] & { ord: string };
    const itens: Item[] = [];
    if (temEnvio) {
      for (const l of await erepo.listarEnviosDoPedido(
        cx,
        k.pedido,
        k.industria,
      )) {
        const abandonado = String(l.abandonado) === "true";
        const estadoAtual = abandonado ? "incerto" : l.env_estado!;
        const ent = entregaDoEnvio(l, estadoAtual);
        const conf = (l.env_hash_documento ?? "").slice(0, 8).toUpperCase();
        itens.push({
          id: l.id!,
          ord: l.criado_em!,
          quando: quandoBR(l.criado_em!),
          por: l.env_user_nome ?? "",
          canal:
            l.env_finalidade === "cliente"
              ? "Cópia ao cliente (e-mail)"
              : (ROTULO_DO_CANAL[
                  (l as Linha & { canal?: string }).canal ?? ""
                ] ??
                (l.env_meio === "email"
                  ? "E-mail pelo sistema"
                  : "Registro manual")),
          meio: l.env_meio!,
          finalidade: l.env_finalidade ?? "industria",
          estado: abandonado ? "incerto" : l.env_estado!,
          para: ent.entregues ?? arr(l.env_para),
          recusados: ent.recusados ?? [],
          nao_conferidos: ent.naoConferidos === true,
          conteudo:
            conf === ""
              ? null
              : conf === conferenciaAtual
                ? "igual"
                : "diferente",
          simulado: marcaDoProvedor(l.env_provedor_id).simulado,
        });
      }
    }
    if (temVinculo) {
      for (const m of await erepo.transmissoesManuais(
        cx,
        k.pedido,
        k.industria,
      )) {
        itens.push({
          id: null,
          ord: m.em!,
          quando: quandoBR(m.em!),
          por: m.por ?? "",
          canal: ROTULO_DO_CANAL[m.canal ?? ""] ?? "Outro meio",
          meio: "manual",
          finalidade: "industria",
          estado: "registrado",
          para: arr(m.destinatarios),
          recusados: [],
          nao_conferidos: false,
          conteudo: null,
          simulado: false,
        });
      }
    }
    itens.sort((a, b) => (a.ord < b.ord ? 1 : a.ord > b.ord ? -1 : 0));
    const envios = itens.slice(0, 5).map(({ ord: _ord, ...r }) => r);

    // ---- avisos (os do documento — situação, retransmitir, logo, totais — já vêm dele; aqui entram os do ENVIO)
    const avisos: AvisoDoPreparo[] = [];
    if (industria.length === 0) {
      avisos.push({
        codigo: "INDUSTRIA_SEM_EMAIL",
        mensagem: `A indústria ${f.industria.nome} não tem e-mail no cadastro.`,
      });
    }
    if (!remetente.configurado) {
      avisos.push({
        codigo: "REMETENTE_NAO_CONFIGURADO",
        mensagem: remetente.motivo ?? MOTIVO,
      });
    }
    // a cópia ao cliente aceita NÃO é «a indústria já recebeu» (Raspa R2)
    const feito = itens.find(
      (i) =>
        i.finalidade !== "cliente" &&
        (i.estado === "aceito" || i.estado === "registrado"),
    );
    if (feito) {
      const comparacao =
        feito.conteudo === "igual"
          ? ", com o mesmo conteúdo de agora."
          : feito.conteudo === "diferente"
            ? ", com conteúdo DIFERENTE do de agora."
            : ".";
      avisos.push({
        codigo: "PEDIDO_JA_ENVIADO",
        mensagem: `Este pedido já foi enviado em ${feito.quando}${feito.por ? ` por ${feito.por}` : ""} (${feito.canal})${comparacao}`,
      });
    } else if (doc.dados.transmissao.estado === "transmitido") {
      avisos.push({
        codigo: "PEDIDO_JA_ENVIADO",
        mensagem: "Este pedido já consta como enviado à indústria.",
      });
    }

    const autor = await autorDe(cx, user, "janela");
    return {
      destinatarios: { industria, contatos_email, contatos_whatsapp },
      remetente,
      envio_disponivel: temEnvio && temCifra,
      avisos,
      whatsapp: { texto, link_sem_numero: linkWa("") },
      email: {
        assunto: montarAssunto(doc),
        mensagem: montarCorpo(doc, autor.nome || "usuário"),
      },
      industria_nome: f.industria.nome,
      cliente: {
        nome: f.cliente.nome,
        email: enderecoDoClienteParaCopia(doc.dados.cliente),
      },
      envios,
    };
  });
}
