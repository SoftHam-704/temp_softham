/**
 * REVISÃO DO PEDIDO DO PORTAL PELO REP (rodada «melhorias do lado do REP», depois da F6 do war game `portal-lojista`; achado 7
 * do parecer do revisor). Parte PURA: lê o evento «criado» do portal (`evt_diff`) e monta o que o REP confere antes de aceitar o
 * J. O que precisa do banco (o preço da tabela de HOJE) fica em `pedido.ciclo.ts`, que junta tudo numa função só, usada pelo
 * aceite e pela leitura do pedido (a conferência é UMA, nunca duas cópias).
 *
 * O texto do lojista é dado, não instrução: só é devolvido como texto para a tela exibir. Lei VENDAS.
 */
import type { Aviso } from "../../shared/pedidoCalculo";
import type { SituacaoDaLinha } from "./pedido.portal";
import type { LinhaForaDoPedido } from "./pedido.tipos";

/** Por que a linha ficou fora, nas palavras do REP (a prévia pública tem o texto que fala com o lojista; este é o do REP). */
export const MOTIVO_DA_LINHA_FORA: Record<
  Exclude<SituacaoDaLinha, "ok">,
  string
> = {
  nao_encontrado: "código não encontrado nesta indústria",
  ambiguo: "código serve para mais de um produto (não se escolhe)",
  sem_preco: "sem preço na tabela do cliente",
  quantidade_invalida: "quantidade inválida",
  codigo_invalido: "código inválido (linha longa demais)",
  nao_calculado: "não foi possível calcular o preço",
};

export interface CriacaoDoPortal {
  texto: string[];
  fora_do_pedido: LinhaForaDoPedido[];
  /** os avisos do cálculo de preço quando o J nasceu (tabela vencida, promoção ignorada…) */
  avisos: Aviso[];
}

const objeto = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;

const textoDe = (v: unknown): string | null =>
  typeof v === "string" ? v : null;

/**
 * O `evt_diff` do «criado» do portal → texto, linhas fora e avisos da criação. Formato fora do esperado = `null` (nunca erro):
 * o detalhe do pedido não pode cair por um evento antigo. Os avisos com mensagem vêm de `portal.avisos` (gravado desde esta
 * rodada); um J mais antigo só tem os CÓDIGOS (`avisos`), e o aviso diz isso sem inventar a mensagem.
 */
export function lerCriacaoDoPortal(diff: unknown): CriacaoDoPortal | null {
  const d = objeto(diff);
  const portal = objeto(d?.["portal"]);
  if (!d || !portal) return null;
  const texto = Array.isArray(portal["texto"])
    ? portal["texto"].map((t) => textoDe(t) ?? "")
    : [];
  const fora: LinhaForaDoPedido[] = [];
  for (const f of Array.isArray(portal["fora_do_pedido"])
    ? portal["fora_do_pedido"]
    : []) {
    const o = objeto(f);
    const linha = o?.["linha"];
    const situacao = textoDe(o?.["situacao"]);
    if (typeof linha !== "number" || !Number.isInteger(linha) || !situacao)
      continue;
    fora.push({
      linha,
      digitado: texto[linha - 1] ?? "",
      situacao,
      situacao_txt:
        MOTIVO_DA_LINHA_FORA[situacao as Exclude<SituacaoDaLinha, "ok">] ??
        "ficou fora do pedido",
    });
  }
  const avisos: Aviso[] = [];
  if (Array.isArray(portal["avisos"])) {
    for (const a of portal["avisos"]) {
      const o = objeto(a);
      const codigo = textoDe(o?.["codigo"]);
      const mensagem = textoDe(o?.["mensagem"]);
      if (codigo && mensagem) avisos.push({ codigo, mensagem });
    }
  } else if (Array.isArray(d["avisos"])) {
    for (const c of d["avisos"]) {
      const codigo = textoDe(c);
      if (codigo) {
        avisos.push({
          codigo,
          mensagem: `O cálculo do preço deixou um aviso quando o pedido nasceu (${codigo}); confira os preços.`,
        });
      }
    }
  }
  return { texto, fora_do_pedido: fora, avisos: semRepetir(avisos) };
}

/** Mesmo aviso em vários itens (ex.: «a tabela venceu») aparece UMA vez. */
export function semRepetir(avisos: readonly Aviso[]): Aviso[] {
  const vistos = new Set<string>();
  return avisos.filter((a) => {
    const k = `${a.codigo}|${a.mensagem}`;
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

/**
 * O que o REP precisa conferir no J do portal, além do preço da tabela de hoje: os avisos do cálculo quando o pedido nasceu, as
 * linhas que ficaram fora e o comprador em branco (o `cli_ind` não tinha; D-PL de 26/11: o REP completa).
 */
export function conferenciasDaCriacao(
  c: CriacaoDoPortal,
  comprador: string | null,
): Aviso[] {
  const out: Aviso[] = [...c.avisos];
  const n = c.fora_do_pedido.length;
  if (n > 0) {
    out.push({
      codigo: "LINHAS_FORA_DO_PEDIDO",
      mensagem:
        n === 1
          ? "1 linha do que o lojista digitou ficou fora do pedido; confira antes de enviar à indústria."
          : `${n} linhas do que o lojista digitou ficaram fora do pedido; confira antes de enviar à indústria.`,
    });
  }
  if ((comprador ?? "").trim() === "") {
    out.push({
      codigo: "COMPRADOR_EM_BRANCO",
      mensagem:
        "O comprador ficou em branco (o cadastro do cliente nesta indústria não tem); preencha no pedido antes de enviar à indústria.",
    });
  }
  return out;
}
