/**
 * EXPANDIR MIX (Onda 2, item 2.4): produtos desta indústria que o cliente AINDA NÃO COMPRA e que a carteira compra, com o
 * motivo medido e o preço que o motor resolve para ele. Só leitura (transação `READ ONLY`), mesmo escopo K1/K2 do cálculo
 * (cliente na carteira, indústria permitida, 404 idêntico). Lei VENDAS; produto sempre com código; a tela só exibe.
 *
 * ── A regra do V1 (`RepOne/backend/src/modules/orders/orders.controller.ts:1437-1494`, `expandMixHandler`) ────────────
 *   «produtos da tabela da indústria que o cliente NUNCA comprou (P/F), ordenados por quantos clientes DISTINTOS os
 *   compraram, LIMIT 200»; o painel (`IrisPanel.tsx:56-60`) dá o selo POPULAR (≥ 20), EM ALTA (≥ 5), NICHO (≥ 1),
 *   INÉDITO (0) e a quantidade inicial é 1 (os selos do V2 são por % da carteira, ver os cortes abaixo). O que o V2 CORRIGE:
 *     - o V1 contava a popularidade na BASE INTEIRA (inclusive cliente inativo e de outro vendedor); aqui conta a
 *       CARTEIRA de quem pede, só clientes ATIVOS, sem o próprio cliente (filtro de ativos em análise de «agir agora»);
 *     - o V1 sugeria produto sem preço e fora de linha; aqui só entra produto com linha ATIVA na tabela e preço resolvido
 *       > 0 (o MESMO preço do catálogo do editor);
 *     - o V1 listava os «INÉDITOS» (ninguém compra) só por estarem na tabela: sem sinal medido não é sugestão;
 *     - o V1 jogava fora itens e quantidades ao abrir o pedido; aqui a lista traz código + quantidade prontos para a
 *       entrada do item (e a IRIS os leva ao rascunho);
 *     - quantidade 1 do V1 vira o PRIMEIRO MÚLTIPLO da embalagem (1 quando não há regra), para a sugestão não nascer
 *       recusada pela regra de múltiplo (D-17).
 */
import type { Request } from "express";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../shared/scope";
import { canonico, inteiroDoCorpo, proximoMultiplo } from "./pedido.regras";
import * as repo from "./pedido.repositorio";
import { emLeitura, usuarioDaRequisicao } from "./pedido.leitura";
import {
  resolverPrecos,
  type DescontosDoCatalogo,
} from "./pedido.consultaCliente";
import { exigirClienteEIndustria } from "./pedido.service";
import { ErroPedido } from "./pedido.tipos";

/** Teto de sugestões (o do V1). Acima disso a rota AVISA (`truncado`), nunca corta calada. */
export const LIMITE_EXPANDIR_MIX = 200;
/**
 * Selos pela PORCENTAGEM da carteira (decisão do Hamilton, 24/11/2026; o V1 usava 20/5 clientes ABSOLUTOS na base inteira,
 * `IrisPanel.tsx:56-60`). % = clientes ativos da carteira que compram o produto ÷ clientes ativos da carteira que compram
 * da indústria. Cortes medidos no `softhamdev` (carteira inteira, 7.370 pares indústria×produto): 25% / 7% dão
 * 20,3% POPULAR · 30,6% EM ALTA · 49,1% NICHO, contra 20,0% · 31,9% · 48,1% do V1 (ver `onda2-expandir-mix.md`).
 */
export const SELO_POPULAR_PERCENTUAL_DE = 25;
export const SELO_EM_ALTA_PERCENTUAL_DE = 7;
/**
 * Piso de compradores (decisão do Hamilton, 24/11/2026): POPULAR e EM ALTA exigem também no mínimo 2 clientes; com 1
 * comprador o produto é NICHO, qualquer que seja a %. Medido: com o piso a distribuição fica 18,7 / 29,7 / 51,7.
 */
export const SELO_MINIMO_COMPRADORES = 2;

export type SeloDoMix = "POPULAR" | "EM ALTA" | "NICHO";

export interface SugestaoDeMix {
  codigo: string;
  nome: string | null;
  /** texto pt-BR pronto para o campo de quantidade da entrada do item */
  quantidade: string;
  /** quantos clientes ativos da carteira compram o produto */
  clientes: number;
  /** % desses sobre os clientes ativos da carteira que compram desta indústria (já arredondado) */
  percentual: number;
  selo: SeloDoMix;
  /** o mesmo em poucas palavras para a coluna da grade («8 de 20 · 40%») */
  resumo: string;
  /** o que foi MEDIDO, em palavras do REP («8 de 20 clientes ativos da carteira que compram desta indústria (40%)») */
  motivo: string;
  preco: string;
  preco_txt: string;
  /** camada do motor (B/E/P/PC/M/L) e o motivo curto dela */
  camada: string | null;
  motivo_do_preco: string;
}

export interface ExpandirMix {
  tabela: string;
  itens: SugestaoDeMix[];
  /** clientes ativos da carteira (fora este) que compram desta indústria: o denominador do % */
  base: number;
  truncado: boolean;
  limite: number;
  /** o que a tela diz quando não há nada */
  vazio: string;
}

/** Compara em inteiros (clientes×100 ≥ corte×base): sem arredondamento, o selo não depende do % exibido. */
export function seloDoMix(clientes: number, base: number): SeloDoMix {
  if (base <= 0 || clientes < SELO_MINIMO_COMPRADORES) return "NICHO";
  if (clientes * 100 >= SELO_POPULAR_PERCENTUAL_DE * base) return "POPULAR";
  if (clientes * 100 >= SELO_EM_ALTA_PERCENTUAL_DE * base) return "EM ALTA";
  return "NICHO";
}

export const percentualDoMix = (clientes: number, base: number): number =>
  base <= 0 ? 0 : Math.round((clientes * 100) / base);

export const resumoDoMix = (clientes: number, base: number): string =>
  `${clientes} de ${base} · ${percentualDoMix(clientes, base)}%`;

export function motivoDoMix(clientes: number, base: number): string {
  return `${clientes} de ${base} clientes ativos da carteira que compram desta indústria (${percentualDoMix(clientes, base)}%)`;
}

/** Primeiro múltiplo da embalagem (1 quando não há regra), em texto pt-BR para o campo de quantidade. */
export function quantidadeSugerida(embalagem: number | null): string {
  return (proximoMultiplo("1", embalagem) ?? "1").replace(".", ",");
}

const MENSAGEM_SEM_BASE =
  "Nenhum outro cliente ativo da sua carteira compra desta indústria: não há o que comparar.";
const MENSAGEM_SEM_SUGESTAO =
  "Nada novo a sugerir: o que a carteira compra desta indústria, este cliente já compra (ou não tem preço na tabela).";

/**
 * `GET /orders/expandir-mix?cliente=&industria=&tabela=[&d1..d9][&add][&especial]`. A tabela é a do pedido (o preço sai
 * dela); os descontos do pedido, quando a tela os manda, valem como no catálogo.
 */
export async function expandirMix(
  req: Request,
  clienteEntrada: unknown,
  industriaEntrada: unknown,
  tabelaEntrada: unknown,
  doPedido: DescontosDoCatalogo = {},
): Promise<ExpandirMix> {
  const user = usuarioDaRequisicao(req);
  const cliente = inteiroDoCorpo(clienteEntrada, "cliente");
  const industria = inteiroDoCorpo(industriaEntrada, "industria");
  const tabela = typeof tabelaEntrada === "string" ? tabelaEntrada.trim() : "";
  if (tabela === "") {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O campo tabela está inválido: informe a tabela de preços.",
      400,
      {
        campos: [{ campo: "tabela", mensagem: "informe a tabela de preços." }],
      },
    );
  }
  return emLeitura(req, async (cx) => {
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    const ind = await exigirClienteEIndustria(
      req,
      cx,
      escopo,
      user,
      cliente,
      industria,
    );
    if (!(await repo.tabelaExiste(cx, industria, tabela))) {
      throw new ErroPedido(
        "TABELA_INEXISTENTE",
        `A tabela ${tabela} não existe para a indústria ${ind.nomeIndustria}.`,
        422,
      );
    }
    const vazio = (base: number, mensagem: string): ExpandirMix => ({
      tabela,
      itens: [],
      base,
      truncado: false,
      limite: LIMITE_EXPANDIR_MIX,
      vazio: mensagem,
    });
    // a carteira de quem pede (livre = todos); `exigirClienteEIndustria` já barrou o modo «vazio»
    const mix = await repo.mixDaCarteira(
      cx,
      cliente,
      industria,
      escopo.modo === "restrito" ? escopo.venId : null,
    );
    if (mix.base === 0) return vazio(0, MENSAGEM_SEM_BASE);
    const jaCompra = new Set(
      (await repo.codigosJaComprados(cx, cliente, industria)).map((c) =>
        c.toUpperCase(),
      ),
    );
    const popularidade = new Map(
      mix.linhas.map((l) => [l.codigo.toUpperCase(), l.clientes]),
    );
    // só o que está na tabela com linha ATIVA (catálogo do editor) e ninguém do cliente ainda
    const catalogo = await repo.produtosDaTabelaComPreco(cx, industria, tabela);
    const candidatos = catalogo.filter((p) => {
      const k = p.codigo.trim().toUpperCase();
      return popularidade.has(k) && !jaCompra.has(k);
    });
    if (candidatos.length === 0) return vazio(mix.base, MENSAGEM_SEM_SUGESTAO);
    const { itens: precos } = await resolverPrecos(cx, {
      cliente,
      industria,
      tabela,
      usaMenorPreco: ind.usaMenorPreco,
      doPedido,
      produtos: candidatos,
    });
    const precoDe = new Map(precos.map((p) => [p.codigo, p]));
    const lista: SugestaoDeMix[] = [];
    const vistos = new Set<string>();
    for (const prod of candidatos) {
      const k = prod.codigo.trim().toUpperCase();
      if (vistos.has(k)) continue; // o mesmo código duas vezes no cadastro: uma sugestão só
      const preco = precoDe.get(prod.codigo);
      if (!preco || preco.preco === null || preco.preco_txt === null) continue;
      if ((canonico(preco.preco) ?? "0") === "0") continue;
      vistos.add(k);
      const clientes = popularidade.get(k)!;
      lista.push({
        codigo: prod.codigo.trim(),
        nome: prod.nome,
        quantidade: quantidadeSugerida(prod.embalagem),
        clientes,
        percentual: percentualDoMix(clientes, mix.base),
        selo: seloDoMix(clientes, mix.base),
        resumo: resumoDoMix(clientes, mix.base),
        motivo: motivoDoMix(clientes, mix.base),
        preco: preco.preco,
        preco_txt: preco.preco_txt,
        camada: preco.camada,
        motivo_do_preco: preco.motivo,
      });
    }
    // mais clientes primeiro (a regra do V1), depois o código: ordem estável
    lista.sort(
      (a, b) => b.clientes - a.clientes || a.codigo.localeCompare(b.codigo),
    );
    if (lista.length === 0) return vazio(mix.base, MENSAGEM_SEM_SUGESTAO);
    return {
      tabela,
      itens: lista.slice(0, LIMITE_EXPANDIR_MIX),
      base: mix.base,
      truncado: lista.length > LIMITE_EXPANDIR_MIX,
      limite: LIMITE_EXPANDIR_MIX,
      vazio: MENSAGEM_SEM_SUGESTAO,
    };
  });
}
