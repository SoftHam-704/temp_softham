/**
 * COTAÇÃO DO PORTAL (F3 do war game `portal-lojista`): a PRÉVIA (transação SOMENTE LEITURA, nada gravado) e o ENVIO (nasce UM
 * pedido J pelo gravador do pedido, `orders/pedido.portal.ts`). Este arquivo só traduz: a entrada do público → o contrato do
 * gravador, e o resultado → texto PRONTO (a tela só exibe). Nenhuma conta de dinheiro, nenhum SQL, nenhum preço calculado aqui.
 *
 * Regras que valem aqui:
 *  - o cliente vem do LINK; a indústria pedida tem de estar no escopo dele (fora = o MESMO 404 de inexistente);
 *  - o envio exige `previa_id` (o resumo do que o lojista viu) e `Idempotency-Key` (UUID): mesma chave = o MESMO pedido;
 *  - erro do gravador sai com código e mensagem FIXOS do portal (nunca o texto do REP nem o do banco).
 */
import { createHash } from "crypto";
import type { PoolClient } from "pg";
import {
  calcularCotacao,
  criarPedidoDoPortal,
  escritaDoPortalAberta,
  lerLinhasDaCotacao,
  atorDoLink,
  PreviaMudou,
  type CotacaoCalculada,
  type LinhaCalculada,
  type LinhaDigitada,
  type SituacaoDaLinha,
} from "../orders/pedido.portal";
import { brlTexto, canonico } from "../orders/pedido.regras";
import { ErroPedido, type PedidoGravado } from "../orders/pedido.tipos";
import { rotuloDaSituacaoNoPortal } from "../../shared/situacaoPedido";
import { emEscritaDoPortal } from "./portal-pub.db";
import { exigirIndustria, SEM_PRECO_NA_TABELA } from "./portal-pub.leitura";
import { limitadores } from "./portal-pub.limites";
import {
  ErroPortal,
  type CodigoDeErroPortal,
  type ContextoDoLink,
} from "./portal-pub.tipos";

type Cx = Pick<PoolClient, "query">;

/** Teto do corpo das rotas de cotação (o parser do Express recusa acima disto com 413). */
export const TETO_DO_CORPO = "64kb";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RESUMO = /^[0-9a-f]{64}$/;

/* ================================ entrada ================================ */

interface EntradaDaCotacao {
  /** a indústria como veio (texto de dígitos); o escopo é conferido contra o link, dentro da transação */
  industria: string;
  linhas: LinhaDigitada[];
}

/** Corpo `{ industria, texto }`: sintaxe ruim = 400 (antes de qualquer banco). */
function lerEntrada(corpo: unknown): EntradaDaCotacao {
  if (corpo === null || typeof corpo !== "object" || Array.isArray(corpo)) {
    throw new ErroPortal("PARAMETRO_INVALIDO");
  }
  const c = corpo as Record<string, unknown>;
  const ind =
    typeof c["industria"] === "number" && Number.isInteger(c["industria"])
      ? String(c["industria"])
      : c["industria"];
  if (typeof ind !== "string" || !/^\d{1,9}$/.test(ind)) {
    throw new ErroPortal("PARAMETRO_INVALIDO");
  }
  try {
    return { industria: ind, linhas: lerLinhasDaCotacao(c["texto"]) };
  } catch (e) {
    throw erroPublico(e) ?? e;
  }
}

/* ================================ saída ================================ */

const TEXTO_DA_SITUACAO: Record<SituacaoDaLinha, string> = {
  ok: "ok",
  nao_encontrado: "Código não encontrado nesta indústria. Confira e corrija.",
  ambiguo:
    "Este código serve para mais de um produto. Use o código do produto como está na tabela.",
  sem_preco: SEM_PRECO_NA_TABELA,
  quantidade_invalida: "Quantidade inválida.",
  codigo_invalido: "Código inválido.",
  nao_calculado:
    "Não foi possível calcular o preço deste produto. Fale com o seu representante.",
};

/**
 * F6, 2º parecer (achado 5): a linha «KIT 10» em que só o código inteiro existe (o «KIT» não): «não encontrado», dizendo como
 * pedir o «KIT 10» (a leitura da linha toma o último número como quantidade).
 */
const textoDoCodigoInteiro = (l: LinhaCalculada, inteiro: string): string =>
  `O código «${l.codigo ?? ""}» não existe nesta indústria (lemos o último número como a quantidade). Se o produto é «${inteiro}», escreva a quantidade depois dele (ex.: «${inteiro} 1»).`;

/** «12.5» → «12,5»: quantidade pronta para exibir. */
const numTxt = (t: string): string => (canonico(t) ?? "0").replace(".", ",");

/** A prévia como a tela exibe: só texto pronto (dinheiro, quantidade, situação de cada linha). */
export function previaPublica(c: CotacaoCalculada) {
  return {
    previa_id: c.previaId,
    industria: { id: c.industria, nome: c.nomeIndustria },
    tabela: c.tabela,
    /** a tela só habilita «Enviar ao representante» com isto verdadeiro (há item válido e a escrita está aberta) */
    pode_enviar: c.prontos.length > 0 && escritaDoPortalAberta(),
    linhas: c.linhas.map((l) => ({
      linha: l.linha,
      digitado: l.texto,
      situacao: l.situacao,
      situacao_txt: l.codigoInteiroExiste
        ? textoDoCodigoInteiro(l, l.codigoInteiroExiste)
        : TEXTO_DA_SITUACAO[l.situacao],
      codigo: l.produto?.codigo ?? null,
      produto: l.produto?.nome ?? null,
      quantidade_digitada_txt:
        l.quantidadeDigitada === null ? null : numTxt(l.quantidadeDigitada),
      quantidade_txt: l.quantidade === undefined ? null : numTxt(l.quantidade),
      arredondada: l.arredondada,
      aviso_txt:
        l.arredondada && l.quantidadeDigitada !== null && l.quantidade
          ? `Vendido em embalagem com ${l.produto?.embalagem ?? ""}: a quantidade passou de ${numTxt(l.quantidadeDigitada)} para ${numTxt(l.quantidade)}.`
          : null,
      preco_txt: l.item ? brlTexto(l.item.calc.puniliq) : null,
      total_txt: l.item ? brlTexto(l.item.calc.totliquido) : null,
    })),
    totais: {
      itens: c.prontos.length,
      fora: c.linhas.length - c.prontos.length,
      bruto_txt: brlTexto(c.totais.bruto),
      liquido_txt: brlTexto(c.totais.liquido),
      com_ipi_txt: brlTexto(c.totais.comIpi),
    },
  };
}

const dataTxt = (iso: string): string =>
  `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** O pedido enviado, como o lojista vê (nada do REP: vendedor, avisos internos, transmissão). */
function enviadoPublico(r: PedidoGravado) {
  return {
    pedido: r.ped_pedido,
    situacao: r.ped_situacao,
    situacao_txt: rotuloDaSituacaoNoPortal(r.ped_situacao),
    data_txt: dataTxt(r.ped_data),
    itens: r.itens.length,
    liquido_txt: brlTexto(r.totais.liquido),
    com_ipi_txt: brlTexto(r.totais.com_ipi),
    /** `true` = este envio já tinha sido gravado (mesma chave): é o MESMO pedido, nada novo */
    reenvio: r.replay === true,
  };
}

/* ================================ erros ================================ */

const DO_PEDIDO: Record<string, CodigoDeErroPortal> = {
  ESCRITA_DE_PEDIDO_DESLIGADA: "ESCRITA_DESLIGADA",
  TENANT_NAO_AUTORIZADO: "ESCRITA_DESLIGADA",
  SEM_ITENS_VALIDOS: "SEM_ITENS_VALIDOS",
  CHAVE_REUTILIZADA: "CHAVE_REUTILIZADA",
  CRIACAO_EM_ANDAMENTO: "ENVIO_EM_ANDAMENTO",
  COTACAO_INVALIDA: "PARAMETRO_INVALIDO",
  LINHAS_DEMAIS: "LINHAS_DEMAIS",
  ENTRADA_INVALIDA: "PARAMETRO_INVALIDO",
  INDUSTRIA_NAO_ENCONTRADA: "NAO_ENCONTRADO",
  NUMERACAO_INDISPONIVEL: "INDISPONIVEL",
  BANCO_INDISPONIVEL: "INDISPONIVEL",
  GRAVACAO_INCERTA: "INDISPONIVEL",
  /* F6 (achado 6): o link morreu (revogado ou trocado) enquanto o envio corria: o MESMO 410 de sempre, nada gravado */
  LINK_INVALIDO: "LINK_INVALIDO",
};

/** Erro do gravador → erro do portal (código e mensagem FIXOS). `null` = não é do contrato: vira o 500 genérico (e o log). */
export function erroPublico(e: unknown): ErroPortal | null {
  if (e instanceof PreviaMudou) {
    return new ErroPortal("PREVIA_MUDOU", undefined, {
      previa: previaPublica(e.cotacao),
    });
  }
  if (e instanceof ErroPedido) {
    const c = DO_PEDIDO[e.codigo];
    return c ? new ErroPortal(c) : null;
  }
  return null;
}

/* ================================ prévia ================================ */

/** `POST /cotacao/previa` (dentro de `comLink`, transação SOMENTE LEITURA): calcula, não grava. */
export async function lerPreviaDaCotacao(
  cx: Cx,
  link: ContextoDoLink,
  corpo: unknown,
) {
  if (limitadores().previaPorLink.excedeu(link.linkId)) {
    throw new ErroPortal("MUITAS_REQUISICOES", 60);
  }
  const entrada = lerEntrada(corpo);
  const ind = exigirIndustria(link, entrada.industria);
  try {
    return previaPublica(
      await calcularCotacao(cx, {
        cliente: link.cliente,
        industria: ind.id,
        ator: atorDoLink(link.linkId),
        linhas: entrada.linhas,
      }),
    );
  } catch (e) {
    throw erroPublico(e) ?? e;
  }
}

/* ================================ envio ================================ */

/**
 * `POST /cotacao` (dentro de `comEnvio`, que já passou pela guarda de escrita): corpo `{ industria, texto, previa_id }` e o
 * cabeçalho `Idempotency-Key`. `abrirLink` resolve o link na transação de gravação (e aplica os limites dele).
 */
export async function enviarCotacao(
  corpo: unknown,
  chaveBruta: string | undefined,
  abrirLink: (cx: Cx) => Promise<ContextoDoLink>,
): Promise<{ status: number; corpo: unknown }> {
  const entrada = lerEntrada(corpo);
  const previaId = (corpo as Record<string, unknown>)["previa_id"];
  if (typeof previaId !== "string" || !RESUMO.test(previaId)) {
    throw new ErroPortal("PARAMETRO_INVALIDO");
  }
  const chave = chaveBruta?.trim();
  if (!chave) throw new ErroPortal("CHAVE_OBRIGATORIA");
  if (!UUID.test(chave)) throw new ErroPortal("PARAMETRO_INVALIDO");
  const industria = Number.parseInt(entrada.industria, 10);
  try {
    const r = await criarPedidoDoPortal({
      transacao: emEscritaDoPortal,
      abrirLink: async (cx) => {
        const link = await abrirLink(cx);
        exigirIndustria(link, entrada.industria); // fora do escopo = o MESMO 404 de inexistente, nada gravado
        return {
          linkId: link.linkId,
          cliente: link.cliente,
          tokenResumo: link.tokenResumo,
        };
      },
      industria,
      linhas: entrada.linhas,
      previaId,
      idempotencia: {
        chave: chave.toLowerCase(),
        hash: createHash("sha256")
          .update(
            JSON.stringify([
              "portal-envio-v1",
              industria,
              previaId,
              entrada.linhas.map((l) => l.texto),
            ]),
          )
          .digest("hex"),
      },
    });
    return { status: r.replay ? 200 : 201, corpo: enviadoPublico(r) };
  } catch (e) {
    throw erroPublico(e) ?? e;
  }
}
