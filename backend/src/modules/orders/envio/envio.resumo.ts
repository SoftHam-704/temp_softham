/**
 * RESUMO LEVE DO ENVIO (F10e-4, ressalva 2): a linha «Envio à indústria» do detalhe da lista só precisa do ÚLTIMO envio, do
 * destinatário, dos recusados, da marca «simulado» e de saber se a indústria está sem e-mail. NÃO monta documento nem PDF
 * (o `GET …/documento` faz isso e custa muito mais). Só leitura, mesmo escopo do GET do pedido, mesmas sondas do catálogo
 * (SEM cache): o `pedido_envio` e o `trn_envio_id` só são citados DEPOIS de a sonda dizer que existem.
 */
import type { Request } from "express";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../../shared/scope";
import { colunaExiste, tabelaExiste } from "../../../shared/catalogo";
import type { Cx, Linha } from "../pedido.repositorio";
import {
  emTransacao,
  exigirPedidoVisivel,
  exigirTenantDeLeituraV2,
  validarChave,
} from "../pedido.service";
import * as erepo from "./envio.repositorio";
import {
  enderecosDoCadastro,
  entregaDoEnvio,
  marcaDoProvedor,
} from "./envio.service";
import { ROTULO_DO_CANAL } from "./envio.canais";

export interface ResumoDoEnvio {
  ultimo: {
    quando: string;
    por: string;
    canal: string;
    estado: string;
    para: string[];
    recusados: string[];
    simulado: boolean;
    nao_conferidos: boolean;
  } | null;
  industria_nome: string;
  industria_sem_email: boolean;
}

const quandoBR = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : iso;
};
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

export async function resumoDoEnvio(
  req: Request,
  chave: { pedido: string; industria: number | string },
): Promise<ResumoDoEnvio> {
  const user = exigirTenantDeLeituraV2(req);
  const k = validarChave(chave);
  return emTransacao(req, async (cx: Cx) => {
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
    const consulta = cx.query.bind(cx) as never;
    const temEnvio = await tabelaExiste(consulta, "pedido_envio");
    const temVinculo =
      temEnvio &&
      (await colunaExiste(consulta, "pedido_transmissao", "trn_envio_id"));

    const ind = (
      (await cx.query(
        `SELECT COALESCE(NULLIF(btrim(for_nomered), ''), for_nome) AS nome FROM fornecedores WHERE for_codigo = $1`,
        [k.industria],
      )) as { rows: Linha[] }
    ).rows[0];
    const semEmail =
      enderecosDoCadastro(await erepo.emailDaIndustria(cx, k.industria))
        .length === 0;

    type Item = NonNullable<ResumoDoEnvio["ultimo"]> & { ord: string };
    const itens: Item[] = [];
    if (temEnvio) {
      for (const l of await erepo.listarEnviosDoPedido(
        cx,
        k.pedido,
        k.industria,
      )) {
        const estado =
          String(l.abandonado) === "true" ? "incerto" : l.env_estado!;
        if (estado !== "aceito" && estado !== "registrado") continue;
        // Raspa R2: a cópia ao cliente não é envio à indústria — nunca vira o «último envio»
        if (l.env_finalidade === "cliente") continue;
        const ent = entregaDoEnvio(l, estado);
        itens.push({
          ord: l.criado_em!,
          quando: quandoBR(l.criado_em!),
          por: l.env_user_nome ?? "",
          canal:
            ROTULO_DO_CANAL[(l as Linha & { canal?: string }).canal ?? ""] ??
            (l.env_meio === "email"
              ? "E-mail pelo sistema"
              : "Registro manual"),
          estado,
          para: ent.entregues ?? arr(l.env_para),
          recusados: ent.recusados ?? [],
          simulado: marcaDoProvedor(l.env_provedor_id).simulado,
          nao_conferidos: ent.naoConferidos === true,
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
          ord: m.em!,
          quando: quandoBR(m.em!),
          por: m.por ?? "",
          canal: ROTULO_DO_CANAL[m.canal ?? ""] ?? "Outro meio",
          estado: "registrado",
          para: arr(m.destinatarios),
          recusados: [],
          simulado: false,
          nao_conferidos: false,
        });
      }
    }
    itens.sort((a, b) => (a.ord < b.ord ? 1 : a.ord > b.ord ? -1 : 0));
    const { ord: _ord, ...ultimo } = itens[0] ?? ({} as Item);
    return {
      ultimo: itens[0] ? ultimo : null,
      industria_nome: ind?.nome ?? "",
      industria_sem_email: semEmail,
    };
  });
}
