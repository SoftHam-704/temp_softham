/**
 * FOLHA DE IMPRESSÃO NO NAVEGADOR — modelos 13 (paisagem) e 1 (retrato) do V1 (raspa R2, item 4).
 *
 * O REP imprime pelo navegador; o servidor entrega a «folha» PRONTA, tudo TEXTO formatado: a tela só desenha. Reusa o leitor
 * do documento (`lerDadosDoDocumento`: a mesma leitura do PDF — nada de segunda leitura divergente), a formatação BR
 * (`documento.formatacao`) e os logotipos com limite/redução (`montarDocumento`). NÃO é o PDF do servidor e NÃO mexe no código
 * de conferência do envio (o e-mail à indústria usa aquele documento).
 *
 * Fonte V1 (E:\Sistemas_ia\RepOne, `src/modules/pedidos/pages/OrderPdfReport.tsx`, «OPR»):
 *   cabeçalho OPR:1030-1131 · cliente OPR:1139-1227 e 3806-3842 (só do 13) · cobrança/transportadora OPR:1254-1321 ·
 *   observações OPR:90-94, 1322-1334 · itens do 13 OPR:301-380 e do 1 OPR:2037-2112 · totais OPR:2226-2288 e 1337-1385 ·
 *   agrupamento OPR:968-1014 · ordenação (backend V1) orders.controller.ts:970 · Excel `exportOrderToExcel.ts`.
 *
 * Vocabulário (lei VENDAS): nada aqui lê nem imprime percentual/valor de comissão (RN-ENV-P4).
 * Contas de dinheiro: SÓ aqui, em decimal exato (BigInt); a tela nunca calcula.
 */
import type { Request } from "express";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../../shared/scope";
import { colunaExiste } from "../../../shared/catalogo";
import type { Cx, Linha } from "../pedido.repositorio";
import {
  emTransacao,
  exigirPedidoVisivel,
  exigirTenantDeLeituraV2,
  validarChave,
} from "../pedido.service";
import { ErroPedido } from "../pedido.tipos";
import {
  arredondar2,
  cepBR,
  cnpjOuCpfBR,
  dataBR,
  dataHoraBR,
  descontosBR,
  descontosDosD,
  dinheiroBR,
  limpo,
  quantidadeBR,
} from "./documento.formatacao";
import { presetDe } from "./documento.formato";
import { montarDocumento } from "./documento.fotografia";
import { lerDadosDoDocumento, type DadosDocumento } from "./documento.leitor";

/* ================================== tipos =================================== */

export type ModeloV1 = 13 | 1;
export type OrdemV1 = "digitacao" | "codigo" | "alfabetica";
export const MODELOS_V1: readonly ModeloV1[] = [13, 1];

export interface CampoFolha {
  rotulo: string;
  valor: string;
  /** peso relativo na linha (como o `flex` do V1) */
  peso?: number;
  /** valor em vermelho (o V1 só pinta de vermelho o que quer chamar atenção) */
  vermelho?: boolean;
  rotuloVermelho?: boolean;
  forte?: boolean;
  sublinhado?: boolean;
  azul?: boolean;
}

export interface ColunaFolha {
  id: string;
  titulo: string;
  alinhar: "left" | "right" | "center";
  /** % da largura útil; `null` = a coluna que cresce (descrição) */
  largura: number | null;
  codigo?: boolean;
}

export interface LinhaFolha {
  celulas: string[];
  /** V1 modelo 1: sub-linha COMPL./ORIG./aplicação sob o item */
  sublinha: { compl: string; orig: string; aplicacao: string } | null;
}

export interface GrupoFolha {
  /** faixa «PRECO FECHADO …» / «PRECO COM DESCONTO …» antes do grupo (só com a política de menor preço e pedido misto) */
  categoria: string | null;
  /** texto dos descontos (ou «Preço de Tabela») */
  descontos: string;
  /** nome do grupo de produtos; `null` = GERAL */
  grupo: string | null;
  linhas: LinhaFolha[];
  /** alinhado às colunas; `""` onde não há subtotal */
  subtotal: string[];
}

export interface FolhaV1 {
  modelo: ModeloV1;
  orientacao: "paisagem" | "retrato";
  titulo: string;
  numero: string;
  gerado_em: string;
  cabecalho: {
    nome: string;
    linhas: string[];
    logo_rep: string | null;
    logo_industria: string | null;
  };
  /** barra de informação: colunas, cada uma com seus campos (13: 4 colunas; 1: 3 células de um campo) */
  barra: CampoFolha[][];
  cliente: { titulo: string; linhas: CampoFolha[][] };
  cobranca: { titulo: string; linhas: CampoFolha[][] } | null;
  transportadora: { titulo: string; linhas: CampoFolha[][] };
  observacoes: {
    titulo: string;
    pedido_industria: string | null;
    texto: string;
  };
  colunas: ColunaFolha[];
  grupos: GrupoFolha[];
  /** 13: as caixas (título + valor); 1: a coluna da esquerda */
  totais: CampoFolha[];
  /** 1: a coluna do meio (itens, quantidade) */
  totais_qtd: CampoFolha[];
  vendedor: string | null;
}

/** Linha do Excel: números como TEXTO decimal com ponto (a tela só os põe na célula com formato). */
export type LinhaExcel =
  | { tipo: "categoria"; texto: string; fechado: boolean }
  | { tipo: "grupo"; texto: string }
  | {
      tipo: "item";
      codigo: string;
      descricao: string;
      /** `ite_embuch` (o «código interno/SAP» do V1) */
      complemento: string;
      /** código original, só quando difere do código do produto */
      cod_original: string;
      qtd: string;
      bruto: string;
      liquido: string;
      total_liquido: string;
      ipi_pct: string;
      unit_com_ipi: string;
      total_com_ipi: string;
      st_pct: string;
      unit_com_imp: string;
    };

export interface ExcelV1 {
  arquivo: string;
  cabecalho: {
    pedido: string;
    oc: string;
    data: string;
    cliente: string;
    endereco: string;
    cidade_uf: string;
    cep: string;
    cnpj: string;
    inscricao: string;
    telefone: string;
    descontos: string;
    condicoes: string;
    transportadora: string;
    frete: string;
  };
  linhas: LinhaExcel[];
  totais: { qtd: string; total_liquido: string; total_final: string };
  observacao: string;
}

export interface AvisoImpressao {
  codigo: string;
  mensagem: string;
}

export interface ImpressaoV1 {
  folha: FolhaV1;
  excel: ExcelV1;
  avisos: AvisoImpressao[];
}

/** O que o leitor do documento não traz e a folha precisa (lido na MESMA transação). */
export interface ExtrasDaFolha {
  cliente: {
    cxpostal: string | null;
    email_financeiro: string | null;
    fone2: string | null;
  } | null;
  transportadora: {
    endereco: string | null;
    bairro: string | null;
    cidade: string | null;
    cep: string | null;
    uf: string | null;
    inscricao: string | null;
  } | null;
  /** `pro_aplicacao` por `pro_id` */
  aplicacao: Map<string, string>;
  /** e-mail do usuário (V1 `rep_user_email`) */
  emailRep: string | null;
}

export interface OpcoesFolha {
  modelo: ModeloV1;
  ordem: OrdemV1;
  separar: boolean;
  geradoEm?: Date;
}

/* ============================ decimal exato (BigInt) ========================= */

/** valor = n / 10^e */
export interface Dec {
  n: bigint;
  e: number;
}
export const ZERO: Dec = { n: 0n, e: 0 };
const pot = (k: number): bigint => 10n ** BigInt(k);

export function dec(t: string | null | undefined): Dec | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(t ?? "").trim());
  if (!m) return null;
  const f = m[3] ?? "";
  const n = BigInt(m[2]! + f);
  return { n: m[1] === "-" ? -n : n, e: f.length };
}
export const soma = (a: Dec, b: Dec): Dec => {
  const e = Math.max(a.e, b.e);
  return { n: a.n * pot(e - a.e) + b.n * pot(e - b.e), e };
};
export const mul = (a: Dec, b: Dec): Dec => ({ n: a.n * b.n, e: a.e + b.e });
const sub = (a: Dec, b: Dec): Dec => soma(a, { n: -b.n, e: b.e });

/** inteiro escalado por 10^casas, meio afastado de zero (mesma convenção do `arredondarN` do documento). */
function escalado(v: Dec, casas: number): bigint {
  if (v.e <= casas) return v.n * pot(casas - v.e);
  const d = pot(v.e - casas);
  const abs = v.n < 0n ? -v.n : v.n;
  let q = abs / d;
  if ((abs % d) * 2n >= d) q += 1n;
  return v.n < 0n ? -q : q;
}
/** texto decimal com ponto e exatamente `casas` casas. */
export function texto(v: Dec, casas: number): string {
  const q = escalado(v, casas);
  const neg = q < 0n;
  const s = (neg ? -q : q).toString().padStart(casas + 1, "0");
  const corpo = casas === 0 ? s : `${s.slice(0, -casas)}.${s.slice(-casas)}`;
  return `${neg ? "-" : ""}${corpo}`;
}
/** a ÷ b com `casas` casas, meio afastado de zero; `null` se b = 0. */
export function dividir(a: Dec, b: Dec, casas: number): Dec | null {
  if (b.n === 0n) return null;
  const num = a.n * pot(b.e) * pot(casas);
  const den = b.n * pot(a.e);
  const neg = num < 0n !== den < 0n;
  const na = num < 0n ? -num : num;
  const da = den < 0n ? -den : den;
  let q = na / da;
  if ((na % da) * 2n >= da) q += 1n;
  return { n: neg ? -q : q, e: casas };
}
const somaTodos = (vs: Dec[]): Dec => vs.reduce(soma, ZERO);
/** arredonda a centavos (a soma do papel é a das parcelas JÁ arredondadas: a conta fecha à vista — C4 do documento) */
const r2 = (v: Dec): Dec => ({ n: escalado(v, 2), e: 2 });

/* ================================== ordenação =============================== */

const natural = new Intl.Collator("pt-BR", {
  numeric: true,
  sensitivity: "base",
});

/** Ordenação do V1 (orders.controller.ts:970): código → `ite_produto`; alfabética → `ite_nomeprod`; senão `ite_seq`. */
export function ordenarItens(itens: Linha[], ordem: OrdemV1): Linha[] {
  const porSeq = (a: Linha, b: Linha): number =>
    natural.compare(a.seq ?? "", b.seq ?? "") ||
    natural.compare(a.lancto ?? "", b.lancto ?? "");
  const a = [...itens];
  if (ordem === "codigo")
    a.sort(
      (x, y) =>
        natural.compare(limpo(x.ite_produto), limpo(y.ite_produto)) ||
        porSeq(x, y),
    );
  else if (ordem === "alfabetica")
    a.sort(
      (x, y) =>
        natural.compare(limpo(x.ite_nomeprod), limpo(y.ite_nomeprod)) ||
        porSeq(x, y),
    );
  else a.sort(porSeq);
  return a;
}

/* ================================== cálculo do item ========================= */

interface ItemCalc {
  i: Linha;
  descontos: string;
  grupo: string | null;
  promo: boolean;
  qtd: Dec;
  totLiq: Dec;
  totBruto: Dec;
  /** total da linha com IPI (gravado; sem ele, líquido × (1+IPI%)) */
  totComIpi: Dec;
  /** total da linha com IPI e ST (V1 OPR:312-325: líquido × (1+IPI%) × (1+ST%); o gravado manda quando existe) */
  totComImp: Dec;
  unitComIpi: string;
  unitComImp: string;
}

const D100 = { n: 100n, e: 0 } as Dec;

function calcular(i: Linha, d: DadosDocumento, separar: boolean): ItemCalc {
  const qtd = dec(i.quant) ?? ZERO;
  const totLiq = dec(i.totliquido) ?? ZERO;
  const totBruto = dec(i.totbruto) ?? ZERO;
  const ipi = dec(i.ipi) ?? ZERO;
  const st = dec(i.st) ?? ZERO;
  // a fórmula do V1, em decimal exato: ÷100 = deslocar a vírgula
  const fator = (p: Dec): Dec => {
    const s = soma(D100, p);
    return { n: s.n, e: s.e + 2 };
  };
  const gravIpi = dec(i.valcomipi);
  const gravImp = dec(i.valcomst);
  const totComIpi = gravIpi ?? mul(totLiq, fator(ipi));
  const totComImp = gravImp ?? mul(totComIpi, fator(st));
  // V1: `quant = parseFloat(quant) || 1` (nunca divide por zero)
  const q = qtd.n > 0n ? qtd : ({ n: 1n, e: 0 } as Dec);
  const desc = descontosDoItem(i);
  const gcod = d.grupoDoItem.get(i.lancto ?? "") ?? "";
  return {
    i,
    descontos: desc,
    grupo: separar ? limpo(d.grupos.get(gcod)) || null : null,
    promo: (i.ite_promocao ?? "").trim().toUpperCase() === "S",
    qtd,
    totLiq,
    totBruto,
    totComIpi,
    totComImp,
    unitComIpi: texto(dividir(totComIpi, q, 4) ?? ZERO, 2),
    unitComImp: texto(dividir(totComImp, q, 4) ?? ZERO, 2),
  };
}

/** V1 `getItemDiscountString` (OPR:43-60): `ite_descontos` (menos o texto «Sem desconto») ou a cascata D1..D11. */
function descontosDoItem(i: Linha): string {
  const t = descontosBR(i.ite_descontos);
  if (t !== "" && t.toLowerCase() !== "sem desconto") return t;
  return descontosDosD([
    i.d1,
    i.d2,
    i.d3,
    i.d4,
    i.d5,
    i.d6,
    i.d7,
    i.d8,
    i.d9,
    i.d10,
    i.d11,
  ]);
}

export const SEM_DESCONTO = "Preço de Tabela";
export const CATEGORIA_FECHADO = "PRECO FECHADO (Promocional / Especial)";
export const CATEGORIA_DESCONTO = "PRECO COM DESCONTO (Tabela + Cascata)";

export interface BlocoDeItens {
  categoria: string | null;
  descontos: string;
  grupo: string | null;
  itens: ItemCalc[];
}

/**
 * V1 `groupItemsByDiscount` (OPR:968-1014): chave = descontos (ou «Preço de Tabela») + grupo de produtos (só com «separar»).
 * A ordem dos blocos é a da PRIMEIRA aparição na ordenação escolhida. Com a política de MENOR PREÇO da indústria e pedido
 * misto (promoção + normal) entram as duas faixas «PRECO FECHADO» / «PRECO COM DESCONTO», cada uma com os seus blocos.
 */
export function agruparItens(
  itens: ItemCalc[],
  usaMenorPreco: boolean,
): BlocoDeItens[] {
  const montar = (
    sub: ItemCalc[],
    categoria: string | null,
  ): BlocoDeItens[] => {
    const mapa = new Map<string, BlocoDeItens>();
    for (const it of sub) {
      const descontos = it.descontos || SEM_DESCONTO;
      const k = `${descontos}|GRP|${it.grupo ?? "GERAL"}`;
      let b = mapa.get(k);
      if (!b) {
        b = { categoria: null, descontos, grupo: it.grupo, itens: [] };
        mapa.set(k, b);
      }
      b.itens.push(it);
    }
    const blocos = [...mapa.values()];
    if (blocos[0]) blocos[0].categoria = categoria;
    return blocos;
  };
  const temPromo = itens.some((x) => x.promo);
  const temNormal = itens.some((x) => !x.promo);
  if (!usaMenorPreco || !temPromo || !temNormal) return montar(itens, null);
  return [
    ...montar(
      itens.filter((x) => x.promo),
      CATEGORIA_FECHADO,
    ),
    ...montar(
      itens.filter((x) => !x.promo),
      CATEGORIA_DESCONTO,
    ),
  ];
}

/* ================================== textos ================================== */

const TITULO_SIMPLES: Record<string, string> = {
  C: "Cotação",
  A: "Cotação confirmada",
  B: "Bonificação",
  D: "Bonificação",
  G: "Garantia",
  E: "Pedido excluído",
  X: "Pedido excluído",
};
const tituloSimples = (sit: string): string =>
  TITULO_SIMPLES[sit.trim().toUpperCase()] ?? "Pedido";

const minusculo = (t: string | null | undefined): string =>
  limpo(t).toLowerCase();
const junta = (p: (string | null | undefined)[], sep = " "): string =>
  p
    .map((x) => limpo(x))
    .filter((x) => x !== "")
    .join(sep);

const campo = (
  rotulo: string,
  valor: string | null | undefined,
  extra: Partial<CampoFolha> = {},
): CampoFolha => ({ rotulo, valor: limpo(valor), ...extra });

const freteRotulo = (t: string | null | undefined): string =>
  ({ C: "CIF", F: "FOB" })[(t ?? "").trim().toUpperCase()] ?? "NÃO INFORMADO";

/** V1 `obsImpressa` (OPR:90-94): o que está no pedido manda; vazio = a observação particular do cliente. */
function observacao(d: DadosDocumento): string {
  const semCr = (t: string | null | undefined): string =>
    (t ?? "").split(String.fromCharCode(13)).join("").trim();
  const doPedido = semCr(d.cab.ped_obs);
  return doPedido !== "" ? doPedido : semCr(d.observacaoParticular);
}

const money = (v: Dec): string => dinheiroBR(texto(v, 2));

/* ================================== a folha ================================= */

function cabecalhoDoRep(
  d: DadosDocumento,
  modelo: ModeloV1,
  extras: ExtrasDaFolha,
  imagens: { rep: string | null; industria: string | null },
): FolhaV1["cabecalho"] {
  const e = d.empresa;
  const nome = limpo(e?.emp_nome) || "SOFT HOUSE SISTEMAS";
  const endereco = junta([e?.emp_endereco, e?.emp_bairro]);
  let linhas: string[];
  if (modelo === 13) {
    // V1 OPR:1098-1114: CNPJ / End / Fones / E-mail (CNPJ e e-mail só quando existem)
    linhas = [
      e?.emp_cnpj ? `CNPJ: ${cnpjOuCpfBR(e.emp_cnpj)}` : "",
      `End: ${endereco}`,
      `Fones: ${limpo(e?.emp_fones)}`,
      extras.emailRep ? `E-mail: ${extras.emailRep}` : "",
    ].filter((x) => x !== "");
  } else {
    // V1 modelo 1: endereço e «cidade UF: CEP:»
    linhas = [
      endereco,
      junta([
        e?.emp_cidade,
        e?.emp_uf ? `UF: ${limpo(e.emp_uf)}` : "",
        e?.emp_cep ? `CEP: ${cepBR(e.emp_cep)}` : "",
      ]),
    ].filter((x) => x !== "");
  }
  return {
    nome,
    linhas,
    logo_rep: imagens.rep,
    logo_industria: imagens.industria,
  };
}

function barraDoModelo(
  d: DadosDocumento,
  modelo: ModeloV1,
  titulo: string,
  cotacao: boolean,
): CampoFolha[][] {
  const cab = d.cab;
  const cli = d.cliente;
  const oc =
    limpo(cab.ped_oc) || limpo(cab.ped_cliind) || limpo(cab.ped_pedindustria);
  if (modelo === 13) {
    return [
      [
        campo(`${titulo} nº:`, cab.ped_pedido, { vermelho: cotacao }),
        campo("Data:", dataBR(cab.ped_data)),
        campo("Fone Cli:", cli?.cli_fone1),
      ],
      [
        campo("Nº ped. cliente/ Ordem compra:", oc),
        campo("Cond. Pagamento:", cab.ped_condpag, { vermelho: true }),
      ],
      [
        campo("Lista:", limpo(cab.ped_tabela) || "PADRÃO", { forte: true }),
        campo("Frete:", `FRETE ${freteRotulo(cab.ped_tipofrete)}`, {
          vermelho: true,
          forte: true,
          sublinhado: true,
        }),
      ],
      [campo("Vendedor", d.vendedor, { vermelho: true, forte: true })],
    ];
  }
  return [
    [
      campo(`${titulo} nº:`, cab.ped_pedido, {
        forte: true,
        vermelho: cotacao,
      }),
    ],
    [campo("Ped. cliente/ Ordem compra nº:", oc, { forte: true })],
    [campo("Data:", dataBR(cab.ped_data), { forte: true })],
  ];
}

function clienteDoModelo(
  d: DadosDocumento,
  modelo: ModeloV1,
  extras: ExtrasDaFolha,
): { titulo: string; linhas: CampoFolha[][] } {
  const c = d.cliente;
  const x = extras.cliente;
  const cab = d.cab;
  const endereco =
    limpo(c?.cli_endereco) +
    (limpo(c?.cli_endnum) ? `, ${limpo(c?.cli_endnum)}` : "");
  const comprador = limpo(cab.ped_comprador);
  const emailComp = minusculo(cab.ped_emailcomp) || minusculo(c?.cli_email);
  const cnpj = cnpjOuCpfBR(c?.cli_cnpj);
  const cep = cepBR(c?.cli_cep);
  if (modelo === 13) {
    return {
      titulo: "DADOS DO CLIENTE",
      linhas: [
        [
          campo("CNPJ:", cnpj, { forte: true, peso: 1 }),
          campo("Inscrição:", c?.cli_inscricao, { forte: true, peso: 1 }),
        ],
        [campo("Razão social:", c?.cli_nome, { peso: 1.5 })],
        [campo("Endereço:", endereco)],
        [
          campo("Complemento:", c?.cli_complemento, { peso: 0.8 }),
          campo("Bairro:", c?.cli_bairro, { peso: 1 }),
          campo("Cx.postal:", x?.cxpostal, { peso: 0.4 }),
        ],
        [
          campo("Cidade:", c?.cli_cidade, { peso: 1 }),
          campo(
            "Cep:",
            junta([cep, limpo(c?.cli_uf) ? `/ ${limpo(c?.cli_uf)}` : ""]),
            { peso: 0.5 },
          ),
          campo("Fone 2:", x?.fone2, { peso: 0.5 }),
          campo("Suframa:", c?.cli_suframa, {
            peso: 0.5,
            rotuloVermelho: true,
          }),
        ],
        [
          campo("Fone:", c?.cli_fone1, { peso: 1 }),
          campo("Comprador:", comprador, { peso: 0.8 }),
          campo("E-mail:", emailComp, { peso: 1.5 }),
        ],
        [
          campo("E-Mail NFe:", minusculo(c?.cli_emailnfe), { peso: 1 }),
          campo("E-Mail financeiro:", minusculo(x?.email_financeiro), {
            peso: 1,
            vermelho: true,
            rotuloVermelho: true,
          }),
        ],
      ],
    };
  }
  return {
    titulo: "DADOS DO CLIENTE",
    linhas: [
      [campo("Indústria:", d.industria?.for_nome)],
      [campo("Razão social:", c?.cli_nome)],
      [campo("Endereço:", endereco)],
      [campo("Complemento:", c?.cli_complemento)],
      [
        campo("Bairro:", c?.cli_bairro, { peso: 0.5 }),
        campo("Cidade:", c?.cli_cidade, { peso: 1 }),
      ],
      [
        campo("Cep:", cep, { peso: 0.5 }),
        campo("Estado:", c?.cli_uf, { peso: 0.3 }),
      ],
      [
        campo("CNPJ:", cnpj, { peso: 1 }),
        campo("Inscrição:", c?.cli_inscricao, { peso: 1 }),
      ],
      [
        campo("Fone:", c?.cli_fone1, { peso: 1 }),
        campo("Fone 2:", x?.fone2, { peso: 1 }),
      ],
      [
        campo("Comprador:", comprador, { peso: 0.5 }),
        campo("E-Mail:", emailComp, { peso: 1 }),
      ],
      [
        campo(
          "E-Mail NFe:",
          minusculo(c?.cli_emailnfe) || minusculo(c?.cli_email),
          { peso: 1 },
        ),
        campo("Cx. Postal:", x?.cxpostal, { peso: 0.5 }),
      ],
      [campo("Suframa:", c?.cli_suframa)],
      [
        campo("Condições pgto:", cab.ped_condpag, { peso: 1 }),
        campo("Frete:", freteRotulo(cab.ped_tipofrete), {
          peso: 0.5,
          vermelho: true,
        }),
      ],
    ],
  };
}

/** «DADOS PARA COBRANÇA» (modelo 1): o V1 imprimia «O MESMO» fixo e deixava o resto em branco mesmo com cobrança própria — aqui sai a cobrança real quando existe. */
function cobrancaDoModelo1(
  d: DadosDocumento,
  extras: ExtrasDaFolha,
): { titulo: string; linhas: CampoFolha[][] } {
  const c = d.cliente;
  const propria = limpo(c?.cli_endcob) !== "";
  return {
    titulo: "DADOS PARA COBRANÇA",
    linhas: [
      [
        campo("Endereço:", propria ? c?.cli_endcob : "O MESMO", { peso: 1.5 }),
        campo("Bairro:", propria ? c?.cli_baicob : "", { peso: 1 }),
      ],
      [
        campo("Cidade:", propria ? c?.cli_cidcob : "", { peso: 1 }),
        campo("Cep:", propria ? cepBR(c?.cli_cepcob) : "", { peso: 0.5 }),
        campo("UF:", propria ? c?.cli_ufcob : "", { peso: 0.3 }),
      ],
      [
        campo(
          "E-Mail financeiro:",
          minusculo(extras.cliente?.email_financeiro),
          {
            rotuloVermelho: true,
          },
        ),
      ],
    ],
  };
}

function transportadoraDoModelo(
  d: DadosDocumento,
  modelo: ModeloV1,
  extras: ExtrasDaFolha,
): { titulo: string; linhas: CampoFolha[][] } {
  const t = d.transportadora;
  const x = extras.transportadora;
  const cnpj = t?.tra_cgc ? cnpjOuCpfBR(t.tra_cgc) : "";
  if (modelo === 13) {
    // V1 OPR:2263-2277: CNPJ (+ « - Inscrição»), Nome, Fone, E-Mail
    return {
      titulo: "TRANSPORTADORA",
      linhas: [
        [
          campo(
            "CNPJ:",
            junta([
              cnpj,
              limpo(x?.inscricao) ? `- Inscrição ${limpo(x?.inscricao)}` : "",
            ]),
          ),
        ],
        [campo("Nome:", t?.tra_nome)],
        [campo("Fone:", t?.tra_fone)],
        [campo("E-Mail:", minusculo(t?.tra_email))],
      ],
    };
  }
  return {
    titulo: "TRANSPORTADORA",
    linhas: [
      [campo("Nome:", t?.tra_nome, { peso: 1.5 })],
      [
        campo("Endereço:", x?.endereco, { peso: 1.5 }),
        campo("Bairro:", x?.bairro, { peso: 1 }),
      ],
      [
        campo("Cidade:", x?.cidade, { peso: 1 }),
        campo("Cep:", x?.cep ? cepBR(x.cep) : "", { peso: 0.5 }),
        campo("UF:", x?.uf, { peso: 0.3 }),
      ],
      [
        campo("CNPJ:", cnpj, { peso: 1 }),
        campo("I.Est:", x?.inscricao, { peso: 1 }),
      ],
      [
        campo("E-Mail:", minusculo(t?.tra_email), { peso: 1.5 }),
        campo("Fone:", t?.tra_fone, { peso: 1 }),
      ],
    ],
  };
}

/** Colunas do 13 (OPR:322-336) e do 1 (OPR:2056-2064), na ordem do V1. */
const COLUNAS_13: ColunaFolha[] = [
  { id: "sq", titulo: "Sq:", alinhar: "center", largura: 3.5 },
  {
    id: "produto",
    titulo: "Produto:",
    alinhar: "center",
    largura: 7,
    codigo: true,
  },
  { id: "compl", titulo: "Complemento", alinhar: "center", largura: 8 },
  { id: "oc", titulo: "Nº pedido", alinhar: "center", largura: 8 },
  {
    id: "descricao",
    titulo: "Descrição do produto:",
    alinhar: "left",
    largura: null,
  },
  { id: "qtd", titulo: "Quant", alinhar: "center", largura: 5 },
  { id: "bruto", titulo: "Bruto", alinhar: "right", largura: 7.5 },
  { id: "liquido", titulo: "Líquido", alinhar: "right", largura: 7.5 },
  { id: "unitimp", titulo: "C/Imposto", alinhar: "right", largura: 7.5 },
  { id: "total", titulo: "Total", alinhar: "right", largura: 8.5 },
  { id: "ipi", titulo: "IPI", alinhar: "right", largura: 4.5 },
  { id: "st", titulo: "ST", alinhar: "right", largura: 4.5 },
];
const COLUNAS_1: ColunaFolha[] = [
  { id: "sq", titulo: "Sq:", alinhar: "center", largura: 4 },
  { id: "qtd", titulo: "Quant:", alinhar: "center", largura: 7 },
  {
    id: "produto",
    titulo: "Produto:",
    alinhar: "left",
    largura: 12,
    codigo: true,
  },
  {
    id: "descricao",
    titulo: "Descrição do produto:",
    alinhar: "left",
    largura: null,
  },
  { id: "bruto", titulo: "Un.Bruto:", alinhar: "right", largura: 11 },
  { id: "liquido", titulo: "Un.líquido:", alinhar: "right", largura: 11 },
  { id: "total", titulo: "Total lqdo:", alinhar: "right", largura: 12 },
  { id: "ipi", titulo: "IPI:", alinhar: "right", largura: 6 },
];

/** Número do documento do pedido sem poluição; usado também no nome do arquivo do Excel. */
const nomeSeguro = (t: string | null | undefined): string =>
  limpo(t).replace(/[^A-Za-z0-9]/g, "_");

export function montarImpressao(
  d: DadosDocumento,
  extras: ExtrasDaFolha,
  op: OpcoesFolha,
): ImpressaoV1 {
  const { modelo } = op;
  const sit = limpo(d.cab.ped_situacao).toUpperCase();
  const titulo = tituloSimples(sit);
  const cotacao = sit === "C" || sit === "A";
  const colunas = modelo === 13 ? COLUNAS_13 : COLUNAS_1;
  const usaMenor = d.industria?.menor === "true";

  // logotipos e avisos: o MESMO caminho do documento (limite de tamanho, redução, decodificação)
  const doc = montarDocumento(
    d,
    presetDe(modelo === 13 ? "completo" : "com_ipi"),
  );
  const avisos: AvisoImpressao[] = doc.avisos
    .filter((a) => /^LOGO_|^TOTAIS_DIVERGENTES$/.test(a.codigo))
    .map((a) => ({ codigo: a.codigo, mensagem: a.mensagem }));

  const calc = ordenarItens(d.itens, op.ordem).map((i) =>
    calcular(i, d, op.separar),
  );
  const blocos = agruparItens(calc, usaMenor);

  let seq = 0;
  const grupos: GrupoFolha[] = blocos.map((b) => {
    const linhas: LinhaFolha[] = b.itens.map((it) => {
      seq += 1;
      const i = it.i;
      const comp = limpo(i.ite_embuch);
      const original = limpo(d.produtos.get(i.proid ?? "")?.original);
      const codigo = limpo(i.ite_produto);
      const ocLinha = limpo(d.ocPorItem.get(i.lancto ?? ""));
      const ocCab = limpo(d.cab.ped_oc) || limpo(d.cab.ped_pedindustria);
      const celulasPor: Record<string, string> = {
        sq: String(seq),
        produto: codigo,
        compl: comp,
        oc: ocLinha || ocCab,
        descricao: limpo(i.ite_nomeprod),
        qtd: quantidadeBR(i.quant),
        bruto: dinheiroBR(i.puni),
        liquido: dinheiroBR(i.puniliq),
        unitimp: dinheiroBR(it.unitComImp),
        total: modelo === 13 ? money(it.totComImp) : money(it.totLiq),
        ipi: i.ipi === null ? "" : dinheiroBR(i.ipi),
        st: i.st === null ? "" : dinheiroBR(i.st),
      };
      const aplic = limpo(extras.aplicacao.get(i.proid ?? ""));
      const orig = original !== "" && original !== codigo ? original : "";
      return {
        celulas: colunas.map((c) => celulasPor[c.id] ?? ""),
        sublinha:
          modelo === 1 && (comp || orig || aplic)
            ? { compl: comp, orig, aplicacao: aplic }
            : null,
      };
    });
    const subLiq = somaTodos(b.itens.map((x) => r2(x.totLiq)));
    const subBruto = somaTodos(b.itens.map((x) => r2(x.totBruto)));
    const subImp = somaTodos(b.itens.map((x) => r2(x.totComImp)));
    const celSub: Record<string, string> =
      modelo === 13
        ? {
            bruto: money(subBruto),
            liquido: money(subLiq),
            unitimp: money(subImp),
          }
        : { total: money(subLiq) };
    return {
      categoria: b.categoria,
      descontos: b.descontos,
      grupo: b.grupo,
      linhas,
      subtotal: colunas.map((c) => celSub[c.id] ?? ""),
    };
  });

  // totais: o cabeçalho GRAVADO manda (bruto, líquido, com IPI); o «com impostos» é a soma das linhas (V1 OPR:2227-2233)
  const t = d.totais;
  const totalQtd = somaTodos(calc.map((x) => x.qtd));
  const somaImp = somaTodos(calc.map((x) => r2(x.totComImp)));
  const somaIpi = somaTodos(calc.map((x) => r2(x.totComIpi)));
  const nItens = String(calc.length);
  const qtdTexto = quantidadeBR(texto(totalQtd, 3));
  const bruto = dinheiroBR(arredondar2(t.bruto));
  const liquido = dinheiroBR(arredondar2(t.liquido));

  let totais: CampoFolha[];
  let totaisQtd: CampoFolha[] = [];
  if (modelo === 13) {
    totais = [
      campo("Total bruto", bruto),
      campo("Total", liquido),
      campo("Com Impostos", money(somaImp)),
      campo("Nº ítens", nItens),
      campo("Qtd total", qtdTexto),
    ];
  } else {
    // V1 TotalsSection (OPR:1337-1385); «Valor ST» = o que o ST soma sobre o total com IPI (o pedido V2 não grava `ped_vlrist`)
    const st = sub(somaImp, somaIpi);
    totais = [
      campo("Total bruto:", bruto),
      campo("Total líquido:", liquido),
      campo(
        "Total líquido c/IPI:",
        dinheiroBR(arredondar2(t.com_ipi) ?? t.liquido),
      ),
      campo("Valor ST:", money(st)),
      campo("Total do pedido:", money(somaImp), { forte: true, azul: true }),
    ];
    totaisQtd = [
      campo("Quantidade de itens no pedido:", nItens),
      campo("Qtd total:", qtdTexto),
    ];
  }

  const oc = limpo(d.cab.ped_oc) || limpo(d.cab.ped_pedido);
  const folha: FolhaV1 = {
    modelo,
    orientacao: modelo === 13 ? "paisagem" : "retrato",
    titulo,
    numero: limpo(d.cab.ped_pedido),
    gerado_em: dataHoraBR(op.geradoEm ?? new Date()),
    cabecalho: cabecalhoDoRep(d, modelo, extras, doc.imagens),
    barra: barraDoModelo(d, modelo, titulo, cotacao),
    cliente: clienteDoModelo(d, modelo, extras),
    cobranca: modelo === 1 ? cobrancaDoModelo1(d, extras) : null,
    transportadora: transportadoraDoModelo(d, modelo, extras),
    observacoes: {
      titulo: modelo === 13 ? "OBSERVAÇÕES GERAIS" : "Observações:",
      pedido_industria:
        modelo === 1 && limpo(d.cab.ped_pedindustria)
          ? limpo(d.cab.ped_pedindustria)
          : null,
      texto: observacao(d),
    },
    colunas,
    grupos,
    totais,
    totais_qtd: totaisQtd,
    vendedor: modelo === 1 ? limpo(d.vendedor) : null,
  };

  const excel = montarExcel(d, calc, blocos, oc, somaImp, totalQtd);
  return { folha, excel, avisos };
}

/* ================================== o Excel ================================= */

/** V1 `textoDescontosPedido` (descontosPedidoExcel.ts): a cascata do PEDIDO (ped_pri..ped_nov), «0,00%» sem desconto. */
function descontosDoPedido(cab: Linha): string {
  const partes = [
    cab.ped_pri,
    cab.ped_seg,
    cab.ped_ter,
    cab.ped_qua,
    cab.ped_qui,
    cab.ped_sex,
    cab.ped_set,
    cab.ped_oit,
    cab.ped_nov,
  ]
    .map((x) => dec(x))
    .filter((x): x is Dec => x !== null && x.n > 0n)
    .map((x) => `${dinheiroBR(texto(x, 2))}%`);
  return partes.length > 0 ? partes.join("+") : "0,00%";
}

function montarExcel(
  d: DadosDocumento,
  calc: ItemCalc[],
  blocos: BlocoDeItens[],
  oc: string,
  somaImp: Dec,
  totalQtd: Dec,
): ExcelV1 {
  const c = d.cliente;
  const cab = d.cab;
  const linhas: LinhaExcel[] = [];
  for (const b of blocos) {
    if (b.categoria)
      linhas.push({
        tipo: "categoria",
        texto: b.categoria,
        fechado: b.categoria === CATEGORIA_FECHADO,
      });
    // V1 exportOrderToExcel.ts:238-245: «Preço de Tabela» sozinho, ou «DESCONTOS: X» (+ «GRUPO: Y» em maiúsculas)
    let faixa =
      b.descontos === SEM_DESCONTO ? SEM_DESCONTO : `DESCONTOS: ${b.descontos}`;
    if (b.grupo) faixa += `  |  GRUPO: ${b.grupo.toUpperCase()}`;
    linhas.push({ tipo: "grupo", texto: faixa });
    for (const it of b.itens) {
      const i = it.i;
      const codigo = limpo(i.ite_produto);
      const original = limpo(d.produtos.get(i.proid ?? "")?.original);
      const q = it.qtd.n > 0n ? it.qtd : ({ n: 1n, e: 0 } as Dec);
      linhas.push({
        tipo: "item",
        codigo,
        descricao: limpo(i.ite_nomeprod),
        complemento: limpo(i.ite_embuch),
        cod_original: original !== "" && original !== codigo ? original : "",
        qtd: texto(it.qtd, 3),
        bruto: texto(dec(i.puni) ?? ZERO, 4),
        liquido: texto(dec(i.puniliq) ?? ZERO, 4),
        total_liquido: texto(it.totLiq, 2),
        ipi_pct: texto(dec(i.ipi) ?? ZERO, 2),
        unit_com_ipi: texto(dividir(it.totComIpi, q, 4) ?? ZERO, 2),
        total_com_ipi: texto(it.totComIpi, 2),
        st_pct: texto(dec(i.st) ?? ZERO, 2),
        unit_com_imp: texto(dividir(it.totComImp, q, 4) ?? ZERO, 2),
      });
    }
  }
  const totLiq = somaTodos(calc.map((x) => r2(x.totLiq)));
  const tr = d.transportadora;
  return {
    arquivo: `Pedido_${limpo(cab.ped_pedido) || "NOVO"}_${nomeSeguro(c?.cli_nomred) || "Cliente"}.xlsx`,
    cabecalho: {
      pedido: limpo(cab.ped_pedido),
      oc, // V1 exportOrderToExcel.ts:121: sem OC do cliente usa o nº do pedido
      data: dataBR(cab.ped_data),
      cliente: limpo(c?.cli_nome),
      endereco: junta([c?.cli_endereco, c?.cli_bairro], ", "),
      cidade_uf: junta([c?.cli_cidade, c?.cli_uf], "/"),
      cep: cepBR(c?.cli_cep),
      cnpj: cnpjOuCpfBR(c?.cli_cnpj),
      inscricao: limpo(c?.cli_inscricao),
      telefone: limpo(c?.cli_fone1),
      descontos: descontosDoPedido(cab),
      condicoes: limpo(cab.ped_condpag),
      transportadora:
        `${limpo(tr?.tra_nome)}   Telefone: ${limpo(tr?.tra_fone)}`.trim(),
      frete: freteRotulo(cab.ped_tipofrete) === "FOB" ? "FOB" : "CIF",
    },
    linhas,
    totais: {
      qtd: texto(totalQtd, 3),
      total_liquido: texto(totLiq, 2),
      total_final: texto(somaImp, 2),
    },
    observacao: observacao(d),
  };
}

/* ================================== leitura ================================= */

/**
 * Extras lidos na MESMA transação do leitor (um snapshot só): o que o documento do PDF não precisa e a folha do V1 sim.
 * Só colunas que existem no schema do tenant; coluna ausente = campo em branco (nunca erro 42703 no meio da transação).
 */
async function lerExtras(
  cx: Cx,
  d: DadosDocumento,
  userId: number,
): Promise<ExtrasDaFolha> {
  const consulta = cx.query.bind(cx) as never;
  const q = async (sql: string, p: unknown[]): Promise<Linha[]> =>
    (await cx.query(sql, p)).rows as Linha[];
  const temFinanc = await colunaExiste(consulta, "clientes", "cli_emailfinanc");
  const cliente =
    (
      await q(
        `SELECT cli_cxpostal AS cx, cli_fone2 AS fone2 ${temFinanc ? ", cli_emailfinanc AS fin" : ", NULL::text AS fin"}
           FROM clientes WHERE cli_codigo = $1`,
        [d.cab.ped_cliente],
      )
    )[0] ?? null;
  const transportadora =
    d.cab.ped_transp && d.cab.ped_transp !== "0"
      ? ((
          await q(
            `SELECT tra_endereco AS endereco, tra_bairro AS bairro, tra_cidade AS cidade, tra_cep AS cep, tra_uf AS uf,
                    tra_inscricao AS inscricao
               FROM transportadora WHERE tra_codigo = $1`,
            [d.cab.ped_transp],
          )
        )[0] ?? null)
      : null;
  const aplicacao = new Map<string, string>();
  const ids = [...d.produtos.keys()].map((x) => Number.parseInt(x, 10));
  if (ids.length > 0) {
    for (const l of await q(
      `SELECT pro_id::text AS id, pro_aplicacao AS aplic FROM cad_prod WHERE pro_id = ANY($1::int[])
          AND COALESCE(btrim(pro_aplicacao), '') <> ''`,
      [ids],
    ))
      aplicacao.set(l.id!, l.aplic ?? "");
  }
  let emailRep: string | null = null;
  if (await colunaExiste(consulta, "parametros", "par_email")) {
    const e = (
      await q(
        `SELECT btrim(par_email) AS e FROM parametros WHERE par_usuario = $1 ORDER BY par_id LIMIT 1`,
        [userId],
      )
    )[0]?.e;
    emailRep = e ? e.toLowerCase() : null;
  }
  return {
    cliente: cliente
      ? {
          cxpostal: cliente.cx ?? null,
          email_financeiro: cliente.fin ?? null,
          fone2: cliente.fone2 ?? null,
        }
      : null,
    transportadora: transportadora
      ? {
          endereco: transportadora.endereco ?? null,
          bairro: transportadora.bairro ?? null,
          cidade: transportadora.cidade ?? null,
          cep: transportadora.cep ?? null,
          uf: transportadora.uf ?? null,
          inscricao: transportadora.inscricao ?? null,
        }
      : null,
    aplicacao,
    emailRep,
  };
}

/** Entrada da rota: valida a query (parâmetro fora da lista = 400; nunca escolhe coluna do banco). */
export function resolverOpcoes(query: Record<string, unknown>): OpcoesFolha {
  const erro = (campo: string, mensagem: string): ErroPedido =>
    new ErroPedido("FORMATO_INVALIDO", mensagem, 400, {
      campos: [{ campo, mensagem }],
    });
  const um = (campo: string): string | undefined => {
    const v = query[campo];
    if (v === undefined) return undefined;
    if (typeof v !== "string")
      throw erro(
        campo,
        `O parâmetro «${campo}» deve vir uma vez só, como texto.`,
      );
    return v.trim().toLowerCase();
  };
  for (const k of Object.keys(query))
    if (!["modelo", "ordem", "separar"].includes(k))
      throw erro(k, `Parâmetro desconhecido: «${k}».`);
  const m = um("modelo") ?? "13";
  if (m !== "13" && m !== "1")
    throw erro("modelo", "Modelo inválido. Use: 13 ou 1.");
  const o = um("ordem") ?? "digitacao";
  if (o !== "digitacao" && o !== "codigo" && o !== "alfabetica")
    throw erro(
      "ordem",
      "Ordem inválida. Use: digitacao, codigo ou alfabetica.",
    );
  const s = um("separar") ?? "n";
  if (s !== "s" && s !== "n")
    throw erro("separar", "«separar» deve ser S ou N.");
  return {
    modelo: m === "13" ? 13 : 1,
    ordem: o,
    separar: s === "s",
  };
}

/**
 * Mesmas travas do `GET /orders/:p/:i` (tenant, escopo de carteira, 404 idêntico) e transação SOMENTE LEITURA: nada é
 * gravado, nenhum evento, nenhuma versão.
 */
export async function impressaoDoPedido(
  req: Request,
  chave: { pedido: string; industria: number | string },
  query: Record<string, unknown>,
): Promise<ImpressaoV1> {
  const op = resolverOpcoes(query); // 400 antes de abrir transação
  const user = exigirTenantDeLeituraV2(req);
  const k = validarChave(chave);
  const { dados, extras } = await emTransacao(req, async (cx) => {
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
    const dados = await lerDadosDoDocumento(cx, k.pedido, k.industria);
    return { dados, extras: await lerExtras(cx, dados, user.userId) };
  });
  return montarImpressao(dados, extras, op);
}
