import { AlertTriangle } from "lucide-react";
import type { DbGridCol } from "@/components/mdi/DbGrid";
import type {
  ClienteRef,
  ContatoRef,
  IndustriaRef,
  LinhaAmpliar,
  LinhaConverter,
  LinhaFaltouPorLoja,
  LinhaFaltouPorRede,
  LinhaFiel,
  LinhaIndustriaAbaixo,
  LinhaPorIndustria,
  LinhaPorVendedorDoc,
  LinhaRecompra,
  LinhaUltimaSemana,
  RetratoPorIndustria,
  RetratoPorVendedorDoc,
  SinalDoFechamento,
  VendedorRef,
} from "@/lib/fechamentoDocumento";
import { FechCliente, FechSelo, FechTelefone } from "./FechKit";
import { fmtData, fmtInteiro, fmtPct, fmtVariacaoDecimal } from "./fechFormato";

/* ============================================================
   As COLUNAS de trabalho de cada lista do documento (DbGrid). Só declaração: cada coluna diz o rótulo, a largura,
   como MOSTRAR o valor que o servidor mandou e por qual valor ordenar. Nenhuma conta.
   A coluna «Vendedor» (chave `vendedor`) só existe para o gestor: o documento a tira para o REP (o servidor nem manda).
   F9c (29/11/2026): NADA CORTADO — identificador (cliente, rede, indústria, vendedor, habituais) QUEBRA em até 2 linhas
   (`quebra` da DbGrid, a linha tem altura para 2); número, data, situação e telefone têm a largura do que mostram. A
   célula tem 8px de respiro lateral (fech-raiz.css), não os 12px da grade de sempre: as larguras abaixo contam com isso.
   ============================================================ */

type Col<T> = DbGridCol<T>;

/* ── fábricas ── */

function colCliente<T>(
  get: (r: T) => ClienteRef,
  rotulo = "Cliente",
  w = 190,
  flex = true,
): Col<T> {
  return {
    key: "cliente",
    label: rotulo,
    w,
    flex,
    quebra: true,
    render: (r) => <FechCliente cliente={get(r)} />,
    sortVal: (r) => get(r).nome,
  };
}

function colIndustria<T>(get: (r: T) => IndustriaRef, w = 120): Col<T> {
  return {
    key: "industria",
    label: "Indústria",
    w,
    quebra: true,
    render: (r) => <span title={get(r).nome}>{get(r).nome}</span>,
    sortVal: (r) => get(r).nome,
  };
}

function colVendedor<T>(get: (r: T) => VendedorRef, w = 160): Col<T> {
  /* F9c: «Sem dono (promotor ou sem vendedor)» cabia em 2 linhas com 148px. Desde 04/12/2026 é «Sem dono (interno ou sem vendedor)»: medido com Inter 13px em 148px = 2 linhas («serviço interno ou sem vendedor» dava 3 e a linha da grade tem altura de 2) */
  return {
    key: "vendedor",
    label: "Vendedor",
    w,
    quebra: true,
    render: (r) => <span title={get(r).nome}>{get(r).nome}</span>,
    sortVal: (r) => get(r).nome,
  };
}

function colTelefone<T>(get: (r: T) => ContatoRef, cliente: (r: T) => ClienteRef): Col<T> {
  return {
    key: "telefone",
    label: "Telefone",
    /* F9c: celular mascarado «(31) 98427-7420» + o ícone do WhatsApp (alvo de 32px) */
    w: 180,
    sortable: false,
    render: (r) => <FechTelefone contato={get(r)} cliente={cliente(r)} />,
  };
}

function colNumero<T>(
  key: string,
  label: string,
  get: (r: T) => number | null | undefined,
  w = 104,
  fmt: (n: number | null | undefined) => string = fmtInteiro,
): Col<T> {
  return {
    key,
    label,
    w,
    align: "right",
    firstDir: -1,
    render: (r) => fmt(get(r)),
    sortVal: (r) => get(r) ?? Number.NEGATIVE_INFINITY,
  };
}

function colData<T>(key: string, label: string, get: (r: T) => string | null, w = 110): Col<T> {
  return {
    key,
    label,
    w,
    tabular: true,
    render: (r) => fmtData(get(r)),
    sortVal: (r) => get(r) ?? "",
  };
}

function colTexto<T>(
  key: string,
  label: string,
  get: (r: T) => string,
  w = 140,
  quebra = true,
): Col<T> {
  return {
    key,
    label,
    w,
    quebra,
    render: (r) => <span title={get(r)}>{get(r)}</span>,
    sortVal: (r) => get(r),
  };
}

/* ── lista 1 · Converter ── */

const TOM_DA_SITUACAO: Record<LinhaConverter["situacao"]["codigo"], SinalDoFechamento> = {
  A: "ok",
  J: "aviso",
  C: "neutro",
};

export const COLS_CONVERTER: Col<LinhaConverter>[] = [
  {
    key: "situacao",
    label: "Situação",
    w: 112,
    /* o aviso do servidor («comprou depois, em parte», «pode ser o mesmo pedido») é uma marca a CONFERIR: ícone + dica */
    render: (r) => (
      <span className="fech-situacao">
        <FechSelo tom={TOM_DA_SITUACAO[r.situacao.codigo]}>{r.situacao.rotulo}</FechSelo>
        {r.aviso && (
          <span
            className="fech-conferir"
            title={r.aviso}
            role="img"
            aria-label={`Conferir: ${r.aviso}`}
          >
            <AlertTriangle className="h-4 w-4" aria-hidden />
          </span>
        )}
      </span>
    ),
    sortVal: (r) => r.situacao.codigo,
  },
  colTexto("numero", "Nº", (r) => r.numero, 88, false),
  colData("data", "Data", (r) => r.data, 96),
  /* F10: o piso da coluna elástica é a largura que ela tem em 1366 (a janela que encolhe abaixo disso rola a grade na
     horizontal em vez de quebrar o nome em 3 linhas) */
  colCliente((r) => r.cliente, "Cliente", 236),
  colIndustria((r) => r.industria, 98),
  colNumero("itens", "Itens", (r) => r.itens, 48),
  colNumero("valor", "Valor (R$)", (r) => r.valor, 88),
  colData("ultimaCompra", "Última compra", (r) => r.ultimaCompra, 102),
  colVendedor((r) => r.vendedor, 148),
  colTelefone(
    (r) => r.contato,
    (r) => r.cliente,
  ),
];

/* ── lista 2 · Fiéis ── */

export const COLS_FIEIS: Col<LinhaFiel>[] = [
  colCliente((r) => r.cliente, "Cliente", 180),
  {
    ...colNumero("meses", "Meses c/ compra", (r) => r.mesesComCompra, 128),
    render: (r) => `${r.mesesComCompra} de ${r.mesesOlhados}`,
  },
  colNumero("media", "Média mensal (R$)", (r) => r.mediaMensal, 140),
  colData("ultimaCompra", "Última compra", (r) => r.ultimaCompra, 112),
  colNumero("dias", "Dias parado", (r) => r.diasParado, 92),
  colTexto("habituais", "Indústrias habituais", (r) => r.industriasHabituais.join(", "), 156),
  colVendedor((r) => r.vendedor, 148),
  colTelefone(
    (r) => r.contato,
    (r) => r.cliente,
  ),
];

/* ── lista 2b · A indústria de sempre que faltou ── */

export const COLS_FALTOU_REDE: Col<LinhaFaltouPorRede>[] = [
  {
    key: "grupo",
    label: "Rede ou cliente",
    w: 230,
    flex: true,
    quebra: true,
    render: (r) =>
      r.grupo.cliente ? (
        <FechCliente cliente={r.grupo.cliente} />
      ) : (
        <span title={r.grupo.nome}>{r.grupo.nome}</span>
      ),
    sortVal: (r) => r.grupo.nome,
  },
  colIndustria((r) => r.industria),
  colNumero("lojas", "Lojas", (r) => r.lojas, 72),
  colNumero("media", "Média mensal somada (R$)", (r) => r.mediaMensal, 192),
  colData("ultimaCompra", "Última compra", (r) => r.ultimaCompra, 112),
  colVendedor((r) => r.vendedor),
];

export const COLS_FALTOU_LOJA: Col<LinhaFaltouPorLoja>[] = [
  colCliente((r) => r.cliente, "Cliente", 170),
  colTexto("rede", "Rede", (r) => r.rede ?? "—", 110),
  colIndustria((r) => r.industria, 118),
  {
    ...colNumero("meses", "Meses c/ compra", (r) => r.mesesComCompra, 128),
    render: (r) => `${r.mesesComCompra} de ${r.mesesOlhados}`,
  },
  colNumero("media", "Média mensal (R$)", (r) => r.mediaMensal, 140),
  colData("ultimaCompra", "Última compra", (r) => r.ultimaCompra, 112),
  colVendedor((r) => r.vendedor, 148),
  colTelefone(
    (r) => r.contato,
    (r) => r.cliente,
  ),
];

/* ── lista 3 · Recompra ── */

const TOM_DA_RECOMPRA: Record<LinhaRecompra["situacao"]["codigo"], SinalDoFechamento> = {
  vence: "aviso",
  venceu: "risco",
  atrasada: "risco",
};

export const COLS_RECOMPRA: Col<LinhaRecompra>[] = [
  colCliente((r) => r.cliente, "Cliente", 180), // F10: o piso = a largura em 1366 (ver COLS_CONVERTER)
  colNumero("ritmo", "Ritmo (dias)", (r) => r.ritmoDias, 88),
  colData("ultimaCompra", "Última compra", (r) => r.ultimaCompra, 102),
  colData("devia", "Devia comprar em", (r) => r.deviaComprarEm, 122),
  {
    key: "situacao",
    label: "Situação",
    w: 144,
    render: (r) => (
      <FechSelo tom={TOM_DA_RECOMPRA[r.situacao.codigo]} title={r.situacao.dica ?? undefined}>
        {r.situacao.rotulo}
      </FechSelo>
    ),
    sortVal: (r) => r.situacao.codigo,
  },
  colNumero("media", "Compra média (R$)", (r) => r.compraMedia, 132),
  colTexto("principal", "Ind. principal", (r) => r.industriasPrincipais.join(", "), 100),
  colVendedor((r) => r.vendedor, 148),
  colTelefone(
    (r) => r.contato,
    (r) => r.cliente,
  ),
];

/* ── lista 4 · Indústrias abaixo da meta (só gestor) ── */

export const COLS_ABAIXO_INDUSTRIAS: Col<LinhaIndustriaAbaixo>[] = [
  {
    ...colIndustria((r) => r.industria, 150),
    flex: true,
    quebra: true,
    /* «meta fora da curva» (acima de 2 vezes o costume da indústria): marca do servidor, em selo de alerta */
    render: (r) => (
      <span className="fech-situacao" title={r.industria.nome}>
        <span className="fech-situacao__nome">{r.industria.nome}</span>
        {r.foraDaCurva && <FechSelo tom="aviso">meta fora da curva</FechSelo>}
      </span>
    ),
  },
  colNumero("meta", "Meta (R$)", (r) => r.meta, 112),
  colNumero("vendido", "Vendido (R$)", (r) => r.vendido, 112),
  colNumero("projecao", "Projeção BI (R$)", (r) => r.projecao, 124),
  colNumero("falta", "Falta p/ meta (R$)", (r) => r.falta, 128),
  colNumero("cotacoes", "Cotações abertas (R$)", (r) => r.cotacoesAbertas, 164),
  colNumero("clientes", "Clientes de reta final", (r) => r.clientesDeUltimaSemana, 176),
  colNumero("emJogo", "Em jogo (R$)", (r) => r.emJogo, 116),
];

export const COLS_ABAIXO_CLIENTES: Col<LinhaUltimaSemana>[] = [
  colIndustria((r) => r.industria, 118),
  colCliente((r) => r.cliente, "Cliente", 234), // F10: o piso = a largura em 1366 (ver COLS_CONVERTER)
  {
    ...colNumero("vezes", "Vezes na reta final", (r) => r.vezes, 176),
    render: (r) => `${r.vezes} de ${r.mesesOlhados}`,
  },
  colNumero("media", "Média por vez (R$)", (r) => r.mediaPorVez, 144),
  colData("ultima", "Última compra da indústria", (r) => r.ultimaCompraDaIndustria, 196),
  colVendedor((r) => r.vendedor, 148),
  colTelefone(
    (r) => r.contato,
    (r) => r.cliente,
  ),
];

/* ── lista 5 · Ampliar (produto sempre com CÓDIGO) ── */

const SELO_DO_PRODUTO = { popular: "POPULAR", em_alta: "EM ALTA", nicho: "NICHO" } as const;

export const COLS_AMPLIAR: Col<LinhaAmpliar>[] = [
  colCliente((r) => r.cliente, "Cliente", 270, false),
  colIndustria((r) => r.industria),
  colVendedor((r) => r.vendedor),
  {
    key: "produtos",
    label: "Produtos (código · clientes da carteira que compram)",
    w: 420,
    flex: true,
    sortable: false,
    render: (r) =>
      r.produtos.length === 0 ? (
        /* sem produto: a frase do servidor («nada novo: já compra o que a carteira compra») */
        <span className="fech-recorte" title={r.vazio ?? undefined}>
          {r.vazio ?? "—"}
        </span>
      ) : (
        <span
          className="fech-tags"
          title={r.produtos
            .map(
              (p) => `${p.codigo}${p.nome ? ` ${p.nome}` : ""} · ${p.clientes} de ${p.deClientes}`,
            )
            .join("\n")}
        >
          {r.produtos.map((p) => (
            <FechSelo key={p.codigo} tom={p.selo === "popular" ? "ok" : "neutro"}>
              {p.codigo} · {p.clientes} de {p.deClientes}
              {p.percentual != null ? ` (${fmtPct(p.percentual)})` : ""}
              {p.selo ? ` · ${SELO_DO_PRODUTO[p.selo]}` : ""}
            </FechSelo>
          ))}
        </span>
      ),
  },
];

/* ── retrato por indústria e por vendedor ── */

export function colsPorIndustria(
  periodos: RetratoPorIndustria["periodos"],
  comMeta: boolean,
): Col<LinhaPorIndustria>[] {
  const base: Col<LinhaPorIndustria>[] = [
    { ...colIndustria((r) => r.industria, 140), flex: true },
    colNumero("vendido", periodos.atual, (r) => r.vendido, 116),
    colNumero("mesAnterior", periodos.mesAnterior, (r) => r.mesAnterior, 116),
    colNumero("anoAnterior", periodos.anoAnterior, (r) => r.anoAnterior, 124),
    colNumero("variacao", "Δ vs mês ant.", (r) => r.variacaoPct, 104, fmtVariacaoDecimal),
  ];
  const meta: Col<LinhaPorIndustria>[] = comMeta
    ? [
        colNumero("meta", "Meta", (r) => r.meta, 108),
        colNumero("pctMeta", "% da meta", (r) => r.pctMeta, 92, fmtPct),
      ]
    : [];
  const fim: Col<LinhaPorIndustria>[] = [
    colNumero("projecao", "Projeção BI", (r) => r.projecao, 112),
    ...(comMeta
      ? [colNumero<LinhaPorIndustria>("falta", "Falta p/ meta", (r) => r.falta, 116)]
      : []),
    {
      ...colNumero("clientes", "Clientes atual / ant.", (r) => r.clientes.atual, 140),
      render: (r) => `${r.clientes.atual} / ${r.clientes.anterior}`,
    },
  ];
  return [...base, ...meta, ...fim];
}

export function colsPorVendedor(
  periodos: RetratoPorVendedorDoc["periodos"],
): Col<LinhaPorVendedorDoc>[] {
  return [
    {
      ...colVendedor((r) => r.vendedor, 180),
      flex: true,
    },
    colNumero("ativos", "Clientes ativos", (r) => r.clientesAtivos, 112),
    colNumero("vendido", periodos.atual, (r) => r.vendido, 116),
    colNumero("mesAnterior", periodos.mesAnterior, (r) => r.mesAnterior, 116),
    colNumero("variacao", "Δ vs mês ant.", (r) => r.variacaoPct, 104, fmtVariacaoDecimal),
    colNumero("anoAnterior", periodos.anoAnterior, (r) => r.anoAnterior, 124),
    colNumero("media", periodos.media, (r) => r.mediaMensal, 140),
    colNumero("emJogo", "Em jogo agora", (r) => r.emJogo, 116),
    colNumero("procurar", "Clientes p/ procurar", (r) => r.clientesParaProcurar, 140),
  ];
}

/**
 * Chave estável de cada linha (a DbGrid pede uma): a do servidor quando vem (é a da âncora); senão, a da prévia.
 * Na lista por loja a chave do servidor é a do PAR e repete entre as lojas: a loja entra junto.
 */
export const chaves = {
  converter: (r: LinhaConverter) => r.chave ?? `${r.numero}-${r.industria.id}`,
  fiel: (r: LinhaFiel) => r.chave ?? String(r.cliente.codigo),
  faltouRede: (r: LinhaFaltouPorRede) =>
    r.chave ?? `${r.grupo.tipo}-${r.grupo.nome}-${r.industria.id}`,
  faltouLoja: (r: LinhaFaltouPorLoja) =>
    `${r.chave ?? r.industria.id}|${r.cliente.codigo}-${r.industria.id}`,
  recompra: (r: LinhaRecompra) => r.chave ?? String(r.cliente.codigo),
  abaixoIndustria: (r: LinhaIndustriaAbaixo) => String(r.industria.id),
  ultimaSemana: (r: LinhaUltimaSemana) => r.chave ?? `${r.industria.id}-${r.cliente.codigo}`,
  ampliar: (r: LinhaAmpliar) => r.chave ?? `${r.cliente.codigo}-${r.industria.id}`,
  porIndustria: (r: LinhaPorIndustria) => String(r.industria.id),
  porVendedor: (r: LinhaPorVendedorDoc) =>
    r.vendedor.id == null ? "sem-dono" : String(r.vendedor.id),
};
