/**
 * Catálogo do cubo de VENDAS do lado da tela: dimensões (com requisito), presets ("as perguntas") e a validação
 * LOCAL da espec — a mesma que o servidor faz, para o usuário ler o motivo antes de esperar 400/422.
 * A lista branca de verdade (SQL) mora no servidor; aqui só o que a tela precisa para montar e explicar.
 */
import type { Ordenacao } from "./tipos";

export interface DimCampo {
  id: string;
  rotulo: string;
  grupo: "Quem" | "Onde" | "Quando" | "O quê";
  /** Só pode ficar em LINHAS (produto: milhares de membros explodiriam as colunas). */
  soLinhas?: boolean;
  /** Texto curto ao lado do campo ("exige indústria e período"). */
  requisito?: string;
  /** Quais filtros o requisito exige. */
  exige?: Array<"industria" | "periodo">;
}

export const DIMENSOES: DimCampo[] = [
  { id: "industria", rotulo: "Indústria", grupo: "O quê" },
  {
    id: "produto",
    rotulo: "Produto",
    grupo: "O quê",
    soLinhas: true,
    requisito: "exige 1 indústria e período",
    exige: ["industria", "periodo"],
  },
  { id: "grupo_produto", rotulo: "Grupo de produto", grupo: "O quê" },
  {
    id: "pedido",
    rotulo: "Pedido",
    grupo: "O quê",
    requisito: "exige período",
    exige: ["periodo"],
  },
  { id: "cliente", rotulo: "Cliente", grupo: "Quem" },
  { id: "rede", rotulo: "Rede", grupo: "Quem" },
  { id: "raiz_cnpj", rotulo: "Raiz do CNPJ", grupo: "Quem" },
  { id: "vendedor_autoria", rotulo: "Quem tirou o pedido", grupo: "Quem" },
  { id: "vendedor_carteira", rotulo: "Dono da carteira", grupo: "Quem" },
  { id: "uf", rotulo: "UF", grupo: "Onde" },
  { id: "cidade", rotulo: "Cidade", grupo: "Onde" },
  { id: "ano", rotulo: "Ano", grupo: "Quando" },
  { id: "trimestre", rotulo: "Trimestre", grupo: "Quando" },
  { id: "mes", rotulo: "Mês", grupo: "Quando" },
  { id: "situacao", rotulo: "Situação", grupo: "Quando" },
];

export const DIM_POR_ID: Record<string, DimCampo> = Object.fromEntries(
  DIMENSOES.map((d) => [d.id, d]),
);

export const rotuloDimensao = (id: string): string => DIM_POR_ID[id]?.rotulo ?? id;

/** Ordem de exibição das medidas no painel. */
export const ORDEM_MEDIDAS = ["valor", "qtd", "pedidos", "clientes", "ultimaCompra", "ticket"];

export const LIMITES = { linhas: 4, colunas: 2, total: 5 } as const;

export interface FiltrosRequisito {
  dataIni: string;
  dataFim: string;
  industrias: number[];
}

/** Devolve a mensagem do 1º problema da espec, ou `null` se está pronta para ir ao servidor. */
export function validarEspec(
  linhas: string[],
  colunas: string[],
  medidas: string[],
  f: FiltrosRequisito,
): string | null {
  if (linhas.length === 0) return "Arraste ao menos uma dimensão para as Linhas.";
  if (medidas.length === 0) return "Marque ao menos uma medida.";
  if (linhas.length > LIMITES.linhas) return `No máximo ${LIMITES.linhas} dimensões nas Linhas.`;
  if (colunas.length > LIMITES.colunas)
    return `No máximo ${LIMITES.colunas} dimensões nas Colunas.`;
  if (linhas.length + colunas.length > LIMITES.total)
    return `No máximo ${LIMITES.total} dimensões no total (Linhas + Colunas).`;
  for (const id of colunas) {
    if (DIM_POR_ID[id]?.soLinhas) return `"${rotuloDimensao(id)}" só pode ficar nas Linhas.`;
  }
  for (const id of [...linhas, ...colunas]) {
    const d = DIM_POR_ID[id];
    if (!d?.exige) continue;
    if (d.exige.includes("periodo") && !(f.dataIni && f.dataFim))
      return `"${d.rotulo}" exige período: preencha De e Até.`;
    if (d.exige.includes("industria") && f.industrias.length === 0)
      return `"${d.rotulo}" exige filtrar por indústria: escolha ao menos uma no filtro.`;
  }
  if (f.dataIni && f.dataFim && f.dataIni > f.dataFim)
    return "O período está invertido: a data De é depois da data Até.";
  return null;
}

export interface Preset {
  id: string;
  rotulo: string;
  linhas: string[];
  colunas: string[];
  medidas: string[];
  ordenar?: Extract<Ordenacao, object>;
  /** Liga a Curva ABC (classe, % do total, % acumulado) sobre a medida valor. */
  abc?: boolean;
  /** Liga o Δ entre as duas últimas colunas de tempo. */
  comparar?: boolean;
  /** Compara o MESMO trecho do ano em todos os anos (YTD alinhado). */
  mesmoPeriodo?: boolean;
  /** Período que a pergunta pede ao ser escolhida (omitido = não mexe nas datas). */
  periodo?: "esteAno" | "tresAnos";
}

/** As perguntas — escolher um só PREENCHE a espec; o usuário continua podendo mexer. */
export const PRESETS: Preset[] = [
  {
    id: "industria-mes",
    rotulo: "Vendas por indústria, mês a mês",
    linhas: ["industria"],
    colunas: ["mes"],
    medidas: ["valor", "pedidos"],
  },
  {
    id: "quem-comprou",
    rotulo: "Quem comprou de cada indústria",
    linhas: ["industria", "cliente"],
    colunas: ["ano"],
    medidas: ["valor", "pedidos"],
  },
  {
    id: "cliente-industria",
    rotulo: "Vendas por cliente e indústria",
    linhas: ["cliente"],
    colunas: ["industria"],
    medidas: ["valor"],
  },
  {
    id: "ano-a-ano",
    rotulo: "Evolução ano a ano",
    linhas: ["industria"],
    colunas: ["ano"],
    medidas: ["valor", "qtd", "ticket"],
    ordenar: { medida: "valor", direcao: "desc" },
  },
  {
    id: "regiao",
    rotulo: "Vendas por região",
    linhas: ["uf", "rede"],
    colunas: ["ano"],
    medidas: ["valor", "clientes"],
  },
  {
    id: "abc-clientes",
    rotulo: "Curva ABC de clientes",
    linhas: ["cliente"],
    colunas: [],
    medidas: ["valor"],
    ordenar: { medida: "valor", direcao: "desc" },
    abc: true,
    periodo: "esteAno",
  },
  {
    id: "abc-produtos",
    rotulo: "Curva ABC de produtos (1 indústria)",
    linhas: ["produto"],
    colunas: [],
    medidas: ["valor"],
    ordenar: { medida: "valor", direcao: "desc" },
    abc: true,
    periodo: "esteAno",
  },
  {
    id: "comparar-anos",
    rotulo: "Comparar anos (mesmo período)",
    linhas: ["industria"],
    colunas: ["ano"],
    medidas: ["valor"],
    ordenar: { medida: "valor", direcao: "desc" },
    comparar: true,
    mesmoPeriodo: true,
    periodo: "tresAnos",
  },
  {
    id: "clientes-subiram-cairam",
    rotulo: "Clientes: quem subiu e quem caiu",
    linhas: ["cliente"],
    colunas: ["ano"],
    medidas: ["valor"],
    ordenar: { medida: "valor", direcao: "desc" },
    comparar: true,
    mesmoPeriodo: true,
    periodo: "tresAnos",
  },
  {
    id: "itens-mes",
    rotulo: "Itens mês a mês (1 indústria)",
    linhas: ["produto"],
    colunas: ["mes"],
    medidas: ["valor", "qtd"],
    ordenar: { medida: "valor", direcao: "desc" },
    periodo: "esteAno",
  },
  {
    id: "quem-compra-item",
    rotulo: "Quem compra cada item (1 indústria)",
    linhas: ["produto", "cliente"],
    colunas: [],
    medidas: ["valor", "qtd"],
    ordenar: { medida: "valor", direcao: "desc" },
    periodo: "esteAno",
  },
  {
    id: "itens-subiram-cairam",
    rotulo: "Itens: quem subiu e quem caiu (1 indústria)",
    linhas: ["produto"],
    colunas: ["ano"],
    medidas: ["valor"],
    ordenar: { medida: "valor", direcao: "desc" },
    comparar: true,
    mesmoPeriodo: true,
    periodo: "tresAnos",
  },
  {
    id: "compra-unica",
    rotulo: "Itens de compra única (1 indústria)",
    linhas: ["produto"],
    colunas: [],
    medidas: ["pedidos", "valor", "ultimaCompra"],
    ordenar: { medida: "pedidos", direcao: "asc" },
    periodo: "esteAno",
  },
  {
    id: "equipe",
    rotulo: "Equipe: quem tirou os pedidos",
    linhas: ["vendedor_autoria", "industria"],
    colunas: ["mes"],
    medidas: ["valor", "pedidos"],
  },
];
