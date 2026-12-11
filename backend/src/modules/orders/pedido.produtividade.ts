/**
 * AÇÕES DE PRODUTIVIDADE DO EDITOR DE PEDIDO (raspa R2, item 7): «Último preço», «Ajustar múltiplos»/«Excel embalagem» e
 * «Conversão»/«Cód. original» (para o complemento). O V1 as tinha na «Conferência» (`ConferenciaSection.tsx`); o V2 decidiu não ter
 * Conferência como passo (§0.6 do corpus), então o servidor LÊ e a tela decide o que aplicar. Só leitura (transação `READ ONLY`),
 * mesmo escopo do histórico (cliente na carteira, indústria permitida, autoria do pedido, 404 idêntico). Nenhuma rota daqui grava:
 * o preço e a quantidade que a tela aplica voltam pela PRÉVIA/gravação normais, e é o motor único quem recalcula.
 *
 * LEI «front não calcula»: tudo que é conta (diferença para o múltiplo, quantidade corrigida) sai daqui em TEXTO decimal,
 * por BigInt (milésimos, como `proximoMultiplo`); os números do Excel saem prontos em `numeros`.
 */
import type { Request, Response } from "express";
import { pedidoAutoriaClause } from "../../shared/carteira";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../shared/scope";
import {
  brlTexto,
  canonico,
  inteiroDoCorpo,
  proximoMultiplo,
} from "./pedido.regras";
import { emLeitura, usuarioDaRequisicao } from "./pedido.leitura";
import { exigirClienteEIndustria } from "./pedido.service";
import { corpoDeErro } from "./pedido.controller";
import { ErroPedido } from "./pedido.tipos";

/** Teto de produtos por chamada: pedido real mais alto do lab = 1.024 itens (F7); 2.000 sobra e barra abuso. */
export const LIMITE_PRODUTOS_POR_CHAMADA = 2000;

const entradaInvalida = (mensagem: string, campo: string): ErroPedido =>
  new ErroPedido("ENTRADA_INVALIDA", mensagem, 400, {
    campos: [{ campo, mensagem }],
  });

/** Lista de códigos de produto do corpo: texto, até 25 caracteres (o teto de `cad_prod.pro_codprod`), sem repetir. */
export function codigosDoCorpo(valor: unknown, campo = "produtos"): string[] {
  if (!Array.isArray(valor) || valor.length === 0) {
    throw entradaInvalida(`Informe os produtos (${campo}).`, campo);
  }
  if (valor.length > LIMITE_PRODUTOS_POR_CHAMADA) {
    throw entradaInvalida(
      `Produtos demais de uma vez (máximo ${LIMITE_PRODUTOS_POR_CHAMADA}).`,
      campo,
    );
  }
  const vistos = new Set<string>();
  for (const v of valor) {
    if (typeof v !== "string" || v.trim() === "" || v.trim().length > 25) {
      throw entradaInvalida("Código de produto inválido.", campo);
    }
    vistos.add(v.trim().toUpperCase());
  }
  return [...vistos];
}

/* ============================ último preço ============================ */

export interface UltimoPreco {
  codigo: string;
  /** o preço-base (`ite_puni`) da última venda, decimal canônico — o que a tela põe no «Preço-base» do item */
  preco: string;
  preco_txt: string;
  /** de qual pedido e de que dia (dd/mm/aaaa) veio */
  pedido: string;
  data: string;
}

export interface UltimosPrecos {
  itens: UltimoPreco[];
  /** quantos produtos pedidos NÃO têm venda anterior (a tela diz «Nenhum histórico encontrado.» se forem todos) */
  sem_historico: number;
}

/**
 * `POST /orders/ultimo-preco` (V1 `order-items.controller.ts:13-25`, `batchLastPricesHandler`): para cada produto, o `ite_puni`
 * (preço BRUTO/base) da compra mais recente DESTE cliente nesta indústria — `DISTINCT ON` produto, ordem `ped_data DESC,
 * ped_pedido DESC`, só venda P/F e fora o pedido que se edita (`pedido`). Ajustes sobre o V1 (todos para o lado seguro):
 *  · só pedido COM itens e a junção SEMPRE por `ite_industria` (o V1 não filtrava a indústria do item);
 *  · escopo de carteira/autoria (o V1 não tinha);
 *  · preço > 0 (linha de preço zero numa venda não vira «último preço»: seria um pedido sem preço).
 * Histórico de dinheiro não filtra cliente ativo (é venda feita).
 */
export async function ultimosPrecos(
  req: Request,
  corpo: Record<string, unknown>,
): Promise<UltimosPrecos> {
  const user = usuarioDaRequisicao(req);
  const cliente = inteiroDoCorpo(corpo.cliente, "cliente");
  const industria = inteiroDoCorpo(corpo.industria, "industria");
  const produtos = codigosDoCorpo(corpo.produtos);
  const atual =
    typeof corpo.pedido === "string" ? corpo.pedido.trim().slice(0, 30) : "";
  return emLeitura(req, async (cx) => {
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    await exigirClienteEIndustria(req, cx, escopo, user, cliente, industria);
    const params: unknown[] = [cliente, industria];
    const autoria = await pedidoAutoriaClause(req, params, "p", {
      escopo,
      leitor: cx as unknown as LeitorSql,
    });
    params.push(produtos);
    const pProd = params.length;
    params.push(atual);
    const pAtual = params.length;
    const r = await cx.query(
      `SELECT DISTINCT ON (UPPER(TRIM(i.ite_produto)))
              TRIM(i.ite_produto) AS codigo, i.ite_puni::numeric::text AS puni, p.ped_pedido,
              to_char(p.ped_data, 'DD/MM/YYYY') AS data
         FROM pedidos p
         JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
        WHERE p.ped_cliente = $1 AND p.ped_industria = $2 AND p.ped_situacao IN ('P','F')
          AND p.ped_data >= DATE '1990-01-01' AND p.ped_data <= (now() AT TIME ZONE 'America/Sao_Paulo')::date
          AND UPPER(TRIM(i.ite_produto)) = ANY($${pProd}::text[])
          AND i.ite_puni > 0 AND p.ped_pedido <> $${pAtual}${autoria}
        ORDER BY UPPER(TRIM(i.ite_produto)), p.ped_data DESC, p.ped_pedido DESC`,
      params,
    );
    const itens = (r.rows as Record<string, string>[]).map((l): UltimoPreco => {
      const preco = canonico(l.puni!) ?? "0";
      return {
        codigo: l.codigo!,
        preco,
        preco_txt: brlTexto(preco),
        pedido: l.ped_pedido!,
        data: l.data!,
      };
    });
    return { itens, sem_historico: produtos.length - itens.length };
  });
}

/* ============================ múltiplos de embalagem ============================ */

export interface ItemForaDoMultiplo {
  /** posição do item na lista enviada (0 = primeiro): a tela casa a linha por ela */
  indice: number;
  produto: string;
  nome: string | null;
  embalagem: number;
  /** quantidade digitada, quanto SOBRA do múltiplo, e a quantidade CORRIGIDA (próximo múltiplo acima) — texto decimal */
  quantidade: string;
  diferenca: string;
  correcao: string;
  /** os mesmos quatro como NÚMERO (célula de Excel); prontos aqui para a tela não converter nada */
  numeros: {
    quantidade: number;
    embalagem: number;
    diferenca: number;
    correcao: number;
  };
}

export interface ForaDosMultiplos {
  itens: ItemForaDoMultiplo[];
  /** quantos itens enviados foram conferidos (produto achado no cadastro da indústria) */
  conferidos: number;
}

/**
 * Resto da quantidade na embalagem, em texto («23» ÷ 10 → «3»; «1.5» ÷ 2 → «1.5»), por milésimos (BigInt) — a mesma régua de
 * `proximoMultiplo`. `null` quando já é múltiplo ou não há regra (embalagem ≤ 1 ou não inteira).
 */
export function restoDoMultiplo(
  quantidade: string,
  embalagem: number | null | undefined,
): string | null {
  if (proximoMultiplo(quantidade, embalagem) === null) return null;
  const m = /^(\d+)(?:\.(\d+))?$/.exec(quantidade)!;
  const milesimos = BigInt(m[1]! + (m[2] ?? "").padEnd(3, "0").slice(0, 3));
  const resto = milesimos % (BigInt(embalagem!) * 1000n);
  const s = resto.toString().padStart(4, "0");
  const frac = s.slice(-3).replace(/0+$/, "");
  return `${s.slice(0, -3)}${frac ? `.${frac}` : ""}`;
}

/**
 * `POST /orders/multiplos` (V1 `ConferenciaSection.tsx:987-1119`, «A · Múltiplos» e «P · Excel Embal.»): dos itens enviados
 * (produto + quantidade em texto decimal), devolve SÓ os que estão fora do múltiplo da embalagem do cadastro da indústria, com a
 * sobra e a quantidade corrigida (V1: `ceil(q/emb)*emb`, exatamente `proximoMultiplo`). NÃO ajusta nada: o V1 ajustava na hora e
 * abria o PDF (estranheza C.6); aqui a tela mostra a prévia e o REP confirma. Só lê `cad_prod`; não precisa do preço nem da tabela.
 */
export async function foraDosMultiplos(
  req: Request,
  corpo: Record<string, unknown>,
): Promise<ForaDosMultiplos> {
  const user = usuarioDaRequisicao(req);
  const cliente = inteiroDoCorpo(corpo.cliente, "cliente");
  const industria = inteiroDoCorpo(corpo.industria, "industria");
  const lista = corpo.itens;
  if (!Array.isArray(lista) || lista.length === 0) {
    throw entradaInvalida("Informe os itens.", "itens");
  }
  if (lista.length > LIMITE_PRODUTOS_POR_CHAMADA) {
    throw entradaInvalida(
      `Itens demais de uma vez (máximo ${LIMITE_PRODUTOS_POR_CHAMADA}).`,
      "itens",
    );
  }
  const itens = lista.map((x, i) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const produto = typeof o.produto === "string" ? o.produto.trim() : "";
    const q = canonico(
      typeof o.quantidade === "string" || typeof o.quantidade === "number"
        ? String(o.quantidade)
        : "",
    );
    if (
      produto === "" ||
      produto.length > 25 ||
      q === null ||
      !/^\d{1,9}(\.\d{1,4})?$/.test(q)
    ) {
      throw entradaInvalida(`O item ${i + 1} está inválido.`, `itens[${i}]`);
    }
    return { indice: i, produto, quantidade: q };
  });
  return emLeitura(req, async (cx) => {
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    await exigirClienteEIndustria(req, cx, escopo, user, cliente, industria);
    const codigos = [...new Set(itens.map((i) => i.produto.toUpperCase()))];
    const r = await cx.query(
      `SELECT DISTINCT ON (UPPER(TRIM(pro_codprod))) UPPER(TRIM(pro_codprod)) AS chave,
              pro_nome AS nome, pro_embalagem::text AS embalagem
         FROM cad_prod
        WHERE pro_industria = $1 AND UPPER(TRIM(pro_codprod)) = ANY($2::text[])
        ORDER BY UPPER(TRIM(pro_codprod)), pro_id`,
      [industria, codigos],
    );
    const cadastro = new Map(
      (r.rows as Record<string, string | null>[]).map((l) => [
        l.chave!,
        {
          nome: l.nome,
          embalagem:
            l.embalagem === null ? null : Number.parseInt(l.embalagem!, 10),
        },
      ]),
    );
    const fora: ItemForaDoMultiplo[] = [];
    let conferidos = 0;
    for (const it of itens) {
      const c = cadastro.get(it.produto.toUpperCase());
      if (!c) continue;
      conferidos++;
      const emb = c.embalagem;
      const prox = proximoMultiplo(it.quantidade, emb);
      if (prox === null || emb === null) continue;
      const dif = restoDoMultiplo(it.quantidade, emb)!;
      fora.push({
        indice: it.indice,
        produto: it.produto,
        nome: c.nome,
        embalagem: emb,
        quantidade: it.quantidade,
        diferenca: dif,
        correcao: prox,
        numeros: {
          quantidade: Number(it.quantidade),
          embalagem: emb,
          diferenca: Number(dif),
          correcao: Number(prox),
        },
      });
    }
    return { itens: fora, conferidos };
  });
}

/* ============================ conversão / código original → complemento ============================ */

export type TipoComplemento = "conversao" | "original";

export interface ComplementoDoProduto {
  codigo: string;
  /** o texto que vai ao complemento do item (conversão cortada em 15; código original inteiro) */
  valor: string;
}

/** Limite do complemento que a CONVERSÃO preenche (V1 `ConferenciaSection.tsx:1181`: `slice(0, 15)`). */
export const LIMITE_CONVERSAO_NO_COMPLEMENTO = 15;

export const complementoDe = (
  tipo: TipoComplemento,
  bruto: string | null,
): string => {
  const t = (bruto ?? "").trim();
  return tipo === "conversao" ? t.slice(0, LIMITE_CONVERSAO_NO_COMPLEMENTO) : t;
};

/**
 * `POST /orders/complementos` (V1 `ConferenciaSection.tsx:1178-1205`, «D · Conversão» e «C · Cód. Original»): para cada produto
 * pedido, o texto do cadastro (`pro_conversao` cortado em 15 caracteres, ou `pro_codigooriginal` inteiro) que a tela copia para o
 * complemento do item. Produto sem o dado fica de fora (a tela diz «Nenhum item possui…»). Só lê `cad_prod`.
 */
export async function complementosDosProdutos(
  req: Request,
  corpo: Record<string, unknown>,
): Promise<{ itens: ComplementoDoProduto[] }> {
  const user = usuarioDaRequisicao(req);
  const cliente = inteiroDoCorpo(corpo.cliente, "cliente");
  const industria = inteiroDoCorpo(corpo.industria, "industria");
  const tipo = corpo.tipo;
  if (tipo !== "conversao" && tipo !== "original") {
    throw entradaInvalida("Informe o tipo (conversao ou original).", "tipo");
  }
  const produtos = codigosDoCorpo(corpo.produtos);
  return emLeitura(req, async (cx) => {
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    await exigirClienteEIndustria(req, cx, escopo, user, cliente, industria);
    const coluna =
      tipo === "conversao" ? "pro_conversao" : "pro_codigooriginal";
    const r = await cx.query(
      `SELECT DISTINCT ON (UPPER(TRIM(pro_codprod))) TRIM(pro_codprod) AS codigo, ${coluna}::text AS valor
         FROM cad_prod
        WHERE pro_industria = $1 AND UPPER(TRIM(pro_codprod)) = ANY($2::text[])
        ORDER BY UPPER(TRIM(pro_codprod)), pro_id`,
      [industria, produtos],
    );
    const itens: ComplementoDoProduto[] = [];
    for (const l of r.rows as Record<string, string | null>[]) {
      const valor = complementoDe(tipo, l.valor ?? null);
      if (valor !== "") itens.push({ codigo: l.codigo!, valor });
    }
    return { itens };
  });
}

/* ============================ handlers (rotas em orders.routes.ts) ============================ */

type Fn = (req: Request) => Promise<unknown>;

/** O mesmo envelope dos demais handlers de pedido: sucesso `{success, data}`; `ErroPedido` com o corpo da RN-52; o resto = 500 sem vazar. */
const responder =
  (fn: Fn) =>
  (req: Request, res: Response): void => {
    fn(req)
      .then((data) => {
        res.status(200).json({ success: true, data });
      })
      .catch((e: unknown) => {
        if (res.headersSent) return;
        if (e instanceof ErroPedido) {
          res.status(e.http).json(corpoDeErro(e));
          return;
        }
        console.error(
          `❌ [pedido] produtividade: erro interno: ${e instanceof Error ? e.message : String(e)}`,
        );
        res
          .status(500)
          .json(
            corpoDeErro(
              new ErroPedido(
                "ERRO_INTERNO",
                "Não foi possível concluir agora. Avise o suporte se continuar.",
                500,
              ),
            ),
          );
      });
  };

const corpoDe = (req: Request): Record<string, unknown> =>
  (req.body ?? {}) as Record<string, unknown>;

export const ultimoPrecoHandler = responder((req) =>
  ultimosPrecos(req, corpoDe(req)),
);
export const multiplosHandler = responder((req) =>
  foraDosMultiplos(req, corpoDe(req)),
);
export const complementosHandler = responder((req) =>
  complementosDosProdutos(req, corpoDe(req)),
);
