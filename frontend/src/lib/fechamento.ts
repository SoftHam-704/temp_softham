/**
 * Funções PURAS da janela «Fechamento do mês» (F2, 25/11/2026): o contrato de `GET /fechamento` e o que é só APRESENTAR.
 *
 * Toda conta mora no servidor (`backend/src/modules/fechamento`): retrato, variações, projeção, meta, fila, «em jogo» e
 * a aferição já vêm prontos. Aqui só se FORMATA (R$, %, data) e se junta texto — nenhum número novo nasce neste arquivo.
 * O teste de arquitetura (`arquitetura/fechamentoTela.test.ts`) falha se a tela passar a somar, dividir ou comparar.
 */
import type { Matriz } from "./pivot/paraMatriz";

/* ── O contrato (espelho dos tipos de `fechamento.derivados.ts`; só o que a tela lê) ─────────────────────────────── */

export interface Comparacao {
  ponto: string | null;
  ano: number;
  mes: number;
  vendido: number;
  variacaoPct: number | null;
}
export interface MetaDoRetrato {
  meta: number;
  realizado: number;
  pct: number;
  falta: number;
  porDiaUtil: number | null;
  industrias: number;
}
export interface ProjecaoDoRetrato {
  tipo: "projetada" | "aritmetica";
  motivo: string | null;
  central: number | null;
  min: number | null;
  max: number | null;
  nPerfil: number;
  base: string;
}
export interface Retrato {
  ano: number;
  mes: number;
  dadosAte: string;
  diaEmAndamento: boolean;
  vendido: number;
  regua: string;
  diasUteis: { ate: number; noMes: number; restantes: number };
  /** A base das variações: o último dia FECHADO (o dia em andamento fica de fora). `texto` é a frase pronta do servidor. */
  pontoDaComparacao?: {
    data: string;
    diasUteis: number;
    vendido: number;
    deixouDeFora: string | null;
    texto: string;
  } | null;
  mesAnterior: Comparacao;
  anoAnterior: Comparacao;
  projecao: ProjecaoDoRetrato;
  /** A chave NÃO EXISTE para o REP (D-PF-03); null = gestor sem meta cadastrada. */
  meta?: MetaDoRetrato | null;
}
/** Uma loja da linha. `comprava` (F2c) vem só nas linhas da fila: a loja comprava alguma das indústrias que faltaram. */
export interface LojaDaLinha {
  id: number;
  nome: string;
  comprava?: boolean;
}
export interface GrupoRef {
  tipo: "rede" | "cliente";
  chave: string;
  nome: string;
  /** Na fila, na ORDEM do servidor: primeiro as que compravam (da que mais comprou), depois as demais (F2c). */
  lojas: LojaDaLinha[];
}
export interface ParDaVariacao {
  grupo: GrupoRef;
  industria: { id: number; nome: string };
  atual: number;
  anterior: number;
  variacao: number;
}
export interface Manchete {
  tipo: "concentrada" | "espalhada" | "sem_queda" | "sem_base";
  base: { variacaoPct: number | null; pontoAnterior: string | null };
  principal:
    | (ParDaVariacao & {
        semEle: { atual: number; anterior: number; variacaoPct: number | null };
      })
    | null;
  seguintes: ParDaVariacao[];
  /** F2c: o mês não cai e o maior par da fila é relevante — a `frase` começa por ele. Nunca junto da manchete de queda. */
  falta?: {
    grupo: GrupoRef;
    industria: { id: number; nome: string };
    emJogo: number;
    mesesComCompra: number;
    meses: number;
    lojasCompradoras: number;
    lojas: number;
    parcelaDoMesAnterior: number;
    frase: string;
  } | null;
  frase: string;
}
export interface IndustriaQueFaltou {
  id: number;
  nome: string;
  emJogo: number;
  mediaMensal: number;
  mesesComCompra: number;
  lojasCompradoras: number;
  ultimaCompra: string | null;
  /** F2c: todas as lojas da linha na ordem do menu de pedido desta indústria (primeiro as que a compravam). */
  lojas?: Array<{ id: number; nome: string; comprava: boolean }>;
}
/** F3: uma cotação viva ou um pedido do portal da linha (`compraDepois` só no portal: provável duplicata). */
export interface DocumentoDaFila {
  pedido: string;
  loja: { id: number; nome: string };
  industria: { id: number; nome: string };
  situacao: string;
  rotuloSituacao: string;
  data: string;
  dias: number;
  valor: number;
  compraDepois: string | null;
  /** F6 (só com a regra «na_fila_marcada» no servidor): a loja comprou a indústria depois, menos do que o cotado. */
  compraParcial?: { ultimaCompra: string; comprado: number; saldo: number };
}
/** F6 (só gestor): uma indústria abaixo da meta que a rede/o cliente costuma comprar na reta final do mês. */
export interface IndustriaAbaixoDaMeta {
  id: number;
  nome: string;
  emJogo: number;
  vezes: number;
  meses: number;
  ultimaCompra: string | null;
  metaForaDaCurva: boolean;
  /** Na ordem do menu de pedido (primeiro quem a comprava na reta final). */
  lojas?: Array<{ id: number; nome: string; comprava: boolean }>;
}
/** F3: a recompra vencendo até o fim do mês (ritmo da Carteira em Risco). F5: na linha de rede, UM item — a rede. */
export interface RecompraDaFila {
  /** F5 (aditivo): «loja» (cliente avulso) ou «rede» (o ritmo da rede, somando as lojas). */
  tipo?: "loja" | "rede";
  /** A loja (avulso) ou, na rede, a que comprou por último. */
  loja: { id: number; nome: string };
  /** F5 (aditivo, só na rede): as lojas da rede no escopo, com a última compra de cada uma. */
  lojas?: Array<{ id: number; nome: string; ultimaCompra: string | null }>;
  compras?: number;
  ritmoDias: number;
  ultimaCompra: string;
  vence: string;
  situacao: "vence" | "venceu" | "atrasada";
  diasParado: number;
  ticket: number;
}
/** F3: um motivo da linha com o valor dele e a frase pronta do servidor. */
export interface DetalheDoMotivo {
  motivo: string;
  rotulo: string;
  valor: number;
  texto: string;
}
/** F3: um motivo no resumo da fila (os chips): rótulos, explicação e os totais calculados no servidor. */
export interface MotivoNaFila {
  id: string;
  rotulo: string;
  rotuloCurto: string;
  descricao: string;
  linhas: number;
  itens: number;
  valor: number;
  /** A soma do em jogo das linhas que têm o motivo — o rodapé quando o filtro está nele. */
  emJogoDasLinhas: number;
  /** F6: o «quanto vale» próprio do motivo (hoje só a «indústria abaixo da meta»), com a frase pronta. */
  afericao?: { base: number; compraram: number; proporcao: number | null; frase: string };
}
export interface LinhaDaFila extends GrupoRef {
  motivos: string[];
  /** O MAIOR dos motivos da linha (F3), nunca a soma — vem pronto do servidor. */
  emJogo: number;
  industrias: IndustriaQueFaltou[];
  /** F3 (aditivos; ausentes numa resposta antiga): o motivo do em jogo, a frase dele e um detalhe por motivo. */
  motivoDoEmJogo?: string;
  textoDoEmJogo?: string;
  detalhes?: DetalheDoMotivo[];
  cotacoes?: DocumentoDaFila[];
  portal?: DocumentoDaFila[];
  recompra?: RecompraDaFila[];
  fiel?: {
    mesesComCompra: number;
    meses: number;
    emJogo: number;
    ultimaCompra: string | null;
  } | null;
  /** F2c: rótulo pronto do servidor — «25 lojas · 10 compravam a 6» (rede) ou «cliente». */
  textoDasLojas?: string;
  /** Só para o gestor. */
  vendedores?: Array<{ id: number | null; nome: string | null }>;
  /** F6 (só gestor): as indústrias abaixo da meta que o grupo compra na reta final e ainda não comprou. */
  abaixoDaMeta?: IndustriaAbaixoDaMeta[];
  /** F6 (só gestor): o vendedor a quem a linha conta no recorte por vendedor (a maioria das lojas). */
  vendedorDaLinha?: { chave: string; id: number | null; nome: string };
}
/** F6 (só gestor): uma linha do retrato por vendedor — tudo calculado no servidor. */
export interface LinhaPorVendedor {
  chave: string;
  id: number | null;
  nome: string;
  semDono: boolean;
  vendido: number;
  emJogo: number;
  linhas: number;
  motivos: Array<{ id: string; linhas: number; emJogoDasLinhas: number }>;
}
export interface RetratoPorVendedor {
  linhas: LinhaPorVendedor[];
  totais: { vendido: number; emJogo: number; linhas: number };
  linhasDivididas: number;
  texto: string;
}
export interface Fila {
  montada: boolean;
  motivoOculta: string | null;
  regra: { meses: number; mesesMinimos: number; de: string; ate: string };
  linhas: LinhaDaFila[];
  totais: { linhas: number; pares: number; emJogo: number };
  /** F3: os motivos na ordem da tela (os chips do filtro), a frase do total e as cotações que saíram por compra. */
  motivos?: MotivoNaFila[];
  texto?: string;
  cotacoesJaCompradas?: { quantidade: number; valor: number };
  /** F6: as cotações compradas EM PARTE depois e a regra que o servidor aplicou a elas. */
  cotacoesCompradasEmParte?: {
    regra: "fora" | "na_fila_marcada";
    quantidade: number;
    valorCotado: number;
    comprado: number;
    saldo: number;
  };
}
export interface Valor {
  emJogo: number;
  frase: string;
}
export interface FechamentoDoMes {
  escopo: "gestor" | "rep" | "sem_carteira";
  modo: "simples" | "completo";
  retrato: Retrato | null;
  manchete: Manchete | null;
  fila: Fila | null;
  valor: Valor | null;
  /** F6: o retrato por vendedor — a chave NÃO EXISTE para o REP. */
  porVendedor?: RetratoPorVendedor;
  notas: string[];
}
export interface RespostaFechamento {
  success: boolean;
  data: FechamentoDoMes;
  meta: {
    geradoEm: string;
    origem: "banco" | "cache";
    tempoMs: number;
    fonteDoHistorico: string;
    /** F11 (01/12/2026): o mês que esta resposta mostra e o que o seletor da janela precisa. Ausente numa resposta antiga. */
    mes?: InfoDoMes;
  };
}

/** F11: o seletor de mês da janela. O mês ANTERIOR está sempre disponível; nos 5 primeiros dias úteis a janela abre nele. */
export interface InfoDoMes {
  atual: { chave: string; rotulo: string | null; fechado: boolean };
  corrente: { chave: string; rotulo: string };
  anterior: { chave: string; rotulo: string };
  fechadoSugerido: { chave: string; rotulo: string } | null;
}

/**
 * F5 (25/11/2026): o sinal do Fechamento para a linha do Feed da home (`GET /fechamento/sinal`). Só existe do dia 15 em
 * diante e com fato forte (queda concentrada ou a maior falta relevante); `null` fora disso. A frase vem PRONTA do
 * servidor — a home só a mostra.
 */
export interface SinalDoFechamento {
  tipo: "queda_concentrada" | "falta" | "mes_fechado";
  /** A linha, pronta: começa por «Fechamento do mês:». */
  texto: string;
  /** A manchete inteira (a dica da linha). */
  detalhe: string;
  mes: string;
  dadosAte: string;
}
export interface RespostaSinalDoFechamento {
  success: boolean;
  data: SinalDoFechamento | null;
}

/* ── Formatação ───────────────────────────────────────────────────────────────────────────────────────────────────── */

const MINUS = "−";

export const reais = (v: number): string =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** «R$ 4,86 mi» / «R$ 520 mil» — só para a faixa da projeção, onde o centavo é ruído. */
export const reaisCompacto = (v: number): string => {
  const a = Math.abs(v);
  const dois = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  if (a >= 1_000_000) return `R$ ${dois(v / 1_000_000)} mi`;
  if (a >= 1_000) return `R$ ${dois(v / 1_000)} mil`;
  return reais(v);
};

/** «−12,0%» · «+16,1%» (menos tipográfico, como a frase do servidor). */
export const pctComSinal = (v: number): string => {
  const t = Math.abs(v).toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${v < 0 ? MINUS : "+"}${t}%`;
};

export const pct1 = (v: number): string =>
  `${v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** «2026-10-22» → «22/10» (com `ano`, «22/10/2026»). */
export const dataBr = (iso: string, ano = false): string =>
  `${iso.slice(8, 10)}/${iso.slice(5, 7)}${ano ? `/${iso.slice(0, 4)}` : ""}`;

export const mesAno = (ano: number, mes: number): string =>
  `${String(mes).padStart(2, "0")}/${ano}`;

/* ── O retrato em UMA linha de células ───────────────────────────────────────────────────────────────────────────── */

export type Tom = "neutro" | "ok" | "alerta";
export interface CelulaDoRetrato {
  id: string;
  rotulo: string;
  valor: string;
  detalhe: string;
  tom: Tom;
}

/** O tom de uma variação do servidor (só a COR: abaixo de zero = alerta). Também o usa o adaptador do plano (F9b). */
export const tomDaVariacao = (v: number | null): Tom =>
  v === null ? "neutro" : v < 0 ? "alerta" : "ok";

const MOTIVO_SEM_PROJECAO: Record<string, string> = {
  antes_do_dia_15: "aparece a partir do dia 15",
  perfil_curto: "histórico curto demais para projetar",
};

function celulaDaComparacao(id: string, c: Comparacao): CelulaDoRetrato {
  const rotulo = `Contra ${mesAno(c.ano, c.mes)}`;
  if (c.variacaoPct === null || c.ponto === null)
    return { id, rotulo, valor: "—", detalhe: "sem base de comparação", tom: "neutro" };
  return {
    id,
    rotulo,
    valor: pctComSinal(c.variacaoPct),
    detalhe: `até ${dataBr(c.ponto)} · ${reais(c.vendido)}`,
    tom: tomDaVariacao(c.variacaoPct),
  };
}

/** As células do retrato, na ordem da tela. A meta só existe para o gestor (a chave nem vem para o REP). */
export function celulasDoRetrato(r: Retrato): CelulaDoRetrato[] {
  const du = r.diasUteis;
  const p = r.projecao;
  const cel: CelulaDoRetrato[] = [
    {
      id: "vendido",
      rotulo: "Vendido no mês",
      valor: reais(r.vendido),
      detalhe: `até ${dataBr(r.dadosAte)} · ${du.ate} de ${du.noMes} dias úteis · restam ${du.restantes}`,
      tom: "neutro",
    },
    celulaDaComparacao("mes-anterior", r.mesAnterior),
    celulaDaComparacao("ano-anterior", r.anoAnterior),
    p.central !== null
      ? {
          id: "projecao",
          rotulo: "Projeção do mês",
          valor: reaisCompacto(p.central),
          detalhe:
            p.min !== null && p.max !== null
              ? `faixa ${reaisCompacto(p.min)} a ${reaisCompacto(p.max)}`
              : "projeção do total",
          tom: "neutro",
        }
      : {
          id: "projecao",
          rotulo: "Projeção do mês",
          valor: "—",
          detalhe: MOTIVO_SEM_PROJECAO[p.motivo ?? ""] ?? "sem projeção",
          tom: "neutro",
        },
  ];
  if (r.meta)
    cel.push({
      id: "meta",
      rotulo: "Meta do mês",
      valor: pct1(r.meta.pct),
      detalhe:
        r.meta.falta > 0
          ? `falta ${reais(r.meta.falta)}${
              r.meta.porDiaUtil !== null ? ` · ${reais(r.meta.porDiaUtil)} por dia útil` : ""
            }`
          : "meta batida",
      tom: "neutro",
    });
  return cel;
}

/* ── A fila ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Reserva para uma resposta sem `fila.motivos` (o rótulo de verdade vem do servidor, com a explicação). */
const ROTULO_MOTIVO: Record<string, string> = {
  portal: "Pedido do portal",
  cotacao: "Cotação",
  de_sempre_que_faltou: "De sempre que faltou",
  recompra_vencendo: "Recompra vencendo",
  fiel_sem_compra: "Fiel sem compra no mês",
  industria_abaixo_da_meta: "Indústria abaixo da meta",
};
export const rotuloDoMotivo = (m: string): string =>
  ROTULO_MOTIVO[m] ?? m.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** O rótulo curto do chip de um motivo (o do servidor; sem ele, o rótulo inteiro). */
export const rotuloCurtoDoMotivo = (
  fila: Pick<Fila, "motivos"> | null | undefined,
  m: string,
): string => fila?.motivos?.find((x) => x.id === m)?.rotuloCurto ?? rotuloDoMotivo(m);

/** O detalhe (frase do servidor) de um motivo da linha. */
export const detalheDoMotivo = (l: LinhaDaFila, m: string): string =>
  l.detalhes?.find((d) => d.motivo === m)?.texto ?? rotuloDoMotivo(m);

/** As linhas com um motivo (o filtro dos chips). Só SELECIONA, na ordem recebida; `null` = todas. */
export const linhasDoMotivo = <L extends LinhaDaFila>(
  linhas: readonly L[],
  m: string | null,
): L[] => (m === null ? [...linhas] : linhas.filter((l) => l.motivos.includes(m)));

/**
 * O rodapé «Em jogo» da grade: o total do servidor, ou — com um motivo filtrado — o total que o servidor deu a ele. F6: com
 * um VENDEDOR filtrado (só gestor), o total que o servidor deu a ele (no motivo, se houver um).
 */
export const rodapeDaFila = (
  fila: Fila,
  m: string | null,
  doVendedor?: LinhaPorVendedor | null,
): number => {
  if (doVendedor)
    return m === null
      ? doVendedor.emJogo
      : (doVendedor.motivos.find((x) => x.id === m)?.emJogoDasLinhas ?? 0);
  return m === null
    ? fila.totais.emJogo
    : (fila.motivos?.find((x) => x.id === m)?.emJogoDasLinhas ?? 0);
};

/* ── F6: o recorte POR VENDEDOR (só gestor) — só SELECIONA; os números são os do servidor ─────────────────────────── */

/** A linha do retrato por vendedor de uma chave (`vendedor:8`, `sem-dono`); null = sem filtro ou chave desconhecida. */
export const linhaDoVendedor = (
  pv: RetratoPorVendedor | null | undefined,
  chave: string | null,
): LinhaPorVendedor | null =>
  chave === null ? null : (pv?.linhas.find((x) => x.chave === chave) ?? null);

/** As linhas da fila de um vendedor (o dono da linha que o SERVIDOR deu); `null` = todas. */
export const linhasDoVendedor = <L extends LinhaDaFila>(
  linhas: readonly L[],
  chave: string | null,
): L[] => (chave === null ? [...linhas] : linhas.filter((l) => l.vendedorDaLinha?.chave === chave));

/**
 * Os chips de motivo no recorte: sem vendedor, os do servidor; com um vendedor, os mesmos motivos com as linhas e o em
 * jogo que o servidor deu a ELE (`porVendedor.linhas[].motivos`). Nenhuma contagem nasce aqui.
 */
export const motivosDoRecorte = (
  fila: Pick<Fila, "motivos">,
  doVendedor: LinhaPorVendedor | null,
): MotivoNaFila[] =>
  (fila.motivos ?? []).map((m) => {
    if (!doVendedor) return m;
    const x = doVendedor.motivos.find((y) => y.id === m.id);
    return { ...m, linhas: x?.linhas ?? 0, emJogoDasLinhas: x?.emJogoDasLinhas ?? 0 };
  });

/** O nº de linhas do chip «Todos» no recorte (o do servidor: a fila inteira ou as linhas do vendedor). */
export const linhasDoRecorte = (fila: Fila, doVendedor: LinhaPorVendedor | null): number =>
  doVendedor ? doVendedor.linhas : fila.totais.linhas;

/**
 * A frase do «quanto vale» sob a fila: a do motivo filtrado, quando ele tem aferição própria (F6: a «indústria abaixo da
 * meta»); senão, a do «de sempre que faltou» (`valor.frase`). Texto do servidor.
 */
export const fraseDoValor = (f: FechamentoDoMes, m: string | null): string | null =>
  (m !== null ? f.fila?.motivos?.find((x) => x.id === m)?.afericao?.frase : undefined) ??
  f.valor?.frase ??
  null;

/**
 * As indústrias do menu «Pedido» da linha: as «de sempre que faltou» e, no gestor (F6), as «abaixo da meta» que ainda não
 * estão entre elas — cada uma com a ordem de lojas que o servidor deu.
 */
export const industriasDoPedido = (
  l: LinhaDaFila,
): Array<{
  id: number;
  nome: string;
  lojas?: Array<{ id: number; nome: string; comprava: boolean }>;
}> => [
  ...l.industrias,
  ...(l.abaixoDaMeta ?? []).filter((m) => !l.industrias.some((i) => i.id === m.id)),
];

/** O retrato por vendedor como `Matriz` (o Excel da vista «Por vendedor»): a mesma ordem e os números do servidor. */
export function matrizDoPorVendedor(pv: RetratoPorVendedor): Matriz {
  const colunas = [
    { medida: "vendido", rotulo: "Vendido no mês (R$)", formato: "moeda" as const, total: false },
    { medida: "emJogo", rotulo: "Em jogo (R$)", formato: "moeda" as const, total: false },
    { medida: "linhas", rotulo: "Linhas da fila", formato: "inteiro" as const, total: false },
  ];
  return {
    cabecalhos: [["Vendedor", ...colunas.map((c) => c.rotulo)]],
    mesclagens: [],
    colunas,
    nExtras: 0,
    linhas: [
      ...pv.linhas.map((x) => ({
        id: x.chave,
        tipo: "folha" as const,
        nivel: 1,
        rotulo: x.nome,
        extras: [],
        valores: [x.vendido, x.emJogo, x.linhas],
      })),
      {
        id: "total",
        tipo: "total" as const,
        nivel: 0,
        rotulo: "Total",
        extras: [],
        valores: [pv.totais.vendido, pv.totais.emJogo, pv.totais.linhas],
      },
    ],
  };
}

/** O produto/indústria sempre com CÓDIGO (lei da casa): «6 · URBA». */
export const industriaComCodigo = (i: { id: number; nome: string }): string =>
  `${i.id} · ${i.nome}`;

/** «rede · 25 lojas · 10 compravam a 6» — o rótulo vem pronto do servidor (F2c); sem ele, só o tamanho da rede. */
export const textoDoGrupo = (l: Pick<LinhaDaFila, "tipo" | "lojas" | "textoDasLojas">): string =>
  l.tipo === "rede"
    ? `rede · ${l.textoDasLojas ?? `${l.lojas.length} ${l.lojas.length === 1 ? "loja" : "lojas"}`}`
    : "cliente";

/**
 * As lojas de um menu (Cliente ou Pedido), separadas pela marca que o SERVIDOR mandou: primeiro as que compravam, depois as
 * demais — cada grupo na ordem recebida (o servidor já ordenou). Sem a marca, tudo vai em `demais`, na ordem de sempre.
 */
export function separarCompradoras<L extends LojaDaLinha>(
  lojas: readonly L[],
): { compravam: L[]; demais: L[] } {
  return {
    compravam: lojas.filter((l) => l.comprava === true),
    demais: lojas.filter((l) => l.comprava !== true),
  };
}

/** Detalhe de uma indústria que faltou (tooltip): o costume em palavras, os números vêm do servidor. */
export const detalheDaIndustria = (i: IndustriaQueFaltou, meses: number): string =>
  `${industriaComCodigo(i)}: comprou em ${i.mesesComCompra} dos últimos ${meses} meses · ` +
  `${i.lojasCompradoras} ${i.lojasCompradoras === 1 ? "loja compradora" : "lojas compradoras"} · ` +
  `em jogo ${reais(i.emJogo)} (mediana dos meses com compra)` +
  (i.ultimaCompra ? ` · última compra ${dataBr(i.ultimaCompra, true)}` : "");

/** Os nomes dos vendedores da linha, na ordem do servidor, sem os nulos (F8: a célula mostra o 1º e «+N»). */
export const listaDosVendedores = (l: LinhaDaFila): string[] =>
  (l.vendedores ?? []).map((v) => v.nome).filter((n): n is string => !!n);

export const nomesDosVendedores = (l: LinhaDaFila): string => listaDosVendedores(l).join(", ");

/** A fila como `Matriz` (a mesma que o exportador do pivot desenha): uma linha por rede/cliente, igual à tela. */
export function matrizDaFila(linhas: LinhaDaFila[], comVendedor: boolean): Matriz {
  const extras = [
    "Tipo",
    "Indústrias que faltaram",
    "Motivo",
    "Detalhe dos motivos",
    ...(comVendedor ? ["Vendedor"] : []),
  ];
  const colunas = [
    { medida: "lojas", rotulo: "Lojas", formato: "inteiro" as const, total: false },
    { medida: "emJogo", rotulo: "Em jogo (R$)", formato: "moeda" as const, total: false },
  ];
  return {
    cabecalhos: [["Cliente / rede", ...extras, ...colunas.map((c) => c.rotulo)]],
    mesclagens: [],
    colunas,
    nExtras: extras.length,
    linhas: linhas.map((l) => ({
      id: l.chave,
      tipo: "folha" as const,
      nivel: 1,
      rotulo: l.nome,
      extras: [
        l.tipo === "rede" ? "Rede" : "Cliente",
        l.industrias.map((i) => `${industriaComCodigo(i)} (${reais(i.emJogo)})`).join(" · "),
        l.motivos.map(rotuloDoMotivo).join(", "),
        (l.detalhes ?? []).map((d) => d.texto).join(" ") || null,
        ...(comVendedor ? [nomesDosVendedores(l) || null] : []),
      ],
      valores: [l.lojas.length, l.emJogo],
    })),
  };
}
