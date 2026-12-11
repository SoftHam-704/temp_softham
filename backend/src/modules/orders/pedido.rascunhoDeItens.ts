/**
 * «ITENS → RASCUNHO» (R4 B1): o molde que o painel da IRIS já usava no «Criar pedido com N produtos» (`criarRascunhoDoPainel`,
 * raspa R2 item 13), extraído SEM mudar comportamento para servir também ao funil «Importar para o pedido»
 * (`importar/importar.service.ts`). Recebe a lista JÁ validada (código + quantidade decimal, sem repetidos) e:
 *   1. confere no servidor cliente na carteira e indústria permitida (`exigirClienteEIndustria`: 404 idêntico), a tabela da
 *      indústria (422) e CADA código no catálogo ativo da tabela (422 com a lista dos que faltam): nunca grava às cegas;
 *   2. monta o cabeçalho com os padrões do cliente × indústria (`defaultsDoCliente`) e os itens COM CÓDIGO e quantidade —
 *      SEM preço: quem dá o preço é o motor único, quando o editor abre o rascunho (nada de preço vindo do navegador);
 *   3. grava pelo serviço de rascunho (`salvarRascunho`: travas de escrita de pedido, D-22 sem número), com o `id` escolhido
 *      pela tela tornando o clique idempotente (repetir devolve o MESMO rascunho).
 * A origem (`rsc_origem`) diz QUEM preparou a lista: `iris` (painel) ou `importacao` (funil de importação).
 */
import type { Request } from "express";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../shared/scope";
import { COLUNAS_DESCONTO_CABECALHO } from "./pedido.regras";
import * as repo from "./pedido.repositorio";
import {
  defaultsDoCliente,
  emLeitura,
  usuarioDaRequisicao,
} from "./pedido.leitura";
import { exigirClienteEIndustria, salvarRascunho } from "./pedido.service";
import { ErroPedido, type Rascunho } from "./pedido.tipos";
import { quantidadeBR } from "./pedido.recomprar";

/** Percentual do banco (`12.5`) → texto do cabeçalho do rascunho (`12,50`), como a janela o grava. */
const percentualDoRascunho = (t: string | null | undefined): string => {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(t ?? "0").trim());
  if (!m) return "0,00";
  return `${m[1]}${m[2]!.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${(m[3] ?? "").padEnd(2, "0")}`;
};

export interface ItensDoRascunho {
  cliente: number;
  industria: number;
  tabela: string;
  /** já validados pelo chamador: código (sem repetidos) e quantidade decimal positiva (`canonico`) */
  itens: { produto: string; quantidade: string }[];
  /** uuid escolhido pela tela (criação idempotente) */
  id?: string;
  origem: "iris" | "importacao";
  /** prefixo da `chave` de cada item no conteúdo (`iris1`, `imp1`…) */
  prefixoChave: string;
}

export async function criarRascunhoDeItens(
  req: Request,
  p: ItensDoRascunho,
): Promise<Rascunho> {
  const user = usuarioDaRequisicao(req);
  const { cliente, industria, tabela } = p;
  const base = await emLeitura(req, async (cx) => {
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
    const catalogo = await repo.produtosDaTabelaComPreco(cx, industria, tabela);
    const porCodigo = new Map(
      catalogo.map((x) => [x.codigo.trim().toUpperCase(), x]),
    );
    const fora = p.itens
      .filter((i) => !porCodigo.has(i.produto.toUpperCase()))
      .map((i) => i.produto);
    if (fora.length > 0) {
      throw new ErroPedido(
        "ITEM_FORA_DA_TABELA",
        `Estes produtos não estão ativos na tabela ${tabela}: ${fora.join(", ")}.`,
        422,
      );
    }
    const cli = (
      await cx.query(
        `SELECT COALESCE(NULLIF(btrim(cli_nomred), ''), cli_nome) AS nome, cli_cnpj AS cnpj,
                concat_ws(' / ', NULLIF(btrim(cli_cidade), ''), NULLIF(btrim(cli_uf), '')) AS cidade
           FROM clientes WHERE cli_codigo = $1`,
        [cliente],
      )
    ).rows[0] as
      | { nome: string | null; cnpj: string | null; cidade: string | null }
      | undefined;
    return { ind, cli, porCodigo };
  });

  const padrao = await defaultsDoCliente(req, cliente, industria);
  const conteudo = {
    v: 1,
    modo: "novo",
    reg: {
      id: "",
      situacao: "",
      industria: String(industria),
      industriaNome: base.ind.nomeIndustria,
      cliente: String(cliente),
      clienteNome: base.cli?.nome ?? String(cliente),
      clienteCnpj: base.cli?.cnpj ?? "",
      clienteCidade: base.cli?.cidade ?? "",
      tabela,
      condpag: padrao.ped_condpag ?? "",
      tipofrete: padrao.ped_tipofrete,
      oc: "",
      comprador: padrao.ped_comprador ?? "",
      obs: "",
      data: "",
      pedindustria: "",
      transp: padrao.ped_transp ? String(padrao.ped_transp) : "",
      ...Object.fromEntries(
        COLUNAS_DESCONTO_CABECALHO.map((col, i) => [
          `d${i + 1}`,
          percentualDoRascunho(padrao.descontos[col]),
        ]),
      ),
      add: "",
      especial: "",
    },
    itens: p.itens.map((i, k) => ({
      chave: `${p.prefixoChave}${k + 1}`,
      produto: base.porCodigo.get(i.produto.toUpperCase())!.codigo.trim(),
      nome: base.porCodigo.get(i.produto.toUpperCase())!.nome ?? undefined,
      quantidade: quantidadeBR(i.quantidade),
    })),
    removidos: [],
  };
  return salvarRascunho(req, {
    tipo: "novo",
    conteudo,
    ...(p.id !== undefined ? { idNovo: p.id } : {}),
    origem: p.origem,
  });
}
