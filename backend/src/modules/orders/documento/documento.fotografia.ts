/**
 * FOTOGRAFIA DO DOCUMENTO (F10e-1, RN-ENV-P2/P7): os TEXTOS exatamente como serão impressos + o formato efetivo. É a única
 * entrada do gerador de PDF e a base do código de conferência (SHA-256 da fotografia canônica, 8 hex).
 *
 * Nada aqui é conta de dinheiro do pedido: totais, IPI e % de desconto vêm de `totaisComResumo` (mesma fonte do GET); só o
 * que o GET não tem (subtotal de grupo, Σ peças, Σ peso, Σ total c/ IPI e ST) é soma decimal EXATA em BigInt.
 */
import { createHash } from "node:crypto";
import type { Linha } from "../pedido.repositorio";
import {
  VERSAO_REDUCAO,
  logotipoDecodificaEmCache,
  reduzirLogotipoEmCache,
} from "./documento.imagem";
import type { DadosDocumento } from "./documento.leitor";
import type { FormatoDocumento } from "./documento.formato";
import {
  arredondar2,
  negarTexto,
  cepBR,
  cnpjOuCpfBR,
  dataBR,
  descontosBR,
  descontosDosD,
  dinheiroBR,
  limpo,
  mesmoValor,
  multiplicarDecimais,
  percentualBR,
  quantidadeBR,
  reaisBR,
  somarDecimais,
} from "./documento.formatacao";

/** Logotipo acima disto (texto data-URI) não entra no documento (RN-ENV-P8). */
export const LIMITE_LOGO = 150_000;

export type AvisoDocumento = {
  /** qual total diverge (`liquido` | `com_ipi`) quando o código é `TOTAIS_DIVERGENTES`. */
  campo?: "liquido" | "com_ipi";
  codigo:
    | "LOGO_GRANDE"
    | "LOGO_INVALIDO"
    | "LOGO_REDUZIDO"
    | "IMPOSTOS_INCOMPLETOS"
    | "TOTAIS_DIVERGENTES"
    | "SITUACAO_NAO_E_VENDA"
    | "PEDIDO_PRECISA_RETRANSMITIR"
    | "AGRUPAMENTO_IGNORADO"
    | "PESO_INCOMPLETO"
    | "CAIXAS_INCOMPLETO";
  mensagem: string;
};

export interface ColunaFoto {
  id: string;
  titulo: string;
  alinhar: "left" | "right" | "center";
  /** código de produto/OC: fonte de código (JetBrains Mono). */
  codigo: boolean;
  /** peso relativo (pontos de referência, escalados ao papel pelo gerador); `null` = coluna que cresce. */
  largura: number | null;
}

export interface GrupoFoto {
  titulo: string | null;
  linhas: string[][];
  subtotal: { itens: string; pecas: string; total: string } | null;
}

export interface Fotografia {
  layout: 1;
  titulo: string;
  numero: string;
  rep: { nome: string; linhas: string[] };
  industria: { nome: string; linhas: string[] };
  meta: [string, string][];
  cliente: { nome: string; linhas: string[] };
  cobranca: string | null;
  transportadora: { nome: string; linhas: string[] } | null;
  colunas: ColunaFoto[];
  grupos: GrupoFoto[];
  /** `alerta`: linha de ATENÇÃO (texto inteiro em `rotulo`, sem valor) para divergência REAL entre itens e total gravado. */
  totais: { rotulo: string; valor: string; forte: boolean; alerta?: boolean }[];
  observacao: string | null;
  /** «Observações» (do pedido) ou «Observação do cliente» (a particular do cadastro, quando o pedido não tem). */
  observacao_titulo: string;
  /** o cabeçalho da página 2 em diante. */
  resumo: string;
  secoes: { assinatura: boolean; nao_recibo: boolean };
}

export interface ImagensDoDocumento {
  rep: string | null;
  industria: string | null;
}

export interface DocumentoMontado {
  fotografia: Fotografia;
  imagens: ImagensDoDocumento;
  /** formato EFETIVO (o agrupamento por regra de preço some em indústria sem menor preço). */
  formato: FormatoDocumento;
  conferencia: string;
  hashDocumento: string;
  /** F10e-3: a entrada do hash, para o instantâneo do envio (`env_hash_documento = sha256(canonico(entrada))`). */
  entradaDoHash: ReturnType<typeof entradaDoHash>;
  avisos: AvisoDocumento[];
}

/* ================================== helpers ================================= */

const sha = (t: string): string => createHash("sha256").update(t).digest("hex");

/** JSON com chaves em ordem estável: a mesma fotografia gera sempre os mesmos bytes (RN-ENV-P7). */
export function canonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonico(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

const natural = new Intl.Collator("pt-BR", {
  numeric: true,
  sensitivity: "base",
});

const junta = (partes: (string | null | undefined)[], sep = ", "): string =>
  partes
    .map((p) => limpo(p))
    .filter((p) => p !== "")
    .join(sep);

function imagemValida(
  t: string | null | undefined,
): "ok" | "grande" | "invalida" | null {
  const s = (t ?? "").trim();
  if (s === "") return null;
  const m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/.exec(s);
  if (!m) return "invalida";
  const bytes = Buffer.from(m[2]!.replace(/\s/g, "").slice(0, 16), "base64");
  const png = bytes.length >= 4 && bytes.readUInt32BE(0) === 0x89504e47;
  const jpg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!(png || jpg)) return "invalida";
  return s.length > LIMITE_LOGO ? "grande" : "ok";
}

const FRETE: Record<string, string> = { C: "CIF", F: "FOB" };
/** Frete vazio = "não informado", nunca CIF por omissão (RN-ENV-P3, T-P8). */
export const freteTexto = (t: string | null | undefined): string =>
  FRETE[(t ?? "").trim().toUpperCase()] ?? "não informado";

const SITUACAO_TITULO: Record<string, string> = {
  C: "COTAÇÃO",
  A: "COTAÇÃO CONFIRMADA",
  B: "BONIFICAÇÃO",
  D: "BONIFICAÇÃO",
  G: "GARANTIA",
  E: "PEDIDO EXCLUÍDO",
  X: "PEDIDO EXCLUÍDO",
};
export const tituloDoDocumento = (s: string | null | undefined): string =>
  SITUACAO_TITULO[(s ?? "").trim().toUpperCase()] ?? "PEDIDO";

const SO_VENDA = new Set(["P", "F"]);

const REGRA: Record<string, [number, string]> = {
  B: [1, "Preço bruto (tabela)"],
  P: [2, "Preço de promoção"],
  PC: [2, "Preço de promoção"],
  E: [3, "Preço especial"],
  M: [4, "Preço informado"],
  L: [5, "Preço do histórico"],
};

/* ================================== colunas ================================= */

function colunasDe(f: FormatoDocumento): ColunaFoto[] {
  const c = (
    id: string,
    titulo: string,
    larg: number | null,
    alinhar: ColunaFoto["alinhar"] = "left",
    codigo = false,
  ): ColunaFoto => ({ id, titulo, alinhar, codigo, largura: larg });
  const ident = new Set(f.identificacao);
  const cols: ColunaFoto[] = [];
  if (f.numerar_linhas) cols.push(c("seq", "#", 20, "right"));
  cols.push(c("codigo", "Código", 62, "left", true));
  if (ident.has("codigo_original"))
    cols.push(c("original", "Cód. original", 62, "left", true));
  cols.push(c("descricao", "Descrição", null));
  if (ident.has("complemento")) cols.push(c("complemento", "Complemento", 74));
  if (ident.has("conversao")) cols.push(c("conversao", "Conversão", 52));
  if (ident.has("oc_por_linha"))
    cols.push(c("oc", "Pedido do cliente", 56, "left", true));
  cols.push(c("qtd", "Qtd.", 32, "right"));
  if (f.precos === "lista_liquido") {
    cols.push(c("bruto", "Preço lista", 52, "right"));
    cols.push(c("liq", "Unit. líquido", 52, "right"));
    cols.push(c("total", "Subtotal", 58, "right"));
  } else if (f.precos === "liquido") {
    cols.push(c("liq", "Unit. líquido", 54, "right"));
    cols.push(c("total", "Total líquido", 60, "right"));
  } else {
    cols.push(c("bruto", "Unit. bruto", 50, "right"));
    // agrupado por desconto, o cabeçalho do grupo já diz a cascata: a coluna repetiria o mesmo texto em toda linha
    if (f.agrupar !== "desconto") cols.push(c("desc", "Descontos", 96));
    cols.push(c("liq", "Unit. líquido", 50, "right"));
    cols.push(c("total", "Total líquido", 58, "right"));
  }
  if (f.impostos !== "nenhum") cols.push(c("ipi", "IPI", 37, "right"));
  if (f.impostos === "ipi_st") cols.push(c("st", "ST", 37, "right"));
  if (f.impostos === "ipi" && f.preco_com_ipi)
    cols.push(c("totipi", "Total c/ IPI", 60, "right"));
  if (f.impostos === "ipi_st")
    cols.push(c("totimp", "Total c/ IPI e ST", 64, "right"));
  return cols;
}

/** O gravado, em centavos, é igual a round2(Σ cru) OU a Σ round2(linhas)? (as duas convenções legítimas; N9) */
export const bateComAlguma = (
  gravado: string | null | undefined,
  somaCrua: string,
  somaDasLinhasArredondadas: string,
): boolean =>
  mesmoValor(arredondar2(gravado), arredondar2(somaCrua)) ||
  mesmoValor(arredondar2(gravado), somaDasLinhasArredondadas);

/** Soma dos valores como ESTÃO IMPRESSOS (cada parcela arredondada a centavos antes de somar), em decimal exato. */
export const somaImpressa = (v: (string | null | undefined)[]): string =>
  somarDecimais(v.map((x) => arredondar2(x)));

/* ================================== itens =================================== */

interface ItemImpresso {
  lancto: string;
  chave: { codigo: string; descricao: string };
  grupo: string;
  regra: string;
  descontos: string;
  total: string | null;
  quant: string | null;
  linha: Record<string, string>;
}

function descontosDoItem(i: Linha): string {
  const t = descontosBR(i.ite_descontos);
  if (t !== "") return t;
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

function itensImpressos(d: DadosDocumento): ItemImpresso[] {
  const ocCab = limpo(d.cab.ped_oc);
  return d.itens.map((i) => {
    const ocLinha = limpo(d.ocPorItem.get(i.lancto ?? ""));
    const oc = ocLinha !== "" ? ocLinha : ocCab;
    const p = d.produtos.get(i.proid ?? "");
    const codigo = limpo(i.ite_produto);
    const original = limpo(p?.original);
    const conv = limpo(p?.conversao);
    const lancto = i.lancto ?? "";
    const gcod = d.grupoDoItem.get(lancto) ?? "";
    const descontos = descontosDoItem(i);
    return {
      lancto,
      chave: { codigo, descricao: limpo(i.ite_nomeprod) },
      grupo: gcod,
      regra: (i.ite_camada_preco ?? "L").trim().toUpperCase(),
      descontos,
      total: i.totliquido,
      quant: i.quant,
      linha: {
        seq: i.seq ?? "—",
        codigo,
        original: original !== "" && original !== codigo ? original : "",
        descricao: limpo(i.ite_nomeprod),
        complemento: limpo(i.ite_embuch),
        conversao: conv.slice(0, 40),
        oc,
        qtd: quantidadeBR(i.quant),
        bruto: dinheiroBR(i.puni),
        desc: descontos,
        liq: dinheiroBR(i.puniliq),
        // total de linha em CENTAVOS (o legado grava totais com até 11 casas); preço unitário = gravado ARREDONDADO a 4 casas
        total: dinheiroBR(arredondar2(i.totliquido)),
        ipi: i.ipi === null ? "" : percentualBR(i.ipi),
        st: i.st === null ? "" : percentualBR(i.st),
        totipi: dinheiroBR(arredondar2(i.valcomipi)),
        totimp: dinheiroBR(arredondar2(i.valcomst)),
      },
    };
  });
}

function ordenar(itens: ItemImpresso[], f: FormatoDocumento): ItemImpresso[] {
  const a = [...itens];
  if (f.ordem === "codigo")
    a.sort((x, y) => natural.compare(x.chave.codigo, y.chave.codigo));
  else if (f.ordem === "descricao")
    a.sort((x, y) => natural.compare(x.chave.descricao, y.chave.descricao));
  return a; // digitação: a ordem de `ite_lancto` que o leitor já devolveu
}

function agrupar(
  itens: ItemImpresso[],
  d: DadosDocumento,
  f: FormatoDocumento,
  colunas: ColunaFoto[],
): GrupoFoto[] {
  const montar = (titulo: string | null, lista: ItemImpresso[]): GrupoFoto => ({
    titulo,
    linhas: lista.map((i) => colunas.map((c) => i.linha[c.id] ?? "")),
    subtotal:
      titulo === null
        ? null
        : {
            itens: `${lista.length} ${lista.length === 1 ? "item" : "itens"}`,
            pecas: quantidadeBR(somarDecimais(lista.map((i) => i.quant))),
            // soma dos valores IMPRESSOS (cada linha já em centavos): a conta do grupo fecha à vista (C4)
            total: dinheiroBR(somaImpressa(lista.map((i) => i.total))),
          },
  });
  if (f.agrupar === "nenhum") return [montar(null, itens)];
  const chaves = new Map<string, ItemImpresso[]>();
  const titulos = new Map<string, string>();
  for (const i of itens) {
    let k: string;
    let t: string;
    if (f.agrupar === "desconto") {
      k = i.descontos;
      t = i.descontos === "" ? "Sem desconto" : `Descontos: ${i.descontos}`;
    } else if (f.agrupar === "grupo") {
      k = i.grupo;
      t =
        i.grupo === ""
          ? "Sem grupo"
          : `Grupo ${i.grupo}${d.grupos.get(i.grupo) ? ` — ${limpo(d.grupos.get(i.grupo))}` : ""}`;
    } else {
      const r = REGRA[i.regra] ?? REGRA.L!;
      k = String(r[0]);
      t = r[1];
    }
    if (!chaves.has(k)) {
      chaves.set(k, []);
      titulos.set(k, t);
    }
    chaves.get(k)!.push(i);
  }
  let ordemChaves = [...chaves.keys()];
  if (f.agrupar === "regra_preco")
    ordemChaves = ordemChaves.sort((a, b) => Number(a) - Number(b));
  return ordemChaves.map((k) => montar(titulos.get(k)!, chaves.get(k)!));
}

/* ================================== totais ================================== */

function totaisExtra(
  d: DadosDocumento,
  f: FormatoDocumento,
  avisos: AvisoDocumento[],
): Fotografia["totais"] {
  const t: Fotografia["totais"] = [];
  const n = d.itens.length;
  t.push({ rotulo: "Itens", valor: String(n), forte: false });
  if (f.totais_extra.includes("pecas"))
    t.push({
      rotulo: "Peças",
      valor: quantidadeBR(somarDecimais(d.itens.map((i) => i.quant))),
      forte: false,
    });
  if (f.totais_extra.includes("caixas")) {
    let ok = n > 0;
    let caixas = 0n;
    for (const i of d.itens) {
      const emb = Number.parseInt(
        d.produtos.get(i.proid ?? "")?.embalagem ?? "0",
        10,
      );
      const q = /^(\d+)(?:\.0+)?$/.exec(i.quant ?? "");
      if (!(emb > 0) || !q || BigInt(q[1]!) % BigInt(emb) !== 0n) {
        ok = false;
        break;
      }
      caixas += BigInt(q[1]!) / BigInt(emb);
    }
    if (ok)
      t.push({ rotulo: "Caixas", valor: caixas.toString(), forte: false });
    else
      avisos.push({
        codigo: "CAIXAS_INCOMPLETO",
        mensagem:
          "O total de caixas não saiu: há item sem embalagem cadastrada ou com quantidade fora do múltiplo.",
      });
  }
  if (f.totais_extra.includes("peso")) {
    const partes = d.itens.map((i) =>
      multiplicarDecimais(i.quant, d.produtos.get(i.proid ?? "")?.peso),
    );
    const semPeso = d.itens.some((i) => {
      const p = d.produtos.get(i.proid ?? "")?.peso;
      return !p || /^0+(\.0+)?$/.test(p);
    });
    if (!semPeso && n > 0)
      t.push({
        rotulo: "Peso",
        valor: `${quantidadeBR(somarDecimais(partes))} kg`,
        forte: false,
      });
    else
      avisos.push({
        codigo: "PESO_INCOMPLETO",
        mensagem: "O peso total não saiu: há produto sem peso cadastrado.",
      });
  }
  return t;
}

/**
 * Código de conferência (RN-ENV-P7): SHA-256 do CONTEÚDO impresso + parâmetros do formato + o logo de ORIGEM. Larguras de
 * coluna são desenho e ficam FORA do hash (mudar o desenho não muda a identidade do conteúdo).
 */
export function calcularHash(
  fotografia: Fotografia,
  formato: FormatoDocumento,
  origemDoLogo: { rep: string | null; industria: string | null },
): string {
  return sha(canonico(entradaDoHash(fotografia, formato, origemDoLogo)));
}

/** A entrada EXATA do hash (F10e-3 grava `JSON.parse(canonico(entrada))` em `pedido_envio.env_fotografia`). */
export function entradaDoHash(
  fotografia: Fotografia,
  formato: FormatoDocumento,
  origemDoLogo: { rep: string | null; industria: string | null },
): {
  fotografia: unknown;
  formato: FormatoDocumento;
  imagens: { rep: string | null; industria: string | null };
} {
  return {
    fotografia: {
      ...fotografia,
      colunas: fotografia.colunas.map((c) => ({
        id: c.id,
        titulo: c.titulo,
        alinhar: c.alinhar,
        codigo: c.codigo,
      })),
    },
    formato,
    imagens: origemDoLogo,
  };
}

/* ================================== montagem ================================ */

export interface OpcoesMontagem {
  /** Refazer o documento SEM logotipos (a geração falhou por causa de imagem): aviso `LOGO_INVALIDO`. */
  semLogos?: boolean;
}

export function montarDocumento(
  d: DadosDocumento,
  formatoPedido: FormatoDocumento,
  opcoes: OpcoesMontagem = {},
): DocumentoMontado {
  const avisos: AvisoDocumento[] = [];
  const f: FormatoDocumento = {
    ...formatoPedido,
    identificacao: [...formatoPedido.identificacao],
    totais_extra: [...formatoPedido.totais_extra],
    secoes: [...formatoPedido.secoes],
    logos: [...formatoPedido.logos],
  };
  const usaMenor = d.industria?.menor === "true";
  if (f.agrupar === "regra_preco" && !usaMenor) {
    f.agrupar = "nenhum";
    avisos.push({
      codigo: "AGRUPAMENTO_IGNORADO",
      mensagem:
        "A indústria não usa menor preço: os itens saem sem agrupar por regra de preço.",
    });
  }

  const cab = d.cab;
  const sit = (cab.ped_situacao ?? "").trim().toUpperCase();
  if (!SO_VENDA.has(sit)) {
    avisos.push({
      codigo: "SITUACAO_NAO_E_VENDA",
      mensagem: `Este documento é ${tituloDoDocumento(sit).toLowerCase()}: confira antes de mandar à indústria.`,
    });
  }
  if (d.transmissao.estado === "reaberto_precisa_retransmitir") {
    avisos.push({
      codigo: "PEDIDO_PRECISA_RETRANSMITIR",
      mensagem: "Pedido reaberto: precisa ser enviado de novo à indústria.",
    });
  }

  // ---- imagens: acima do limite o servidor REDUZ em memória (nada é gravado); só se não couber/for ilegível sai sem logo
  const imagens: ImagensDoDocumento = { rep: null, industria: null };
  /** o que entra no código de conferência: o logo de ORIGEM (+ a versão da redução se houve), nunca o PNG recomprimido */
  const origemDoLogo: { rep: string | null; industria: string | null } = {
    rep: null,
    industria: null,
  };
  const logo = (
    bruto: string | null | undefined,
    quem: string,
  ): { uso: string; origem: string } | null => {
    const r = imagemValida(bruto);
    if (r === null) return null;
    if (opcoes.semLogos) {
      avisos.push({
        codigo: "LOGO_INVALIDO",
        mensagem: `O logotipo ${quem} não pôde ser usado no PDF: o documento saiu sem ele.`,
      });
      return null;
    }
    if (r === "ok") {
      // assinatura válida não basta: decodifica por inteiro (e confere o teto de megapixels) antes de entregar ao PDF
      if (logotipoDecodificaEmCache(bruto!)) {
        return { uso: bruto!.trim(), origem: sha(bruto!.trim()) };
      }
      avisos.push({
        codigo: "LOGO_INVALIDO",
        mensagem: `O logotipo ${quem} está corrompido ou grande demais em pixels: o documento saiu sem ele.`,
      });
      return null;
    }
    const menor =
      r === "grande" ? reduzirLogotipoEmCache(bruto!, LIMITE_LOGO) : null;
    if (menor !== null) {
      avisos.push({
        codigo: "LOGO_REDUZIDO",
        mensagem: `O logotipo ${quem} era grande e foi reduzido só para este documento (a ficha não muda).`,
      });
      return { uso: menor, origem: `${sha(bruto!.trim())}:${VERSAO_REDUCAO}` };
    }
    avisos.push({
      codigo: r === "invalida" ? "LOGO_INVALIDO" : "LOGO_GRANDE",
      mensagem:
        r === "invalida"
          ? `O logotipo ${quem} não é PNG nem JPEG válido: o documento saiu sem ele.`
          : `O logotipo ${quem} é grande demais e não foi possível reduzir: o documento saiu sem ele.`,
    });
    return null;
  };
  if (f.logos.includes("rep")) {
    const l = logo(d.empresa?.emp_logotipo, "da empresa");
    imagens.rep = l?.uso ?? null;
    origemDoLogo.rep = l?.origem ?? null;
  }
  if (f.logos.includes("industria")) {
    const l = logo(d.industria?.for_logotipo, "da indústria");
    imagens.industria = l?.uso ?? null;
    origemDoLogo.industria = l?.origem ?? null;
  }

  // ---- itens e colunas
  const impressos = ordenar(itensImpressos(d), f);
  // coluna opcional vazia em TODAS as linhas some (não gasta largura à toa); código e descrição ficam sempre
  const OPCIONAIS = new Set(["original", "complemento", "conversao", "oc"]);
  // «Pedido do cliente» por linha: só quando ALGUMA linha tem OC própria diferente da do cabeçalho (senão repetiria o cabeçalho)
  const ocCab = limpo(d.cab.ped_oc);
  const ocDiferente = d.itens.some((i) => {
    const o = limpo(d.ocPorItem.get(i.lancto ?? ""));
    return o !== "" && o !== ocCab;
  });
  // «Total c/ IPI» e «Total c/ IPI e ST»: coluna só com «—» (valor nulo em TODOS os itens) some; parcial avisa
  const rawImposto = { totipi: "valcomipi", totimp: "valcomst" } as const;
  const temImposto = (id: keyof typeof rawImposto): number =>
    d.itens.filter((i) => i[rawImposto[id]] !== null).length;
  const colunas = colunasDe(f).filter((c) => {
    if (c.id === "oc") return ocDiferente;
    if (c.id === "totipi" || c.id === "totimp")
      return temImposto(c.id) > 0 || d.itens.length === 0;
    return (
      !OPCIONAIS.has(c.id) ||
      impressos.some((i) => (i.linha[c.id] ?? "") !== "")
    );
  });
  for (const id of ["totipi", "totimp"] as const) {
    const n = temImposto(id);
    if (colunas.some((c) => c.id === id) && n < d.itens.length) {
      avisos.push({
        codigo: "IMPOSTOS_INCOMPLETOS",
        mensagem: `${d.itens.length - n} item(ns) sem ${id === "totipi" ? "total com IPI" : "total com IPI e ST"} gravado: a coluna mostra «—» nessas linhas.`,
      });
    }
  }
  const grupos = agrupar(impressos, d, f, colunas);

  // ---- totais: o cabeçalho GRAVADO manda; divergência vira aviso, nunca correção silenciosa
  const t = d.totais;
  const somaItens = somarDecimais(d.itens.map((i) => i.totliquido));
  // pedido SEM itens e com total gravado diferente de zero também diverge (soma de nada = 0)
  // N9: NÃO diverge quando o gravado (em centavos) bate com round2(Σ cru dos itens) OU com Σ round2(linhas) — a convenção do
  // V1 grava o cabeçalho como a soma das linhas JÁ arredondadas (40 pedidos do ensaio). Sem tolerância por n × 0,005:
  // se não bate com nenhuma das duas convenções, a diferença é real (mesmo de 1 centavo) e o alerta aparece.
  const divergeLiquido = !bateComAlguma(
    t.liquido,
    somaItens,
    somaImpressa(d.itens.map((i) => i.totliquido)),
  );
  if (divergeLiquido) {
    avisos.push({
      campo: "liquido",
      codigo: "TOTAIS_DIVERGENTES",
      mensagem: `A soma dos itens (${reaisBR(somaItens)}) difere do total gravado (${reaisBR(t.liquido)}). O documento mostra o total gravado.`,
    });
  }
  const totais = totaisExtra(d, f, avisos);
  if (f.precos !== "liquido")
    totais.push({
      rotulo: "Total bruto",
      valor: reaisBR(t.bruto),
      forte: false,
    });
  if (f.precos === "bruto_liquido")
    totais.push({
      rotulo: "Desconto",
      valor: percentualBR(t.desconto_pct),
      forte: false,
    });
  const comImposto = f.impostos !== "nenhum";
  totais.push({
    rotulo: "Total líquido",
    valor: reaisBR(t.liquido),
    forte: !comImposto,
  });
  /** linha de ATENÇÃO no bloco de totais: divergência REAL nunca é rotulada de arredondamento (N1) */
  const alerta = (texto: string): void => {
    totais.push({ rotulo: texto, valor: "", forte: false, alerta: true });
  };
  // C4 (decisão do Hamilton, 23/11) + N1: o total GRAVADO manda. SÓ quando round2(Σ cru dos itens) == round2(total gravado)
  // a diferença para a soma das linhas impressas é de ARREDONDAMENTO e aparece com sinal; divergência REAL = alerta honesto.
  if (divergeLiquido) {
    alerta(
      `Atenção: a soma dos itens (${reaisBR(somaItens)}) difere do total gravado do pedido (${reaisBR(t.liquido)}).`,
    );
  } else if (d.itens.length > 0) {
    const diferenca = somarDecimais([
      arredondar2(t.liquido),
      negarTexto(somaImpressa(d.itens.map((i) => i.totliquido))),
    ]);
    if (!mesmoValor(diferenca, "0")) {
      totais.push({
        rotulo: "Diferença de arredondamento",
        valor: reaisBR(diferenca),
        forte: false,
      });
    }
  }
  let alertouImposto = false;
  if (comImposto) {
    totais.push({ rotulo: "IPI", valor: reaisBR(t.ipi), forte: false });
    totais.push({
      rotulo: "Total com IPI",
      valor: reaisBR(t.com_ipi),
      forte: f.impostos === "ipi",
    });
    // N2/N3: mesma regra para o total COM IPI (linhas `valcomipi` × `ped_totalipi` gravado)
    if (d.itens.length > 0 && d.itens.every((i) => i.valcomipi !== null)) {
      const somaIpi = somarDecimais(d.itens.map((i) => i.valcomipi));
      if (
        !bateComAlguma(
          t.com_ipi,
          somaIpi,
          somaImpressa(d.itens.map((i) => i.valcomipi)),
        )
      ) {
        alertouImposto = true;
        avisos.push({
          campo: "com_ipi",
          codigo: "TOTAIS_DIVERGENTES",
          mensagem: `A soma dos itens com IPI (${reaisBR(somaIpi)}) difere do total com IPI gravado (${reaisBR(t.com_ipi)}). O documento mostra o total gravado.`,
        });
        alerta(
          `Atenção: a soma dos itens com IPI (${reaisBR(somaIpi)}) difere do total com IPI gravado do pedido (${reaisBR(t.com_ipi)}).`,
        );
      } else if (f.impostos === "ipi" && f.preco_com_ipi) {
        // a coluna «Total c/ IPI» está no papel: a conta fecha à vista com a diferença de arredondamento
        const dif = somarDecimais([
          arredondar2(t.com_ipi),
          negarTexto(somaImpressa(d.itens.map((i) => i.valcomipi))),
        ]);
        if (!mesmoValor(dif, "0"))
          totais.push({
            rotulo: "Diferença de arredondamento (com IPI)",
            valor: reaisBR(dif),
            forte: false,
          });
      }
    }
  }
  if (f.impostos === "ipi_st") {
    const semSt = d.itens.some((i) => i.valcomst === null);
    if (!semSt && d.itens.length > 0) {
      const totalSt = somaImpressa(d.itens.map((i) => i.valcomst));
      totais.push({
        rotulo: "Total com IPI e ST",
        valor: reaisBR(totalSt),
        forte: true,
      });
      // N3/N10: «com IPI e ST» menor que «com IPI» nunca passa em silêncio — e compara a MESMA base impressa
      // (Σ round2 de valcomst × Σ round2 de valcomipi dos itens), nunca com o total do cabeçalho (outra base).
      if (d.itens.every((i) => i.valcomipi !== null)) {
        const totalIpiImpresso = somaImpressa(d.itens.map((i) => i.valcomipi));
        const abaixo = somarDecimais([totalSt, negarTexto(totalIpiImpresso)]);
        if (abaixo.startsWith("-") && !divergeLiquido && !alertouImposto) {
          alerta(
            `Atenção: o total com IPI e ST (${reaisBR(totalSt)}) é menor que o total com IPI dos itens (${reaisBR(totalIpiImpresso)}). Confira os itens.`,
          );
        }
      }
    }
  }

  // ---- identificação
  const numero = limpo(cab.ped_pedido);
  const ind = d.industria;
  const emp = d.empresa;
  const cli = d.cliente;
  const cidadeUf = (
    c: string | null | undefined,
    u: string | null | undefined,
  ): string => junta([c, u], "/");

  const endereco = (
    rua: string | null | undefined,
    num: string | null | undefined,
    compl: string | null | undefined,
    bairro: string | null | undefined,
    cidade: string | null | undefined,
    uf: string | null | undefined,
    cep: string | null | undefined,
  ): string =>
    junta([
      junta([rua, num], ", "),
      compl,
      bairro,
      cidadeUf(cidade, uf),
      limpo(cep) ? `CEP ${cepBR(cep)}` : "",
    ]);

  const rep = {
    nome: limpo(emp?.emp_nome) || "Representação comercial",
    linhas: [
      emp?.emp_cnpj ? `CNPJ ${cnpjOuCpfBR(emp.emp_cnpj)}` : "",
      endereco(
        emp?.emp_endereco,
        null,
        null,
        emp?.emp_bairro,
        emp?.emp_cidade,
        emp?.emp_uf,
        emp?.emp_cep,
      ),
      limpo(emp?.emp_fones) ? `Fone ${limpo(emp?.emp_fones)}` : "",
    ].filter((x) => x !== ""),
  };

  const codRep = (ind?.codrep ?? "").trim();
  const industria = {
    nome:
      limpo(ind?.for_nomered) ||
      limpo(ind?.for_nome) ||
      `Indústria ${cab.ped_industria}`,
    linhas: [
      limpo(ind?.for_nome) && limpo(ind?.for_nome) !== limpo(ind?.for_nomered)
        ? limpo(ind?.for_nome)
        : "",
      codRep !== "" && codRep !== "0"
        ? `Cód. do representante na indústria: ${codRep}`
        : "",
    ].filter((x) => x !== ""),
  };

  const cliente = {
    nome:
      limpo(cli?.cli_nome) ||
      limpo(cli?.cli_nomred) ||
      `Cliente ${cab.ped_cliente}`,
    linhas: [
      limpo(cli?.cli_nomred) && limpo(cli?.cli_nomred) !== limpo(cli?.cli_nome)
        ? `Nome reduzido: ${limpo(cli?.cli_nomred)}`
        : "",
      junta(
        [
          cli?.cli_cnpj ? `CNPJ/CPF ${cnpjOuCpfBR(cli.cli_cnpj)}` : "",
          limpo(cli?.cli_inscricao) ? `IE ${limpo(cli?.cli_inscricao)}` : "",
          limpo(cli?.cli_suframa) ? `SUFRAMA ${limpo(cli?.cli_suframa)}` : "",
        ],
        "  ·  ",
      ),
      endereco(
        cli?.cli_endereco,
        cli?.cli_endnum,
        cli?.cli_complemento,
        cli?.cli_bairro,
        cli?.cli_cidade,
        cli?.cli_uf,
        cli?.cli_cep,
      ),
      junta(
        [
          limpo(cli?.cli_fone1) ? `Fone ${limpo(cli?.cli_fone1)}` : "",
          limpo(cli?.cli_email) ? `E-mail ${limpo(cli?.cli_email)}` : "",
          limpo(cli?.cli_emailnfe)
            ? `E-mail NF-e ${limpo(cli?.cli_emailnfe)}`
            : "",
        ],
        "  ·  ",
      ),
      limpo(cab.ped_cliind)
        ? `Cód. do cliente na indústria: ${limpo(cab.ped_cliind)}`
        : "",
    ].filter((x) => x !== ""),
  };

  let cobranca: string | null = null;
  if (f.secoes.includes("cobranca") && limpo(cli?.cli_endcob) !== "") {
    const principal = endereco(
      cli?.cli_endereco,
      cli?.cli_endnum,
      null,
      cli?.cli_bairro,
      cli?.cli_cidade,
      cli?.cli_uf,
      cli?.cli_cep,
    );
    const cob = endereco(
      cli?.cli_endcob,
      null,
      null,
      cli?.cli_baicob,
      cli?.cli_cidcob,
      cli?.cli_ufcob,
      cli?.cli_cepcob,
    );
    if (cob !== "" && cob !== principal) cobranca = cob;
  }

  let transportadora: Fotografia["transportadora"] = null;
  if (f.secoes.includes("transportadora")) {
    const tr = d.transportadora;
    transportadora = tr
      ? {
          nome: limpo(tr.tra_nome) || "Transportadora",
          linhas: [
            junta(
              [
                tr.tra_cgc ? `CNPJ ${cnpjOuCpfBR(tr.tra_cgc)}` : "",
                limpo(tr.tra_fone) ? `Fone ${limpo(tr.tra_fone)}` : "",
                limpo(tr.tra_email) ? `E-mail ${limpo(tr.tra_email)}` : "",
              ],
              "  ·  ",
            ),
          ].filter((x) => x !== ""),
        }
      : { nome: "Não informada", linhas: [] };
  }

  const meta: [string, string][] = [
    ["Data do pedido", dataBR(cab.ped_data)],
    ["Nº na indústria", limpo(cab.ped_pedindustria) || "—"],
    ["Pedido do cliente (OC)", limpo(cab.ped_oc) || "—"],
    ["Vendedor", limpo(d.vendedor) || "—"],
    ["Tabela de preços", limpo(cab.ped_tabela) || "—"],
    ["Pagamento", limpo(cab.ped_condpag) || "—"],
    ["Frete", freteTexto(cab.ped_tipofrete)],
    ["Comprador", limpo(cab.ped_comprador) || "—"],
  ];

  const obsPedido = limpo(cab.ped_obs);
  const semCr = (t: string | null | undefined): string =>
    (t ?? "").split(String.fromCharCode(13)).join("").trim();
  const obsCliente = semCr(d.observacaoParticular);
  const observacao = obsPedido !== "" ? semCr(cab.ped_obs) : obsCliente || null;
  const observacaoTitulo =
    obsPedido === "" && obsCliente !== ""
      ? "Observação do cliente"
      : "Observações";

  const titulo = tituloDoDocumento(sit);
  const fotografia: Fotografia = {
    layout: 1,
    titulo,
    numero,
    rep,
    industria,
    meta,
    cliente,
    cobranca,
    transportadora,
    colunas,
    grupos,
    totais,
    observacao,
    observacao_titulo: observacaoTitulo,
    resumo: `${titulo} nº ${numero} — ${cliente.nome}`,
    secoes: {
      assinatura: f.secoes.includes("assinatura"),
      nao_recibo: f.secoes.includes("nao_recibo"),
    },
  };

  const hashDocumento = calcularHash(fotografia, f, origemDoLogo);
  return {
    fotografia,
    imagens,
    formato: f,
    conferencia: hashDocumento.slice(0, 8).toUpperCase(),
    hashDocumento,
    entradaDoHash: entradaDoHash(fotografia, f, origemDoLogo),
    avisos,
  };
}
