/**
 * ARQUIVO PARA O PORTAL DA INDÚSTRIA — a LEITURA do pedido e o que as duas rotas devolvem (onda R4, fase A1).
 *
 *   GET /orders/:pedido/:industria/portal/info → o formato da indústria do pedido (ou «não tem»), o nome do arquivo, os
 *                                               avisos (textos prontos) e a versão do pedido (o registro do envio usa);
 *   GET /orders/:pedido/:industria/portal      → o arquivo (blob autenticado, como o PDF: nada de token na URL).
 *
 * Só LÊ (transação READ ONLY) com as mesmas travas do `GET /orders/:p/:i`: tenant de leitura V2, escopo de carteira e
 * `exigirPedidoVisivel` (pedido alheio = 404 idêntico). A chave é `(pedido, indústria)` no cabeçalho E nos itens (o V1
 * buscava só pelo número). Nada é gravado: nem no banco, nem em disco. O registro «enviei pelo portal» é a rota de envio
 * que já existe (canal `arquivo_portal`), atrás do interruptor de escrita de pedido.
 */
import type { Request } from "express";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../../shared/scope";
import type { Cx } from "../pedido.repositorio";
import {
  emTransacao,
  exigirPedidoVisivel,
  exigirTenantDeLeituraV2,
  validarChave,
} from "../pedido.service";
import { ErroPedido } from "../pedido.tipos";
import { dataBRdoISO } from "./portal.apoio";
import {
  formatoDaIndustria,
  type ArquivoDoPortal,
  type AvisoDoPortal,
  type DadosDoPortal,
  type ItemDoPortal,
} from "./portal.formatos";

export interface PedidoParaPortal extends DadosDoPortal {
  versao: number;
  for_nomered: string | null;
  for_nome: string | null;
}

/**
 * Cabeçalho e itens num SÓ comando (uma fotografia: o pedido não muda entre um e outro). Itens na ordem do V1
 * (`ORDER BY ite_seq`), com `ite_lancto` de desempate. Quantidade como TEXTO (`ite_quant::text`): o formato decide se é
 * inteira, sem passar por número JS.
 */
export async function lerPedidoParaPortal(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<PedidoParaPortal | null> {
  const r = await cx.query(
    `SELECT p.ped_pedido, p.ped_cliind, p.ped_condpag, p.ped_obs, p.ped_versao::text AS versao,
            p.ped_tabela, p.ped_totliq::text AS ped_totliq, p.ped_totbruto::text AS ped_totbruto,
            c.cli_cnpj, c.cli_nome, c.cli_endereco, c.cli_bairro, c.cli_cep, c.cli_cidade, c.cli_uf,
            t.tra_cgc, t.tra_nome, f.for_nomered, f.for_nome, f.for_codrep::text AS for_codrep,
            e.emp_nome, e.emp_cnpj, e.emp_fones, v.ven_nome, v.ven_email, v.ven_fone1,
            COALESCE((SELECT json_agg(json_build_object('codigo', i.ite_produto, 'quantidade', i.ite_quant::text,
                                                        'descricao', i.ite_nomeprod, 'preco_unit', i.ite_puni::text,
                                                        'preco_liq', i.ite_puniliq::text, 'total_bruto', i.ite_totbruto::text,
                                                        'seq', i.ite_seq::text)
                                      ORDER BY i.ite_seq, i.ite_lancto)
                        FROM itens_ped i
                       WHERE i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria), '[]'::json) AS itens
       FROM pedidos p
       LEFT JOIN clientes c ON c.cli_codigo = p.ped_cliente
       LEFT JOIN transportadora t ON t.tra_codigo = p.ped_transp
       LEFT JOIN fornecedores f ON f.for_codigo = p.ped_industria
       LEFT JOIN vendedores v ON v.ven_codigo = p.ped_vendedor
       LEFT JOIN LATERAL (SELECT emp_nome, emp_cnpj, emp_fones FROM empresa_status ORDER BY emp_id LIMIT 1) e ON true
      WHERE p.ped_pedido = $1 AND p.ped_industria = $2`,
    [pedido, industria],
  );
  const l = r.rows[0] as
    | (Omit<PedidoParaPortal, "versao" | "itens" | "rep"> & {
        versao: string | null;
        itens: ItemDoPortal[] | null;
        emp_nome: string | null;
        emp_cnpj: string | null;
        emp_fones: string | null;
        ven_nome: string | null;
        ven_email: string | null;
        ven_fone1: string | null;
      })
    | undefined;
  if (!l) return null;
  return {
    ped_pedido: l.ped_pedido,
    ped_cliind: l.ped_cliind,
    ped_condpag: l.ped_condpag,
    ped_obs: l.ped_obs,
    cli_cnpj: l.cli_cnpj,
    tra_cgc: l.tra_cgc,
    for_nomered: l.for_nomered,
    for_nome: l.for_nome,
    ped_tabela: l.ped_tabela,
    ped_totliq: l.ped_totliq,
    ped_totbruto: l.ped_totbruto,
    cli_nome: l.cli_nome,
    cli_endereco: l.cli_endereco,
    cli_bairro: l.cli_bairro,
    cli_cep: l.cli_cep,
    cli_cidade: l.cli_cidade,
    cli_uf: l.cli_uf,
    tra_nome: l.tra_nome,
    for_codrep: l.for_codrep,
    rep: {
      nome: l.emp_nome,
      cnpj: l.emp_cnpj,
      contato: l.ven_nome,
      telefone: l.ven_fone1 ?? l.emp_fones,
      email: l.ven_email,
    },
    agora: new Date(),
    versao: Number.parseInt(l.versao ?? "0", 10) || 0,
    itens: (l.itens ?? []).map((i) => ({
      codigo: i.codigo,
      quantidade: i.quantidade,
      descricao: i.descricao,
      preco_unit: i.preco_unit,
      preco_liq: i.preco_liq,
      total_bruto: i.total_bruto,
      seq: i.seq,
    })),
  };
}

export interface InfoDoPortal {
  /** `null` = a indústria do pedido não tem arquivo de portal */
  formato: {
    id: string;
    rotulo: string;
    extensao: string;
    conferido_txt: string;
  } | null;
  /** frase pronta da tela */
  mensagem: string;
  /** nome do arquivo que o download entrega */
  arquivo: string | null;
  pode_baixar: boolean;
  avisos: AvisoDoPortal[];
  itens: number;
  /** versão do pedido lida junto (If-Match do registro do envio) */
  versao: number;
}

/** Monta o que as rotas devolvem a partir do pedido lido. Puro (os testes chamam direto). */
export function montarPortal(p: PedidoParaPortal): {
  info: InfoDoPortal;
  arquivo: ArquivoDoPortal | null;
} {
  const { formato, ambiguos } = formatoDaIndustria({
    nomered: p.for_nomered,
    nome: p.for_nome,
  });
  if (!formato) {
    return {
      arquivo: null,
      info: {
        formato: null,
        mensagem:
          ambiguos.length > 1
            ? `O cadastro desta indústria casa com mais de um formato de portal (${ambiguos.join(", ")}); nenhum arquivo foi gerado. Avise a SoftHam.`
            : "Esta indústria não tem arquivo de portal.",
        arquivo: null,
        pode_baixar: false,
        avisos: [],
        itens: p.itens.length,
        versao: p.versao,
      },
    };
  }
  const arquivo = formato.montar(p);
  const bloqueado = arquivo.avisos.some((a) => a.bloqueia);
  return {
    arquivo,
    info: {
      formato: {
        id: formato.id,
        rotulo: formato.rotulo,
        extensao: formato.extensao,
        conferido_txt: `Formato conferido com o do sistema anterior em ${dataBRdoISO(formato.conferidoEm)}.`,
      },
      mensagem: bloqueado
        ? `O arquivo do portal da ${formato.rotulo} não pode sair assim: corrija o pedido antes.`
        : `Arquivo ${formato.extensao.toUpperCase()} para subir no portal da ${formato.rotulo}.`,
      arquivo: arquivo.nome,
      pode_baixar: !bloqueado,
      avisos: arquivo.avisos,
      itens: p.itens.length,
      versao: p.versao,
    },
  };
}

/** Lê o pedido com as travas de leitura do pedido V2 e monta o portal. 404 idêntico para pedido inexistente ou alheio. */
export async function portalDoPedido(
  req: Request,
  chave: { pedido: string; industria: number | string },
): Promise<ReturnType<typeof montarPortal>> {
  const user = exigirTenantDeLeituraV2(req);
  const k = validarChave(chave);
  const p = await emTransacao(req, async (cx) => {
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
    return lerPedidoParaPortal(cx, k.pedido, k.industria);
  });
  if (!p)
    throw new ErroPedido(
      "PEDIDO_NAO_ENCONTRADO",
      "Pedido não encontrado.",
      404,
    );
  return montarPortal(p);
}

/** O arquivo para o download, ou o erro com o texto pronto: sem formato (422) ou bloqueado por aviso (422). */
export function arquivoParaBaixar(
  m: ReturnType<typeof montarPortal>,
): ArquivoDoPortal {
  if (!m.arquivo)
    throw new ErroPedido("SEM_ARQUIVO_DE_PORTAL", m.info.mensagem, 422);
  const bloqueio = m.arquivo.avisos.find((a) => a.bloqueia);
  if (bloqueio)
    throw new ErroPedido("ARQUIVO_DE_PORTAL_BLOQUEADO", bloqueio.mensagem, 422);
  return m.arquivo;
}

/** Os bytes do download: planilha pronta, ou o texto na codificação do formato (o V1 mandava TXT em ISO-8859-1). */
export function bytesDoArquivo(a: ArquivoDoPortal): Buffer {
  const c = typeof a.conteudo === "function" ? a.conteudo() : a.conteudo;
  return Buffer.isBuffer(c) ? c : Buffer.from(c, a.codificacao ?? "utf8");
}
