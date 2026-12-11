/**
 * LISTA BRANCA do cubo de Vendas — a ÚNICA fonte de SQL do pivot.
 *
 * Gerada do artefato do `dba` (`lista-branca.json`, 02/10/2026, provado contra o lab em modo somente-leitura).
 * Nada vem do cliente além do ID: dimensão, medida e filtro são escolhidos aqui; valores entram SEMPRE por
 * parâmetro `$N`. Qualquer id fora destas listas é recusado antes de virar SQL.
 *
 * Regras de dado embutidas (PIVOT-MOTOR-V2-DESENHO §3): valor = SUM(ite_totliquido) sem arredondar por item;
 * JOIN pedido+indústria; produto pela chave natural (indústria + código), nunca `ite_idproduto` nem
 * `pro_codigonormalizado`; UF = `cli_uf` (o `COALESCE(cid_uf, cli_uf)` do V1 errava 7 clientes); data < 1990
 * vira o balde "(data inválida)"; não há corte de "carga histórica": todo pedido P/F entra (Hamilton, 22/10/2026).
 */

export interface ChaveComposta {
  alias: string;
  sqlExpr: string;
}
export interface DimensaoBranca {
  id: string;
  rotulo: string;
  tipo: "int" | "text" | "date" | "composta";
  sqlExpr?: string;
  chaves?: ChaveComposta[];
  joins: string[];
  rotuloJoin?: string;
  rotuloSql: string;
  requer?: { filtros: string[]; topN?: boolean };
  aviso?: string;
  /** Consulta de cardinalidade do dba (documentação; o código NÃO a executa). */
  cardinalidade?: string;
}
export interface MedidaBranca {
  id: string;
  rotulo: string;
  aditiva: boolean;
  fase1?: string | null;
  fase2?: string | null;
  saida?: string;
  derivadaDe?: string[];
  nota?: string;
}
export interface FiltroBranco {
  id: string;
  sql: string;
  joins?: string[];
  onde: "ped" | "fato";
}
export interface ListaBranca {
  cubo: string;
  versao: string;
  joins: Record<string, string>;
  dependenciasJoin: Record<string, string[]>;
  dimensoes: DimensaoBranca[];
  medidas: MedidaBranca[];
  filtros: FiltroBranco[];
  limites: {
    tetoLinhasResultado: number;
    tetoCelulasGrade: number;
    statementTimeout: string;
    workMem: string;
  };
}

export const LISTA_BRANCA: ListaBranca = {
  cubo: "vendas",
  versao: "2026-10-02",
  joins: {
    clientes: "LEFT JOIN clientes c ON c.cli_codigo = p.ped_cliente",
    cidades: "LEFT JOIN public.cidades cid ON cid.cid_codigo = c.cli_idcidade",
    cad_prod:
      "LEFT JOIN cad_prod pr ON pr.pro_industria = i.ite_industria AND btrim(pr.pro_codprod) = btrim(i.ite_produto)",
  },
  dependenciasJoin: {
    cidades: ["clientes"],
  },
  dimensoes: [
    {
      id: "industria",
      rotulo: "Indústria",
      tipo: "int",
      sqlExpr: "i.ite_industria",
      joins: [],
      rotuloJoin:
        "LEFT JOIN fornecedores d_ind ON d_ind.for_codigo = a.industria",
      rotuloSql:
        "COALESCE(NULLIF(btrim(d_ind.for_nomered), ''), d_ind.for_nome, '(indústria #' || a.industria || ')')",
      cardinalidade: "SELECT count(*) FROM fornecedores",
    },
    {
      id: "cliente",
      rotulo: "Cliente",
      tipo: "int",
      sqlExpr: "p.ped_cliente",
      joins: [],
      rotuloJoin: "LEFT JOIN clientes d_cli ON d_cli.cli_codigo = a.cliente",
      rotuloSql:
        "COALESCE(NULLIF(btrim(d_cli.cli_nomred), ''), d_cli.cli_nome, '(cliente não cadastrado #' || a.cliente || ')')",
      cardinalidade: "SELECT count(*) FROM clientes",
    },
    {
      id: "rede",
      rotulo: "Rede",
      tipo: "text",
      sqlExpr:
        "(NULLIF(upper(regexp_replace(btrim(c.cli_redeloja), '\\s+', ' ', 'g')), '')) COLLATE \"C\"",
      joins: ["clientes"],
      rotuloSql: "COALESCE(a.rede, '(sem rede)')",
      aviso:
        "Rede é rótulo livre (VIRTUAL/VITUAL); 521 de 609 redes têm 1 loja. Mostrar o balde '(sem rede)' com contagem.",
    },
    {
      id: "raiz_cnpj",
      rotulo: "Raiz do CNPJ",
      tipo: "text",
      sqlExpr:
        "(CASE WHEN regexp_replace(c.cli_cnpj, '\\D', '', 'g') ~ '^[0-9]{14}$' AND regexp_replace(c.cli_cnpj, '\\D', '', 'g') !~ '^0+$' THEN left(regexp_replace(c.cli_cnpj, '\\D', '', 'g'), 8) END) COLLATE \"C\"",
      joins: ["clientes"],
      rotuloSql:
        "COALESCE(substr(a.raiz_cnpj,1,2) || '.' || substr(a.raiz_cnpj,3,3) || '.' || substr(a.raiz_cnpj,6,3), '(sem CNPJ válido)')",
    },
    {
      id: "vendedor_autoria",
      rotulo: "Quem tirou o pedido",
      tipo: "int",
      sqlExpr: "NULLIF(p.ped_vendedor, 0)::int",
      joins: [],
      rotuloJoin:
        "LEFT JOIN vendedores d_va ON d_va.ven_codigo = a.vendedor_autoria",
      rotuloSql:
        "COALESCE(d_va.ven_nome, CASE WHEN a.vendedor_autoria IS NULL THEN '(sem vendedor)' ELSE '(vendedor #' || a.vendedor_autoria || ')' END)",
      aviso:
        "Espaço de ID = vendedores.ven_codigo. NUNCA ven_codusu (8 = CAMILA por código, RODRIGO por codusu).",
    },
    {
      id: "vendedor_carteira",
      rotulo: "Dono da carteira",
      tipo: "int",
      sqlExpr: "c.cli_vendedor",
      joins: ["clientes"],
      rotuloJoin:
        "LEFT JOIN vendedores d_vc ON d_vc.ven_codigo = a.vendedor_carteira",
      rotuloSql:
        "COALESCE(d_vc.ven_nome, CASE WHEN a.vendedor_carteira IS NULL THEN '(sem dono de carteira)' ELSE '(vendedor #' || a.vendedor_carteira || ')' END)",
      aviso:
        "Carteira ATUAL do cliente (não histórica). Diverge da autoria em 32% do valor.",
    },
    {
      id: "produto",
      rotulo: "Produto",
      tipo: "composta",
      chaves: [
        {
          alias: "produto_industria",
          sqlExpr: "i.ite_industria",
        },
        {
          alias: "produto",
          sqlExpr: 'btrim(i.ite_produto) COLLATE "C"',
        },
      ],
      joins: [],
      rotuloJoin:
        "LEFT JOIN cad_prod d_pr ON d_pr.pro_industria = a.produto_industria AND btrim(d_pr.pro_codprod) = a.produto",
      rotuloSql:
        "a.produto || ' — ' || COALESCE(d_pr.pro_nome, '(não cadastrado: fila de identificação)')",
      requer: {
        filtros: ["industria", "periodo"],
        topN: true,
      },
      aviso:
        "Chave natural (indústria, código). NUNCA ite_idproduto (31,5% órfão) nem pro_codigonormalizado.",
    },
    {
      id: "grupo_produto",
      rotulo: "Grupo de produto",
      tipo: "int",
      sqlExpr: "pr.pro_grupo",
      joins: ["cad_prod"],
      rotuloJoin:
        "LEFT JOIN LATERAL (SELECT g.gru_nome FROM grupos g WHERE g.gru_codigo = a.grupo_produto ORDER BY g.gru_nome LIMIT 1) d_gr ON true",
      rotuloSql:
        "COALESCE(d_gr.gru_nome, CASE WHEN a.grupo_produto IS NULL THEN '(sem grupo / produto não cadastrado)' ELSE '(grupo #' || a.grupo_produto || ')' END)",
      aviso:
        "Grupo do cadastro ATUAL (ite_grupo está 100% vazio). grupos.gru_codigo não tem PK no V1: rótulo via LATERAL LIMIT 1.",
    },
    {
      id: "pedido",
      rotulo: "Pedido",
      tipo: "composta",
      chaves: [
        {
          alias: "pedido",
          sqlExpr: 'p.ped_pedido COLLATE "C"',
        },
        {
          alias: "pedido_industria",
          sqlExpr: "p.ped_industria",
        },
      ],
      joins: [],
      rotuloSql: "a.pedido",
      requer: {
        filtros: ["periodo"],
      },
    },
    {
      id: "uf",
      rotulo: "UF do cliente",
      tipo: "text",
      sqlExpr: "(NULLIF(upper(btrim(c.cli_uf)), '')) COLLATE \"C\"",
      joins: ["clientes"],
      rotuloSql: "COALESCE(a.uf, '(sem UF)')",
      aviso:
        "Definição ÚNICA = cli_uf. O V1 tinha COALESCE(cid_uf, cli_uf) e erra 7 clientes (cli_idcidade casado por substring: SERRA→AMPARO DO SERRA/MG).",
    },
    {
      id: "cidade",
      rotulo: "Cidade do cliente",
      tipo: "text",
      sqlExpr:
        "((CASE WHEN cid.cid_uf = upper(btrim(c.cli_uf)) THEN cid.cid_nome ELSE NULLIF(upper(btrim(c.cli_cidade)), '') END) || '/' || NULLIF(upper(btrim(c.cli_uf)), '')) COLLATE \"C\"",
      joins: ["clientes", "cidades"],
      rotuloSql: "COALESCE(a.cidade, '(sem cidade)')",
    },
    {
      id: "ano",
      rotulo: "Ano",
      tipo: "date",
      sqlExpr: "p.ano",
      joins: [],
      rotuloSql: "COALESCE(to_char(a.ano, 'YYYY'), '(data inválida)')",
    },
    {
      id: "trimestre",
      rotulo: "Trimestre",
      tipo: "date",
      sqlExpr: "p.trimestre",
      joins: [],
      rotuloSql:
        "COALESCE(to_char(a.trimestre, 'YYYY') || '-T' || to_char(a.trimestre, 'Q'), '(data inválida)')",
    },
    {
      id: "mes",
      rotulo: "Mês",
      tipo: "date",
      sqlExpr: "p.mes",
      joins: [],
      rotuloSql: "COALESCE(to_char(a.mes, 'YYYY-MM'), '(data inválida)')",
    },
    {
      id: "situacao",
      rotulo: "Situação do pedido",
      tipo: "text",
      sqlExpr: '(p.ped_situacao) COLLATE "C"',
      joins: [],
      rotuloSql: "a.situacao",
      aviso: "Mapa de rótulos (P, F, ...) vive no código, não no SQL.",
    },
  ],
  medidas: [
    {
      id: "valor",
      rotulo: "Valor (R$)",
      aditiva: true,
      fase1: "SUM(i.ite_totliquido::numeric)",
      fase2: "SUM(f1.valor)",
      saida: "round(a.valor, 2)",
    },
    {
      id: "qtd",
      rotulo: "Quantidade",
      aditiva: true,
      fase1: "SUM(i.ite_quant::numeric)",
      fase2: "SUM(f1.qtd)",
      saida: "a.qtd",
    },
    {
      id: "pedidos",
      rotulo: "Pedidos",
      aditiva: false,
      fase1: null,
      fase2: "COUNT(DISTINCT (f1._ped, f1._ped_ind))",
      saida: "a.pedidos",
      nota: "Chave = PK (ped_pedido, ped_industria). Não soma entre produtos/grupos (um pedido tem vários).",
    },
    {
      id: "clientes",
      rotulo: "Clientes",
      aditiva: false,
      fase1: null,
      fase2: "COUNT(DISTINCT f1._cli)",
      saida: "a.clientes",
    },
    {
      id: "ultima_compra",
      rotulo: "Última compra",
      aditiva: false,
      fase1: "MAX(p.data)",
      fase2: "MAX(f1.ultima_compra)",
      saida: "a.ultima_compra",
    },
    {
      id: "ticket",
      rotulo: "Ticket médio (R$)",
      aditiva: false,
      derivadaDe: ["valor", "pedidos"],
      saida: "round(a.valor / NULLIF(a.pedidos, 0), 2)",
    },
  ],
  filtros: [
    {
      id: "situacoes",
      sql: "p.ped_situacao = ANY($n::varchar[])",
      onde: "ped",
    },
    {
      id: "data_ini",
      sql: "p.ped_data >= $n::date",
      onde: "ped",
    },
    {
      id: "data_fim",
      sql: "p.ped_data <= $n::date",
      onde: "ped",
    },
    {
      id: "industria",
      sql: "i.ite_industria = ANY($n::int[])",
      onde: "fato",
    },
    {
      id: "cliente",
      sql: "p.ped_cliente = ANY($n::int[])",
      onde: "fato",
    },
    {
      id: "uf",
      sql: "NULLIF(upper(btrim(c.cli_uf)), '') = ANY($n::varchar[])",
      joins: ["clientes"],
      onde: "fato",
    },
    {
      id: "grupo_produto",
      sql: "pr.pro_grupo = ANY($n::int[])",
      joins: ["cad_prod"],
      onde: "fato",
    },
    {
      id: "vendedor_autoria",
      sql: "p.ped_vendedor = ANY($n::int[])",
      onde: "fato",
    },
    {
      id: "vendedor_carteira",
      sql: "c.cli_vendedor = ANY($n::int[])",
      joins: ["clientes"],
      onde: "fato",
    },
    /* DETALHAMENTO (drill): descer de uma linha para o que ela contém. O valor é o texto que a própria dimensão devolve
       (mesma expressão da dimensão, mesma normalização) — por isso casa exatamente com a linha clicada. */
    {
      id: "rede",
      sql: "(NULLIF(upper(regexp_replace(btrim(c.cli_redeloja), '\\s+', ' ', 'g')), '')) COLLATE \"C\" = ANY($n::varchar[])",
      joins: ["clientes"],
      onde: "fato",
    },
    {
      id: "raiz_cnpj",
      sql: "(CASE WHEN regexp_replace(c.cli_cnpj, '\\D', '', 'g') ~ '^[0-9]{14}$' AND regexp_replace(c.cli_cnpj, '\\D', '', 'g') !~ '^0+$' THEN left(regexp_replace(c.cli_cnpj, '\\D', '', 'g'), 8) END) COLLATE \"C\" = ANY($n::varchar[])",
      joins: ["clientes"],
      onde: "fato",
    },
    {
      id: "pedido",
      sql: 'p.ped_pedido COLLATE "C" = ANY($n::varchar[])',
      onde: "fato",
    },
  ],
  limites: {
    tetoLinhasResultado: 50000,
    tetoCelulasGrade: 300000,
    statementTimeout: "15s",
    workMem: "64MB",
  },
};
