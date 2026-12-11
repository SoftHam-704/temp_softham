/**
 * FUNIL «IMPORTAR PARA O PEDIDO» — SERVIDOR (R4 B1, plano `war-games/inventario-v2-100/R4-PLANO.md` §2).
 *
 *   POST /orders/importar/casar     (LEITURA, transação READ ONLY): linhas cruas (código, descrição, quantidade, preço do
 *                                   arquivo) → cada linha casada, aproximada, não encontrada ou inválida, com o MOTIVO; os
 *                                   itens consolidados (repetidos marcados) e o preço do MOTOR de cada produto.
 *   POST /orders/importar/rascunho  (ESCRITA): as MESMAS linhas + as aproximadas que o REP marcou → o servidor casa de novo
 *                                   (nada do navegador é confiado) e cria o RASCUNHO com origem `importacao` pelo molde
 *                                   «itens → rascunho» (`criarRascunhoDeItens`). Idempotente pelo `id` do corpo ou pela
 *                                   `Idempotency-Key` (uuid): repetir devolve o MESMO rascunho.
 *
 * Quem lê o arquivo (colar colunas, TXT/CSV/XLSX, XML de NF-e) é a janela (B2): o servidor recebe LINHAS, como o próprio V1
 * fazia no lote (`smart-importer.controller.ts:508-511`). As regras de casamento e de leitura estão em `importar.casador.ts`.
 *
 * Regras (aplicar, plano §2.3): carteira e indústria pelo MESMO caminho das outras rotas de pedido (`exigirClienteEIndustria`:
 * 404 idêntico para fora da carteira); preço SEMPRE do motor (`resolverPrecos`, o mesmo cálculo do item) e o do arquivo só
 * como divergência; teto de 1.000 linhas; linha inválida é erro EXPLÍCITO (o rascunho recusa enquanto houver uma); linha não
 * encontrada NÃO some (volta na resposta, para a fila de identificação e o «baixar não encontrados»).
 */
import type { Request } from "express";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../../shared/scope";
import { brlTexto, idDeRascunhoValido, inteiroDoCorpo } from "../pedido.regras";
import * as repo from "../pedido.repositorio";
import { emLeitura, usuarioDaRequisicao } from "../pedido.leitura";
import {
  exigirClienteEIndustria,
  exigirTenantDeEscrita,
} from "../pedido.service";
import { resolverPrecos } from "../pedido.consultaCliente";
import { quantidadeBR } from "../pedido.recomprar";
import { criarRascunhoDeItens } from "../pedido.rascunhoDeItens";
import { ErroPedido, type Rascunho } from "../pedido.tipos";
import {
  casarCodigo,
  codigoDaLinha,
  consolidar,
  indexarCatalogo,
  LIMITE_LINHAS_DO_IMPORTAR,
  precoDiverge,
  precoDoArquivo,
  quantidadeDoArquivo,
  REGRA_DO_REPETIDO,
  TAMANHO_MAXIMO_DO_CODIGO,
  TEXTO_DA_REGRA,
} from "./importar.casador";
import { catalogoDoImportar, deParaDoCliente } from "./importar.repositorio";

/** Origem do rascunho criado pelo funil (CHECK `rsc_origem`: só rascunho NOVO). */
export const ORIGEM_DO_RASCUNHO_DA_IMPORTACAO = "importacao" as const;

export interface CorpoDoImportar {
  cliente?: unknown;
  industria?: unknown;
  tabela?: unknown;
  /** `[{ codigo, quantidade, descricao?, preco? }]`, na ordem do arquivo */
  linhas?: unknown;
  /** números das linhas APROXIMADAS que o REP marcou para entrar (1 = primeira linha) */
  aceitos?: unknown;
  /** uuid escolhido pela tela (criação idempotente do rascunho) */
  id?: unknown;
}

export type EstadoDaLinha =
  "casado" | "aproximado" | "nao_encontrado" | "invalida";

export interface LinhaCasada {
  /** posição no arquivo (1 = primeira) */
  linha: number;
  codigo: string | null;
  descricao: string | null;
  /** quantidade decimal (`12.5`) e pronta para exibir (`12,5`); `null` quando inválida */
  quantidade: string | null;
  quantidade_txt: string | null;
  estado: EstadoDaLinha;
  regra: string | null;
  regra_txt: string | null;
  /** produto SEMPRE com código */
  produto: { codigo: string; nome: string | null } | null;
  /** por que não casou / por que é inválida (palavras do REP) */
  motivo: string | null;
  /** preço unitário do MOTOR para este cliente nesta tabela (o mesmo cálculo do item) */
  preco: string | null;
  preco_txt: string | null;
  preco_arquivo: string | null;
  preco_arquivo_txt: string | null;
  /** o preço do arquivo difere do motor (meio centavo ou mais) */
  preco_diverge: boolean;
  /** aproximado marcado pelo REP (entra no rascunho) */
  aceito: boolean;
  /** o mesmo produto aparece em outra linha que entra (consolidado em `itens`) */
  repetido: boolean;
}

export interface ItemDaImportacao {
  produto: string;
  nome: string | null;
  quantidade: string;
  quantidade_txt: string;
  linhas: number[];
  /** quantidades de origem (pt-BR) quando o produto se repetiu; vazio quando não */
  quantidades_txt: string[];
  repetido: boolean;
  preco: string | null;
  preco_txt: string | null;
}

export interface ResultadoDoCasar {
  tabela: string;
  /** como o repetido foi consolidado, em palavras do REP */
  regra_do_repetido: string;
  linhas: LinhaCasada[];
  /** o que entra no rascunho: casados + aproximados marcados, consolidados por produto */
  itens: ItemDaImportacao[];
  resumo: {
    linhas: number;
    casados: number;
    aproximados: number;
    aceitos: number;
    nao_encontrados: number;
    invalidas: number;
    repetidos: number;
    itens: number;
  };
}

const TEXTO_DO_REPETIDO = {
  ultima: "produto repetido: vale a última quantidade do arquivo",
  soma: "produto repetido: as quantidades foram somadas",
} as const;

const entradaInvalida = (campo: string, mensagem: string): ErroPedido =>
  new ErroPedido(
    "ENTRADA_INVALIDA",
    `O campo ${campo} está inválido: ${mensagem}`,
    400,
    { campos: [{ campo, mensagem }] },
  );

interface LinhaCrua {
  codigo: string | null;
  descricao: string | null;
  quantidade: unknown;
  preco: unknown;
}

/** Formato do corpo (antes de qualquer banco): 400 com o campo. */
function lerCorpo(corpo: CorpoDoImportar): {
  cliente: number;
  industria: number;
  tabela: string;
  linhas: LinhaCrua[];
  aceitos: Set<number>;
} {
  const cliente = inteiroDoCorpo(corpo.cliente, "cliente");
  const industria = inteiroDoCorpo(corpo.industria, "industria");
  const tabela = typeof corpo.tabela === "string" ? corpo.tabela.trim() : "";
  if (tabela === "")
    throw entradaInvalida("tabela", "informe a tabela de preços.");
  if (!Array.isArray(corpo.linhas) || corpo.linhas.length === 0)
    throw entradaInvalida("linhas", "informe ao menos uma linha.");
  if (corpo.linhas.length > LIMITE_LINHAS_DO_IMPORTAR)
    throw entradaInvalida(
      "linhas",
      `no máximo ${LIMITE_LINHAS_DO_IMPORTAR.toLocaleString("pt-BR")} linhas por importação (vieram ${corpo.linhas.length.toLocaleString("pt-BR")}).`,
    );
  const linhas = (corpo.linhas as unknown[]).map((b): LinhaCrua => {
    const o =
      b !== null && typeof b === "object" && !Array.isArray(b)
        ? (b as Record<string, unknown>)
        : {};
    const d = typeof o.descricao === "string" ? o.descricao.trim() : "";
    return {
      codigo: codigoDaLinha(o.codigo),
      descricao: d === "" ? null : d.slice(0, 200),
      quantidade: o.quantidade,
      preco: o.preco,
    };
  });
  const aceitos = new Set<number>();
  if (corpo.aceitos !== undefined) {
    if (!Array.isArray(corpo.aceitos))
      throw entradaInvalida("aceitos", "informe a lista de linhas marcadas.");
    for (const a of corpo.aceitos as unknown[]) {
      if (
        !Number.isInteger(a) ||
        (a as number) < 1 ||
        (a as number) > linhas.length
      )
        throw entradaInvalida(
          "aceitos",
          `a linha marcada ${String(a)} não existe nesta importação.`,
        );
      aceitos.add(a as number);
    }
  }
  return { cliente, industria, tabela, linhas, aceitos };
}

/**
 * `POST /orders/importar/casar`: casa cada linha com o catálogo da indústria (só LÊ). Também serve para a tela recalcular
 * a prévia depois que o REP marca aproximados (`aceitos`): a consolidação e os avisos são do servidor, nunca da tela.
 */
export async function casarImportacao(
  req: Request,
  corpo: CorpoDoImportar,
): Promise<ResultadoDoCasar> {
  const user = usuarioDaRequisicao(req);
  const { cliente, industria, tabela, linhas, aceitos } = lerCorpo(corpo);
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
    const cat = indexarCatalogo(
      await catalogoDoImportar(cx, industria, tabela),
      tabela,
    );
    const dePara = await deParaDoCliente(
      cx,
      cliente,
      industria,
      linhas
        .map((l) => l.codigo)
        .filter(
          (c): c is string =>
            c !== null && c.length <= TAMANHO_MAXIMO_DO_CODIGO,
        ),
    );

    // 1. casamento + leitura da quantidade, linha a linha
    const saida: (LinhaCasada & { proId: number | null })[] = linhas.map(
      (l, i) => {
        const base: LinhaCasada & { proId: number | null } = {
          linha: i + 1,
          codigo: l.codigo,
          descricao: l.descricao,
          quantidade: null,
          quantidade_txt: null,
          estado: "invalida",
          regra: null,
          regra_txt: null,
          produto: null,
          motivo: null,
          preco: null,
          preco_txt: null,
          preco_arquivo: precoDoArquivo(l.preco),
          preco_arquivo_txt: null,
          preco_diverge: false,
          aceito: false,
          repetido: false,
          proId: null,
        };
        base.preco_arquivo_txt =
          base.preco_arquivo === null ? null : brlTexto(base.preco_arquivo);
        if (l.codigo === null)
          return { ...base, motivo: "linha sem código de produto" };
        if (l.codigo.length > TAMANHO_MAXIMO_DO_CODIGO)
          return {
            ...base,
            motivo: `código com mais de ${TAMANHO_MAXIMO_DO_CODIGO} caracteres`,
          };
        const c = casarCodigo(l.codigo, cat, dePara.get(l.codigo));
        const qtd = quantidadeDoArquivo(l.quantidade);
        const comProduto =
          c.estado === "nao_encontrado"
            ? base
            : {
                ...base,
                regra: c.regra,
                regra_txt: TEXTO_DA_REGRA[c.regra],
                produto: {
                  codigo: c.produto.codigo.trim(),
                  nome: c.produto.nome,
                },
                proId: c.produto.proId,
              };
        // não encontrado continua não encontrado (vai à fila), com o problema da quantidade junto no motivo
        if (c.estado === "nao_encontrado")
          return {
            ...base,
            estado: "nao_encontrado",
            motivo: qtd.ok ? c.motivo : `${c.motivo}; ${qtd.motivo}`,
            ...(qtd.ok
              ? {
                  quantidade: qtd.valor,
                  quantidade_txt: quantidadeBR(qtd.valor),
                }
              : {}),
          };
        // produto achado com quantidade inválida = erro explícito da linha (o V1 virava 1 em silêncio)
        if (!qtd.ok) return { ...comProduto, motivo: qtd.motivo };
        return {
          ...comProduto,
          quantidade: qtd.valor,
          quantidade_txt: quantidadeBR(qtd.valor),
          estado: c.estado,
        };
      },
    );

    // 2. preço do MOTOR para cada produto casado/aproximado (uma passada, o mesmo cálculo do item); sem preço = não encontrado
    const ids = [
      ...new Set(
        saida
          .filter((l) => l.estado === "casado" || l.estado === "aproximado")
          .map((l) => l.proId!),
      ),
    ];
    if (ids.length > 0) {
      const { itens: precos } = await resolverPrecos(cx, {
        cliente,
        industria,
        tabela,
        usaMenorPreco: ind.usaMenorPreco,
        doPedido: {},
        produtos: await repo.produtosPorIdComPreco(cx, industria, tabela, ids),
      });
      const porCodigo = new Map(
        precos.map((p) => [p.codigo.trim().toUpperCase(), p]),
      );
      for (const l of saida) {
        if (l.estado !== "casado" && l.estado !== "aproximado") continue;
        const p = porCodigo.get(l.produto!.codigo.toUpperCase());
        if (!p || p.preco === null) {
          l.estado = "nao_encontrado";
          l.motivo = p?.motivo ?? `sem preço na tabela ${tabela}`;
          continue;
        }
        l.preco = p.preco;
        l.preco_txt = p.preco_txt;
        l.preco_diverge =
          l.preco_arquivo !== null && precoDiverge(l.preco_arquivo, p.preco);
      }
    }

    // 3. as marcas do REP só valem sobre APROXIMADO (marca em outra coisa = a prévia dele está velha: 422, nada some)
    const marcasInvalidas = [...aceitos].filter(
      (n) => saida[n - 1]!.estado !== "aproximado",
    );
    if (marcasInvalidas.length > 0) {
      throw new ErroPedido(
        "MARCA_INVALIDA",
        `Só se marca produto aproximado. Linha(s) ${marcasInvalidas.join(", ")} não são aproximadas: refaça a prévia.`,
        422,
        {
          campos: marcasInvalidas.map((n) => ({
            campo: `aceitos`,
            mensagem: `linha ${n}: ${saida[n - 1]!.estado === "casado" ? "já está casada" : "não é aproximada"}`,
          })),
        },
      );
    }
    for (const n of aceitos) saida[n - 1]!.aceito = true;

    // 4. o que entra: casados + aproximados marcados, consolidados por produto (repetidos marcados)
    const entram = saida.filter(
      (l) => l.estado === "casado" || (l.estado === "aproximado" && l.aceito),
    );
    const consolidados = consolidar(
      entram.map((l) => ({
        linha: l.linha,
        codigo: l.produto!.codigo,
        quantidade: l.quantidade!,
      })),
    );
    const porProduto = new Map(
      entram.map((l) => [l.produto!.codigo.toUpperCase(), l]),
    );
    for (const c of consolidados) {
      if (!c.repetido) continue;
      for (const n of c.linhas) saida[n - 1]!.repetido = true;
    }
    const itens: ItemDaImportacao[] = consolidados.map((c) => {
      const l = porProduto.get(c.codigo.toUpperCase())!;
      return {
        produto: c.codigo,
        nome: l.produto!.nome,
        quantidade: c.quantidade,
        quantidade_txt: quantidadeBR(c.quantidade),
        linhas: c.linhas,
        quantidades_txt: c.quantidades.map(quantidadeBR),
        repetido: c.repetido,
        preco: l.preco,
        preco_txt: l.preco_txt,
      };
    });

    const conta = (e: EstadoDaLinha): number =>
      saida.filter((l) => l.estado === e).length;
    return {
      tabela,
      regra_do_repetido: TEXTO_DO_REPETIDO[REGRA_DO_REPETIDO],
      linhas: saida.map(({ proId: _p, ...l }) => l),
      itens,
      resumo: {
        linhas: saida.length,
        casados: conta("casado"),
        aproximados: conta("aproximado"),
        aceitos: aceitos.size,
        nao_encontrados: conta("nao_encontrado"),
        invalidas: conta("invalida"),
        repetidos: consolidados.filter((c) => c.repetido).length,
        itens: itens.length,
      },
    };
  });
}

export interface ResultadoDoRascunhoDaImportacao {
  rascunho: Rascunho;
  /** o que ficou de fora (não encontrado), para a fila de identificação — nada some */
  fora: LinhaCasada[];
  itens: ItemDaImportacao[];
  resumo: ResultadoDoCasar["resumo"];
}

/**
 * `POST /orders/importar/rascunho`: casa de novo no servidor e cria o rascunho (origem `importacao`). Trava de escrita de
 * pedido ANTES de qualquer leitura (403 barato); linha inválida = 422 com cada linha (nada gravado); nenhum item = 422.
 * `chave` = a `Idempotency-Key` do cabeçalho (uuid), alternativa ao `id` do corpo; as duas diferentes = 400.
 */
export async function criarRascunhoDaImportacao(
  req: Request,
  corpo: CorpoDoImportar,
  chave?: string,
): Promise<ResultadoDoRascunhoDaImportacao> {
  exigirTenantDeEscrita(req);
  if (corpo.id !== undefined && !idDeRascunhoValido(corpo.id))
    throw entradaInvalida("id", "o identificador do rascunho está inválido.");
  if (chave !== undefined && !idDeRascunhoValido(chave))
    throw entradaInvalida(
      "Idempotency-Key",
      "a chave de envio deve ser um UUID.",
    );
  const doCorpo =
    typeof corpo.id === "string" ? corpo.id.toLowerCase() : undefined;
  const doCabecalho = chave?.toLowerCase();
  if (doCorpo && doCabecalho && doCorpo !== doCabecalho)
    throw entradaInvalida(
      "id",
      "o identificador do corpo difere da Idempotency-Key.",
    );
  const id = doCorpo ?? doCabecalho;

  const r = await casarImportacao(req, corpo);
  const invalidas = r.linhas.filter((l) => l.estado === "invalida");
  if (invalidas.length > 0) {
    throw new ErroPedido(
      "LINHAS_INVALIDAS",
      `${invalidas.length} linha(s) precisam de correção antes de criar o rascunho (ex.: linha ${invalidas[0]!.linha}: ${invalidas[0]!.motivo}).`,
      422,
      {
        campos: invalidas.map((l) => ({
          campo: `linhas[${l.linha}]`,
          mensagem: `linha ${l.linha}: ${l.motivo}`,
        })),
      },
    );
  }
  if (r.itens.length === 0) {
    throw new ErroPedido(
      "NADA_A_IMPORTAR",
      "Nenhum produto casado ou marcado para entrar no pedido.",
      422,
    );
  }
  const { cliente, industria, tabela } = lerCorpo(corpo);
  const rascunho = await criarRascunhoDeItens(req, {
    cliente,
    industria,
    tabela,
    itens: r.itens.map((i) => ({
      produto: i.produto,
      quantidade: i.quantidade,
    })),
    ...(id !== undefined ? { id } : {}),
    origem: ORIGEM_DO_RASCUNHO_DA_IMPORTACAO,
    prefixoChave: "imp",
  });
  return {
    rascunho,
    fora: r.linhas.filter((l) => l.estado === "nao_encontrado"),
    itens: r.itens,
    resumo: r.resumo,
  };
}
