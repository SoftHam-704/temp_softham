/**
 * CONTRATO do «Fechamento do mês» em forma de DOCUMENTO (F9b-casca, 28/11/2026; RECONCILIADO na F9b-ligação, 28/11/2026).
 *
 * RECONCILIADO com a F9a: o servidor (`backend/src/modules/fechamento/fechamento.plano.ts`) entrega o plano em
 * `data.plano` de `GET /fechamento`; o ADAPTADOR PURO `lib/fechamentoAdaptador.ts` (testado) converte o plano NESTE
 * contrato. Estes tipos descrevem o que a casca (`components/mdi/fech/`) sabe MOSTRAR, seção por seção, tirado do
 * documento enviado à R.O. Nome de campo do servidor que divergir muda no adaptador, nunca nos componentes; o que a
 * ligação acrescentou (âncoras, o número já escrito do cartão, o aviso da cotação…) entrou como campo OPCIONAL.
 *
 * Regras do contrato (as mesmas de `lib/fechamento.ts`):
 * - TODA conta mora no servidor. Número vem pronto (valor, variação, %, «em jogo», contagens); o SINAL de cada cartão
 *   (ok/aviso/risco) também vem pronto — a tela não decide se -12% é ruim.
 * - Texto de leitura vem em TRECHOS (texto + negrito), nunca HTML: a tela não interpreta marcação.
 * - Cliente e produto sempre com CÓDIGO; indústria e vendedor com id (null = sem dono).
 * - Datas em ISO (AAAA-MM-DD); a tela só troca a ordem para DD/MM/AAAA.
 * - Escopo (D-PF-03/08): para o REP a chave de META não existe (nem vem) e as listas são só da carteira dele.
 * - Linguagem: VENDAS. Nenhum campo, rótulo ou texto fala na outra palavra.
 */

/* ── Peças comuns ─────────────────────────────────────────────────────────────────────────────────────────────── */

/** Sinal de um número: são SINAIS do tema (teal = ok, âmbar = alerta, vermelho = risco), nunca decoração. */
export type SinalDoFechamento = "neutro" | "ok" | "aviso" | "risco";

/** Um pedaço de frase; `forte` = negrito. Um parágrafo é uma lista de trechos. */
export interface Trecho {
  texto: string;
  forte?: boolean;
}

/** Cliente sempre com código (o código é o identificador; nome repete). */
export interface ClienteRef {
  codigo: number;
  nome: string;
  /** a rede da loja, quando a linha é de rede (a unidade da fila); ausente/null = cliente avulso */
  rede?: string | null;
}

export interface IndustriaRef {
  id: number;
  nome: string;
}

/** Vendedor da carteira do cliente; `id: null` = sem dono (x99 / sem vendedor). */
export interface VendedorRef {
  id: number | null;
  nome: string;
}

/**
 * Telefones do cliente, CRUS como estão no cadastro. Convenção da casa (Hamilton, 27/10/2026, ver
 * `components/mdi/bi/painel/rotinas/contato.ts`): ligar usa um campo, WhatsApp usa outro, SEM fallback de um para o outro.
 * A tela só normaliza para montar o link (tel:/wa.me com dígitos); número inválido aparece como texto, sem link.
 */
export interface ContatoRef {
  telefone: string | null;
  whatsapp: string | null;
}

/** Como mostrar um número (a tela só FORMATA; nunca soma, divide ou compara). */
export type FormatoDoValor =
  | "moeda" // R$ 3.695.689
  | "moeda_curta" // R$ 3,08 mi
  | "variacao" // +16% / -12% (pontos percentuais já calculados)
  | "pct" // 44%
  | "inteiro"; // 1.238.543

export interface ValorFormatavel {
  n: number | null;
  formato: FormatoDoValor;
}

/* ── Cabeçalho e navegação ────────────────────────────────────────────────────────────────────────────────────── */

export interface CabecalhoDoDocumento {
  /** "Plano de fechamento de novembro/2026" */
  titulo: string;
  /** Nome da empresa (o tenant), ex.: "R.O Consult". */
  empresa: string | null;
  /** "Dados de venda até 24/11/2026 às 15h12 (o dia 24 está parcial)…" — frase pronta do servidor. */
  subtitulo: string;
  /** ISO de quando o documento foi montado (rodapé). */
  geradoEm: string;
  escopo: "gestor" | "rep" | "sem_carteira";
}

/** As seções do documento, na ordem da barra de links do HTML. */
export type SecaoDoDocumento =
  | "retrato"
  | "valor"
  | "l1"
  | "l2"
  | "l2b"
  | "l3"
  | "l4"
  | "l5"
  | "vend"
  | "nao-medido"
  | "repone"
  | "geral";

/** Para onde uma ação do «O que fazer» leva: a seção e as linhas (chaves do servidor) a destacar nela. */
export interface DestinoNoDocumento {
  secao: SecaoDoDocumento;
  /** chaves das linhas (ou do vendedor, na seção «Por vendedor»); vazio = só abre a seção */
  chaves: string[];
}

/* ── Retrato ──────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Um dos 5 cartões do retrato (mês até hoje, mês anterior no mesmo ponto, ano anterior, meta, projeção). */
export interface CartaoDoRetrato {
  id: "vendido" | "mes_anterior" | "ano_anterior" | "meta" | "projecao";
  /** "Novembro até 24/11 (15 dias úteis)" */
  rotulo: string;
  valor: ValorFormatavel;
  /** o número JÁ ESCRITO pelo servidor («R$ 5,18 mi», «+0,9%»); quando vem, é ele que aparece (não se reformata) */
  destaque?: string;
  /** "180 pedidos · 93 clientes" */
  detalhe: string;
  sinal: SinalDoFechamento;
}

/** Uma das ações de «O que fazer amanhã cedo» (são 5). `lista` = para onde a ação leva (abre a seção). */
export interface AcaoDoDia {
  /** a frase em negrito; "" quando o servidor manda a frase inteira (sem separar o título) */
  titulo: string;
  /** o resto da frase, sem o título (ou a frase inteira) */
  texto: string;
  lista: SecaoDoDocumento | null;
  /** o dinheiro da ação (R$), do servidor */
  valor?: number | null;
  /** a seção E as linhas que a ação aponta (âncora); quando vem, vale no lugar de `lista` */
  destino?: DestinoNoDocumento | null;
}

export interface Retrato {
  cartoes: CartaoDoRetrato[];
  /** «O que o retrato diz.» */
  leitura: Trecho[];
  /** «O que fazer amanhã cedo» — o rótulo muda no último dia útil («O que fazer hoje»). */
  tituloDasAcoes: string;
  acoes: AcaoDoDia[];
}

/* ── Quanto vale de verdade ───────────────────────────────────────────────────────────────────────────────────── */

export interface LinhaDoQuantoVale {
  /** os ids do servidor (`em_jogo`, `costuma_virar`, `projecao_espera`, `falta_meta` — só gestor —, `falta_ano_anterior`) */
  id: string;
  rotulo: string;
  /** null = sem base (aparece «—») */
  valor: number | null;
  destaque: boolean;
  /** "142 clientes (71 aparecem em mais de uma lista; …)" */
  nota: string;
}

export interface QuantoVale {
  linhas: LinhaDoQuantoVale[];
  /** «Leitura honesta:» */
  leitura: Trecho[];
}

/** Retrato por indústria. `meta`, `pctMeta` e `falta` não vêm para o REP (D-PF-03). */
export type LinhaPorIndustria = {
  industria: IndustriaRef;
  vendido: number;
  mesAnterior: number;
  anoAnterior: number;
  variacaoPct: number | null;
  meta?: number | null;
  pctMeta?: number | null;
  projecao: number | null;
  falta?: number | null;
  clientes: { atual: number; anterior: number };
};

export interface RetratoPorIndustria {
  /** rótulos das colunas de período, prontos: "Nov até 24/11", "Out até 22/10", "Nov/25 até 24/11" */
  periodos: { atual: string; mesAnterior: string; anoAnterior: string };
  linhas: LinhaPorIndustria[];
  nota: string | null;
}

/** Retrato por vendedor (carteira = vendedor do cliente). Só gestor. */
export type LinhaPorVendedorDoc = {
  vendedor: VendedorRef;
  clientesAtivos: number;
  vendido: number;
  mesAnterior: number;
  variacaoPct: number | null;
  anoAnterior: number;
  mediaMensal: number;
  emJogo: number;
  clientesParaProcurar: number;
};

export interface RetratoPorVendedorDoc {
  periodos: { atual: string; mesAnterior: string; anoAnterior: string; media: string };
  linhas: LinhaPorVendedorDoc[];
  nota?: string | null;
}

/* ── As listas (uma tabela de trabalho por lista) ─────────────────────────────────────────────────────────────── */

/** Cabeçalho comum de toda lista. */
export interface CabecaDaLista {
  /** "1", "2", "2b", "3", "4", "5" */
  numero: string;
  /** "Converter — cotações dos últimos 60 dias que ainda não viraram venda" */
  titulo: string;
  /** a nota de regra/taxa logo abaixo do título */
  nota: Trecho[];
  /** "Mostrando os 40 maiores; a lista inteira está na planilha." — null quando mostra tudo */
  recorte: string | null;
}

/** Lista 1 — Converter. Situação C (cotação), A (cotação confirmada), J (pedido do portal). */
export type LinhaConverter = {
  /** a chave estável do servidor («pedido|indústria») — a âncora das ações */
  chave?: string;
  situacao: { codigo: "C" | "A" | "J"; rotulo: string };
  numero: string;
  data: string;
  cliente: ClienteRef;
  industria: IndustriaRef;
  itens: number | null;
  valor: number;
  ultimaCompra: string | null;
  vendedor: VendedorRef;
  contato: ContatoRef;
  /** marca a conferir («comprou R$ X depois (parcial)…», «pode ser o mesmo pedido…») — frase do servidor */
  aviso?: string | null;
};

/** Lista 2 — Fiéis parados. */
export type LinhaFiel = {
  chave?: string;
  cliente: ClienteRef;
  mesesComCompra: number;
  mesesOlhados: number;
  mediaMensal: number;
  ultimaCompra: string | null;
  diasParado: number | null;
  industriasHabituais: string[];
  vendedor: VendedorRef;
  contato: ContatoRef;
};

/** Lista 2b — a indústria de sempre que faltou, AGRUPADA por rede (rede = cli_redeloja; sem rede = o próprio cliente). */
export type LinhaFaltouPorRede = {
  chave?: string;
  grupo: { tipo: "rede" | "cliente"; nome: string; cliente: ClienteRef | null };
  industria: IndustriaRef;
  lojas: number;
  mediaMensal: number;
  ultimaCompra: string | null;
  vendedor: VendedorRef;
};

/** Lista 2b — a mesma lista, uma linha por loja. */
export type LinhaFaltouPorLoja = {
  /** a chave do par (rede × indústria) a que a loja pertence — repete entre as lojas do par */
  chave?: string;
  cliente: ClienteRef;
  rede: string | null;
  industria: IndustriaRef;
  mesesComCompra: number;
  mesesOlhados: number;
  mediaMensal: number;
  ultimaCompra: string | null;
  vendedor: VendedorRef;
  contato: ContatoRef;
};

/** Lista 3 — Recompra vencida. `situacao.codigo`: vence até o fim do mês · vencida · atrasada (1,5–3× o ritmo).
 *  `rotulo` é CURTO (cabe no selo: "vence até 30/11", "vencida", "atrasada"); a régua vai em `dica` (title). */
export type LinhaRecompra = {
  chave?: string;
  cliente: ClienteRef;
  ritmoDias: number;
  ultimaCompra: string;
  deviaComprarEm: string;
  situacao: { codigo: "vence" | "venceu" | "atrasada"; rotulo: string; dica: string | null };
  compraMedia: number | null;
  industriasPrincipais: string[];
  vendedor: VendedorRef;
  contato: ContatoRef;
};

/** Lista 4 — o resumo por indústria abaixo da meta (só gestor). */
export type LinhaIndustriaAbaixo = {
  industria: IndustriaRef;
  meta: number;
  vendido: number;
  projecao: number | null;
  falta: number;
  cotacoesAbertas: number;
  /** pares (rede/cliente) que compram a indústria na RETA FINAL do mês e ainda não compraram */
  clientesDeUltimaSemana: number;
  emJogo: number;
  /** «meta fora da curva» (acima de 2 vezes o costume da indústria) — marca do servidor */
  foraDaCurva?: boolean;
};

/** Lista 4 — quem costuma comprar dessas indústrias na reta final do mês e ainda não comprou. */
export type LinhaUltimaSemana = {
  chave?: string;
  industria: IndustriaRef;
  cliente: ClienteRef;
  vezes: number;
  mesesOlhados: number;
  mediaPorVez: number;
  ultimaCompraDaIndustria: string | null;
  vendedor: VendedorRef;
  contato: ContatoRef;
};

/** Lista 5 — Ampliar: produtos (com CÓDIGO) que a carteira compra e o cliente nunca comprou. */
export interface ProdutoParaOferecer {
  codigo: string;
  nome: string | null;
  /** quantos clientes da carteira compram / de quantos */
  clientes: number;
  deClientes: number;
  selo: "popular" | "em_alta" | "nicho" | null;
  /** % dos clientes da carteira que compram (do servidor) */
  percentual?: number | null;
}

export type LinhaAmpliar = {
  chave?: string;
  cliente: ClienteRef;
  industria: IndustriaRef;
  vendedor: VendedorRef;
  produtos: ProdutoParaOferecer[];
  /** a frase quando não há produto («nada novo: já compra o que a carteira compra») */
  vazio?: string | null;
};

export interface ListasDoDocumento {
  converter: CabecaDaLista & { linhas: LinhaConverter[] };
  fieis: CabecaDaLista & { linhas: LinhaFiel[] };
  faltou: CabecaDaLista & { porRede: LinhaFaltouPorRede[]; porLoja: LinhaFaltouPorLoja[] };
  recompra: CabecaDaLista & { linhas: LinhaRecompra[] };
  /** null para o REP (sem meta, D-PF-03/08). */
  abaixoDaMeta:
    | (CabecaDaLista & {
        industrias: LinhaIndustriaAbaixo[];
        clientes: LinhaUltimaSemana[];
      })
    | null;
  ampliar: CabecaDaLista & { linhas: LinhaAmpliar[] };
}

/* ── Por vendedor — as 10 primeiras ações de cada um ──────────────────────────────────────────────────────────── */

/** Motivo de uma ação (as listas em que o cliente aparece). O rótulo vem pronto. */
export type MotivoDaAcao =
  "converter" | "fiel" | "faltou" | "recompra" | "meta" | "ampliar" | "outro";

export interface AcaoDoVendedor {
  /** 1..10 — a ordem do servidor (valor esperado = em jogo × chance medida; confirmada pelo valor cheio) */
  ordem: number;
  cliente: ClienteRef;
  motivos: Array<{ id: MotivoDaAcao; rotulo: string }>;
  /** «O que oferecer», uma frase por linha, pronta */
  oferecer: string[];
  emJogo: number;
  contato: ContatoRef;
}

export interface BlocoDoVendedor {
  /** a chave do servidor («vendedor:8», «sem-dono») — a âncora da ação «cada vendedor abre a sua lista» */
  chave?: string;
  /** «NOME — R$ 1.464 mil em jogo em 47 clientes» — frase pronta do servidor */
  titulo?: string;
  vendedor: VendedorRef;
  emJogo: number;
  clientes: number;
  /** "Novembro até 24/11: R$ 753.951 (-20% sobre outubro no mesmo ponto) · cotações vivas: …" — frase pronta */
  resumo: string;
  acoes: AcaoDoVendedor[];
}

export interface PorVendedorDoc {
  nota: Trecho[];
  blocos: BlocoDoVendedor[];
}

/* ── «Como achar isso no RepOne» (F9c) ─────────────────────────────────────────────────────────────────────────── */

/**
 * Um atalho de «Como achar isso no RepOne»: abre uma JANELA do app (a tela entrega o clique a quem a montou) ou uma
 * SEÇÃO deste plano. É ajuda de navegação — o único texto estático do documento (não é número de negócio).
 */
export interface AtalhoDoRepOne {
  id: string;
  /** o texto do botão («Cotações (C)») */
  rotulo: string;
  /** a seção deste plano (o atalho não abre janela, leva à aba) */
  secao?: SecaoDoDocumento;
  /** false = o usuário não pode abrir a janela: o botão aparece desligado e `motivo` diz por quê */
  disponivel: boolean;
  motivo: string | null;
}

export interface ItemDoComoAchar {
  id: string;
  /** o caminho no menu, como o menu o escreve: ["Movimentações", "Pedidos de Venda"] */
  caminho: string[];
  /** o que se acha lá */
  texto: string;
  atalhos: AtalhoDoRepOne[];
}

export interface ComoAcharNoRepOne {
  itens: ItemDoComoAchar[];
  /** «As listas 2 e 4 não têm tela própria…» */
  nota: string | null;
}

/* ── O documento inteiro ──────────────────────────────────────────────────────────────────────────────────────── */

export interface DocumentoDoFechamento {
  cabecalho: CabecalhoDoDocumento;
  retrato: Retrato;
  quantoVale: QuantoVale;
  porIndustria: RetratoPorIndustria;
  /** null para o REP. */
  porVendedor: RetratoPorVendedorDoc | null;
  listas: ListasDoDocumento;
  acoesPorVendedor: PorVendedorDoc;
  /** «O que não deu para medir» — um parágrafo por item. */
  naoMedido: Trecho[][];
}
