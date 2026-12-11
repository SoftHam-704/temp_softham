/**
 * Detalhamento (drill) do Mapa de Vendas: descer de uma linha para o que ela contém — rede › cliente › pedido › item.
 * Puro e testável. O servidor aceita os filtros correspondentes (`cuboVendas.listaBranca.ts`, provados: a soma do nível de
 * baixo é exatamente o valor da linha clicada).
 *
 * Regra: o detalhe de uma linha é o MESMO recorte em que ela está + a própria linha como filtro. Por isso os filtros vêm de
 * TODAS as dimensões do caminho da linha (ex.: [indústria, cliente] → filtra a indústria E o cliente), e a próxima
 * dimensão é a seguinte à mais funda.
 */
import type { ValorDim } from "./tipos";

export interface FiltrosDrill {
  rede?: string[];
  raiz_cnpj?: string[];
  pedido?: string[];
  cliente?: number[];
  industria?: number[];
  uf?: string[];
  vendedor_autoria?: number[];
  vendedor_carteira?: number[];
}

/** Para cada dimensão, o que se vê ao detalhá-la. Dimensão ausente = não tem detalhe. */
const PROXIMA: Record<string, { dim: string; texto: string }> = {
  rede: { dim: "cliente", texto: "Ver os clientes desta rede" },
  raiz_cnpj: { dim: "cliente", texto: "Ver os clientes deste CNPJ" },
  industria: { dim: "cliente", texto: "Ver os clientes desta indústria" },
  uf: { dim: "cliente", texto: "Ver os clientes deste estado" },
  vendedor_autoria: { dim: "cliente", texto: "Ver os clientes deste vendedor" },
  vendedor_carteira: { dim: "cliente", texto: "Ver os clientes desta carteira" },
  cliente: { dim: "pedido", texto: "Ver os pedidos deste cliente" },
  pedido: { dim: "produto", texto: "Ver os itens deste pedido" },
};

export function proximaDimensao(dim: string): { dim: string; texto: string } | null {
  return PROXIMA[dim] ?? null;
}

const inteiro = (v: ValorDim): number | null => {
  if (v === null || v === "") return null;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : null;
};
const texto = (v: ValorDim): string | null =>
  typeof v === "string" && v.length > 0 && v.length <= 120 ? v : null;

/**
 * Filtros que identificam UMA linha. `null` = a linha não pode ser detalhada (valor vazio: "(sem rede)", "(sem CNPJ válido)",
 * vendedor ausente — não existe filtro que pegue "ausente" sem arriscar pegar outra coisa).
 */
export function filtroDaLinha(dim: string, valor: ValorDim): FiltrosDrill | null {
  switch (dim) {
    case "rede": {
      const t = texto(valor);
      return t ? { rede: [t] } : null;
    }
    case "raiz_cnpj": {
      const t = texto(valor);
      return t ? { raiz_cnpj: [t] } : null;
    }
    case "uf": {
      const t = texto(valor);
      return t ? { uf: [t] } : null;
    }
    case "industria": {
      const n = inteiro(valor);
      return n === null ? null : { industria: [n] };
    }
    case "cliente": {
      const n = inteiro(valor);
      return n === null ? null : { cliente: [n] };
    }
    case "vendedor_autoria":
    case "vendedor_carteira": {
      const n = inteiro(valor);
      return n === null ? null : { [dim]: [n] };
    }
    case "pedido": {
      // chave composta "NÚMERO|INDÚSTRIA": o pedido só é único dentro da indústria
      if (typeof valor !== "string") return null;
      const i = valor.lastIndexOf("|");
      if (i <= 0) return null;
      const ped = valor.slice(0, i);
      const ind = inteiro(valor.slice(i + 1));
      return ind === null || ped.length > 120 ? null : { pedido: [ped], industria: [ind] };
    }
    default:
      return null;
  }
}

export interface PlanoDeDetalhe {
  /** A dimensão que passa a ser a linha. */
  proxima: { dim: string; texto: string };
  /** Filtros a ADICIONAR ao recorte atual (um por dimensão do caminho da linha). */
  filtros: FiltrosDrill;
  /** Nome do passo na trilha ("Rede GRUPO REAL"). */
  passo: string;
}

/** Plano completo do clique numa linha FOLHA, ou `null` se essa linha não desce. */
export function planoDeDetalhe(
  dimsDasLinhas: string[],
  caminho: ValorDim[],
  rotuloDaLinha: string,
  rotuloDaDim: (dim: string) => string,
): PlanoDeDetalhe | null {
  if (dimsDasLinhas.length === 0 || caminho.length !== dimsDasLinhas.length) return null; // só folha
  const mais = dimsDasLinhas[dimsDasLinhas.length - 1];
  const proxima = proximaDimensao(mais);
  if (!proxima) return null;
  const filtros: FiltrosDrill = {};
  for (let i = 0; i < dimsDasLinhas.length; i++) {
    const f = filtroDaLinha(dimsDasLinhas[i], caminho[i]);
    if (!f) return null; // qualquer nível do caminho sem filtro possível: não desce (evita detalhar o "ausente")
    Object.assign(filtros, f);
  }
  return { proxima, filtros, passo: `${rotuloDaDim(mais)}: ${rotuloDaLinha}` };
}

/** Junta filtros novos aos de detalhes anteriores: a mesma chave é SUBSTITUÍDA (o recorte mais novo vence). */
export const juntarFiltros = (atuais: FiltrosDrill, novos: FiltrosDrill): FiltrosDrill => ({
  ...atuais,
  ...novos,
});
