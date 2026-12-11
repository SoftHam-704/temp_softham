import { api } from "@/lib/api";
import { CriacaoSemRascunhoError } from "./envio";
import { mensagemDoErroDoPdf } from "./documento";

/* ============================================================
   Cliente HTTP do PEDIDO V2 (F8). Contrato = F7 (backend/src/modules/orders/orders.routes.ts + SPEC-PEDIDO-v5 §5):
   o servidor calcula e valida; aqui só se envia o que o REP digitou e se devolve o que o servidor respondeu.
   Erro: `{ success:false, codigo, code, mensagem, message, campos?, itens?, atual? }`. Os 403/503 de PERMISSÃO vêm só com `code`
   (achado A-4 da F7): por isso lemos `codigo ?? code`.
   ============================================================ */

export interface AvisoPedido {
  codigo: string;
  mensagem: string;
  produto?: string;
  ite_lancto?: number;
}

export interface PreviaItem {
  indice: number;
  produto: string;
  nome: string | null;
  quantidade: string;
  puni: string;
  puniliq: string;
  totbruto: string;
  totliquido: string;
  ipi: string | null;
  st: string | null;
  valcomipi: string | null;
  valcomst: string | null;
  promocao: string | null;
  camada: string;
  motivo: string | null;
  /** F8c: D1..D11 EFETIVOS do motor, texto da cascata e complemento (exibição; a tela não calcula) */
  des?: string[];
  descontos_texto?: string;
  complemento?: string | null;
}

export interface PedidoMinimo {
  minimo: string;
  total_liquido: string;
  falta: string;
  /** frase pronta do servidor («Faltam R$ … para o pedido mínimo…» / «Mínimo … atingido») */
  texto: string;
}

export interface Totais {
  bruto: string;
  liquido: string;
  com_ipi: string;
  /** F8c (exibição, do servidor): IPI do pedido e % de desconto sobre o bruto */
  ipi?: string;
  desconto_pct?: string;
}

export interface Previa {
  itens: PreviaItem[];
  totais: Totais;
  avisos: AvisoPedido[];
  pedido_minimo: PedidoMinimo | null;
  ignorados: string[];
}

/** VR-2 (B-VR-08): o vendedor do pedido (gravado) e o padrão da carteira; `pode_escolher` = master/gerência (o servidor decide). */
export interface VendedorDoPedido {
  codigo: number | null;
  nome: string | null;
  padrao: number | null;
  padrao_nome: string | null;
  pode_escolher: boolean;
}

export interface DefaultsCabecalho {
  ped_tabela: string | null;
  ped_condpag: string | null;
  ped_tipofrete: "C" | "F";
  ped_transp: number | null;
  ped_obs: string | null;
  ped_comprador: string | null;
  ped_emailcomp: string | null;
  ped_cliind: string | null;
  descontos: Record<string, string>;
  vendedor?: VendedorDoPedido;
}

export interface ItemGravado {
  ite_lancto: number;
  ite_seq: number | null;
  ite_produto: string;
  ite_nomeprod: string | null;
  ite_quant: string;
  ite_puni: string | null;
  ite_puniliq: string | null;
  ite_totbruto: string | null;
  ite_totliquido: string;
  ite_valcomipi: string | null;
  ite_ipi?: string | null;
  ite_st?: string | null;
  ite_valcomst?: string | null;
  /** F8c: D1..D11 gravados e o texto da cascata */
  ite_des?: string[];
  ite_descontos?: string | null;
  ite_embuch: string | null;
  ite_camada_preco: string;
  ite_motivo_preco: string | null;
}

/** Cabeçalho completo devolvido só na LEITURA de um pedido (`GET /orders/:p/:i`, F7.1). */
export interface CabecalhoLido {
  ped_condpag: string | null;
  ped_tipofrete: string | null;
  ped_oc: string | null;
  ped_comprador: string | null;
  ped_emailcomp: string | null;
  ped_obs: string | null;
  ped_pedindustria: string | null;
  ped_transp: number | null;
  ped_cliind: string | null;
  /** D1..D9 pelas colunas do servidor (`ped_pri`..`ped_nov`), texto decimal; `null` = coluna vazia */
  descontos: Record<string, string | null>;
  vendedor?: VendedorDoPedido;
}

export interface PedidoGravado {
  ped_pedido: string;
  ped_industria: number;
  ped_numero: number;
  ped_cliente: number;
  ped_vendedor: number;
  ped_situacao: string;
  ped_data: string;
  ped_tabela: string;
  versao: number;
  totais: Totais;
  itens: ItemGravado[];
  avisos: AvisoPedido[];
  pedido_minimo: PedidoMinimo | null;
  ignorados: string[];
  replay?: boolean;
  /** Estado do envio à indústria (RN-101): derivado do último evento `transmitido`/`reaberto`. Ausente = não informado. */
  transmissao?: TransmissaoDoPedido;
  /** só na leitura de um pedido existente */
  cabecalho?: CabecalhoLido;
  /** F10d: resumo do faturamento devolvido por lançar/excluir nota (texto do servidor; a tela só exibe) */
  faturamento?: ResumoFaturamento;
  /** Portal do Lojista: só na leitura de um pedido nascido no portal (revisão do REP; texto pronto do servidor) */
  portal?: RevisaoDoPortal;
  /** D-31: mestre (incorpora origens) ou origem («Consolidado em outro pedido») de uma consolidação; texto do servidor */
  consolidacao?: InfoDaConsolidacao;
}

/** D-31: o papel do pedido numa consolidação (tudo pronto do servidor; a tela não decide). */
export interface InfoDaConsolidacao {
  papel: "mestre" | "origem";
  mestre: string;
  origens: string[];
  texto: string;
  pode_desfazer: boolean;
  motivo: string | null;
}

/** Uma linha que o lojista digitou e que ficou fora do pedido (motivo em texto do servidor). */
export interface LinhaForaDoPedido {
  linha: number;
  digitado: string;
  situacao: string;
  situacao_txt: string;
}

/** O que o REP revisa no J do portal: o texto do lojista, as linhas fora e o que conferir (vazio depois do aceite). */
export interface RevisaoDoPortal {
  texto: string[];
  fora_do_pedido: LinhaForaDoPedido[];
  conferencias: AvisoPedido[];
}

/** F10b/F10d: uma nota da indústria já lançada. Dinheiro em TEXTO decimal; `valor` nulo = valor inválido do histórico. */
export interface NotaLancada {
  fat_lancto: number;
  nf: string | null;
  data: string | null;
  valor: string | null;
  obs: string | null;
  origem: string;
  lancada_por: string | null;
  lancada_em: string | null;
}

/** Leitura do faturamento do pedido (`GET /orders/:p/:i/faturamento`). TODO número vem do servidor: a tela só exibe. */
export interface ResumoFaturamento {
  total_liquido: string;
  faturado: string;
  saldo: string;
  excesso: string;
  percentual: string;
  atingiu_limiar: boolean;
  notas: NotaLancada[];
  notas_anomalas: number;
  notas_sem_industria: number;
  /** raspa R3b: o encerramento ATIVO do saldo a faturar (textos prontos do servidor), ou `null` */
  saldo_encerrado: {
    motivo: string | null;
    motivo_rotulo: string;
    observacao: string | null;
    saldo: string | null;
    por: string | null;
    em: string;
  } | null;
  /** raspa R3b: o ambiente tem o registro de saldo encerrado? (sem ele, a tela não oferece encerrar/reabrir) e os motivos */
  encerrar_saldo?: { disponivel: boolean; motivos: { chave: string; rotulo: string }[] };
}

/** `sem_registro` (todo pedido existente hoje) → `transmitido` → (Reabrir transmissão) `reaberto_precisa_retransmitir`. */
export type EstadoTransmissao = "sem_registro" | "transmitido" | "reaberto_precisa_retransmitir";

export interface TransmissaoDoPedido {
  estado: EstadoTransmissao;
  /** último envio registrado (também quando o pedido foi reaberto depois dele) */
  ultima?: { em: string; canal: string | null; por: string };
  reaberto_em?: string;
}

/**
 * Canais que o REP pode ANOTAR à mão (lista do servidor, RN-102, menos um): «e-mail pelo sistema» é reservado ao envio feito
 * pelo próprio servidor (F10e-3; o registro manual recebe 422 `CANAL_RESERVADO`). O que saiu pelo Outlook é «e-mail por fora».
 */
export const CANAIS_TRANSMISSAO = [
  { valor: "email_externo", rotulo: "E-mail por fora do sistema" },
  { valor: "arquivo_portal", rotulo: "Arquivo para o portal da indústria" },
  { valor: "portal_industria", rotulo: "Direto no portal da indústria" },
  { valor: "whatsapp", rotulo: "WhatsApp" },
  { valor: "telefone", rotulo: "Telefone" },
  { valor: "outro", rotulo: "Outro (descreva)" },
] as const;
export type CanalTransmissao = (typeof CANAIS_TRANSMISSAO)[number]["valor"];

export interface Rascunho {
  id: string;
  tipo: "novo" | "edicao";
  ped_pedido: string | null;
  ped_industria: number | null;
  conteudo: Record<string, unknown>;
  versao: number;
  estado: "aberto" | "gravado" | "descartado";
  atualizado_em: string;
}

/** Item de `GET /orders/rascunhos` (F7.1): os rascunhos abertos do dono, do mais recente ao mais antigo. */
export interface RascunhoResumo {
  id: string;
  tipo: "novo" | "edicao";
  ped_pedido: string | null;
  ped_industria: number | null;
  cliente: string | null;
  cliente_nome: string | null;
  industria: string | null;
  industria_nome: string | null;
  versao: number;
  atualizado_em: string;
  /** Onda 1 B2: quem preparou o rascunho (janela · duplicacao · importacao · iris), nº de itens e quando nasceu */
  origem: string;
  itens: number;
  criado_em: string;
}

export interface ClienteBusca {
  cli_codigo: number;
  cli_nomred: string | null;
  cli_nome: string | null;
  cli_cnpj: string | null;
  cli_cidade: string | null;
  cli_uf: string | null;
  /** só o `GET /clients/:id` traz; uso interno do representante */
  cli_obsrestrita?: string | null;
}

export interface IndustriaBusca {
  for_codigo: number;
  for_nomered: string | null;
  for_nome: string | null;
  for_min_order?: string | null;
}

export interface ProdutoCatalogo {
  pro_codprod: string;
  pro_nome: string | null;
  pro_embalagem?: string | number | null;
}

export interface TabelaPreco {
  itab_tabela: string;
  itab_status: boolean;
}

/** Erro já normalizado para a tela. `status` 0 = sem resposta (rede). */
export interface ErroPedidoApi {
  status: number;
  codigo: string;
  mensagem: string;
  campos?: { campo: string; mensagem: string }[];
  itens?: { indice?: number; produto?: string; codigo: string; mensagem: string }[];
  atual?: { versao: number; por?: string; em?: string };
  /** RASCUNHO_JA_GRAVADO: o pedido que o rascunho já gerou */
  pedido?: { ped_pedido: string; ped_industria: number; versao: number };
}

interface CorpoErro {
  codigo?: string;
  code?: string;
  mensagem?: string;
  message?: string;
  campos?: ErroPedidoApi["campos"];
  itens?: ErroPedidoApi["itens"];
  atual?: ErroPedidoApi["atual"];
  pedido?: ErroPedidoApi["pedido"];
}

export function normalizarErro(e: unknown): ErroPedidoApi {
  const r = (e as { response?: { status?: number; data?: CorpoErro } } | null)?.response;
  if (!r) {
    return {
      status: 0,
      codigo: "SEM_REDE",
      mensagem: "Sem conexão com o servidor. O que você digitou continua na tela.",
    };
  }
  const d = r.data ?? {};
  return {
    status: r.status ?? 0,
    codigo: d.codigo ?? d.code ?? "ERRO",
    mensagem: d.mensagem ?? d.message ?? "Não foi possível concluir agora.",
    campos: d.campos,
    itens: d.itens,
    atual: d.atual,
    pedido: d.pedido,
  };
}

/**
 * A tela de pedido está DESLIGADA no servidor (lista de tenants de escrita ou interruptor geral, VR-4): a janela inteira
 * fica inerte, em vez de o REP digitar o pedido todo para levar 403 no Gravar.
 */
export const ehTelaDesligada = (codigo: string): boolean =>
  codigo === "TENANT_NAO_AUTORIZADO" || codigo === "ESCRITA_DE_PEDIDO_DESLIGADA";

/** Texto para a faixa/aviso da tela: troca o jargão do servidor por frase de REP onde há decisão a tomar. */
export function mensagemDoErro(e: ErroPedidoApi): string {
  switch (e.codigo) {
    case "TENANT_NAO_AUTORIZADO":
      return "Esta tela de pedido só funciona no ambiente de ensaio por enquanto. Em produção o pedido segue sendo lançado no sistema atual.";
    case "ESCRITA_DE_PEDIDO_DESLIGADA":
      return e.mensagem || "A gravação de pedidos está desligada neste momento. Nada foi gravado.";
    case "PEDIDO_ALTERADO":
      return "Outra janela ou outra pessoa alterou este pedido depois que você o abriu. Recarregue para ver a versão atual; o que você digitou continua no rascunho.";
    case "RASCUNHO_ALTERADO":
      return "Este rascunho foi alterado em outra janela. Recarregue para continuar da versão mais nova.";
    case "SEM_REDE":
      return e.mensagem;
    default:
      return e.mensagem;
  }
}

const unwrap = <T>(r: { data: { data: T } }): T => r.data.data;

export async function calcular(corpo: Record<string, unknown>): Promise<Previa> {
  return unwrap(await api.post("/orders/calcular", corpo));
}

export async function defaults(cliente: number, industria: number): Promise<DefaultsCabecalho> {
  const r = await api.get("/orders/defaults", { params: { cliente, industria } });
  return r.data.data.cabecalho as DefaultsCabecalho;
}

/**
 * Criação do pedido. INVARIANTE (F7.1, 3ª revisão): o corpo SEMPRE leva `rascunho_id` (o servidor grava o pedido e consome o
 * rascunho na MESMA transação; é isso que impede o pedido duplicado). Sem ele nada é enviado.
 */
export async function criar(corpo: Record<string, unknown>, chave: string): Promise<PedidoGravado> {
  if (typeof corpo.rascunho_id !== "string" || corpo.rascunho_id.trim() === "") {
    throw new CriacaoSemRascunhoError();
  }
  return unwrap(await api.post("/orders", corpo, { headers: { "Idempotency-Key": chave } }));
}

export async function ler(pedido: string, industria: number): Promise<PedidoGravado> {
  return unwrap(await api.get(`/orders/${encodeURIComponent(pedido)}/${industria}`));
}

export async function editar(
  pedido: string,
  industria: number,
  versao: number,
  corpo: Record<string, unknown>,
  chave: string,
): Promise<PedidoGravado> {
  return unwrap(
    await api.put(`/orders/${encodeURIComponent(pedido)}/${industria}`, corpo, {
      headers: { "If-Match": `"v${versao}"`, "Idempotency-Key": chave },
    }),
  );
}

export async function rascunhoCriar(corpo: {
  /** id escolhido pelo CLIENTE (uma intenção = um id): repetir devolve o mesmo rascunho, sem órfão */
  id?: string;
  tipo: "novo" | "edicao";
  ped_pedido?: string;
  ped_industria?: number;
  conteudo: Record<string, unknown>;
}): Promise<Rascunho> {
  return unwrap(await api.post("/orders/rascunhos", corpo, { timeout: 8000 }));
}

/** `filtro` vai ao servidor e vale ANTES do limite de 50 (parecer I-2). */
export async function rascunhosListar(filtro?: {
  tipo?: "novo" | "edicao";
  pedido?: string;
  industria?: number;
}): Promise<RascunhoResumo[]> {
  return unwrap(await api.get("/orders/rascunhos", { params: filtro }));
}

export async function rascunhoLer(id: string): Promise<Rascunho> {
  return unwrap(await api.get(`/orders/rascunhos/${id}`));
}

export async function rascunhoSalvar(
  id: string,
  versao: number,
  conteudo: Record<string, unknown>,
): Promise<Rascunho> {
  return unwrap(
    await api.put(
      `/orders/rascunhos/${id}`,
      { conteudo },
      { headers: { "If-Match": `"v${versao}"` } },
    ),
  );
}

export async function rascunhoDescartar(id: string): Promise<void> {
  await api.delete(`/orders/rascunhos/${id}`);
}

/* ---- buscas de cadastro (rotas que já existem no V2; só leitura) ---- */

export async function buscarClientes(texto: string): Promise<ClienteBusca[]> {
  const r = await api.get("/clients", { params: { search: texto, limit: 8, active: "true" } });
  return (r.data?.data ?? []) as ClienteBusca[];
}

export async function lerCliente(codigo: number): Promise<ClienteBusca | null> {
  try {
    const r = await api.get(`/clients/${codigo}`);
    return (r.data?.data ?? null) as ClienteBusca | null;
  } catch {
    return null;
  }
}

let industriasEmCache: Promise<IndustriaBusca[]> | null = null;
export function listarIndustrias(): Promise<IndustriaBusca[]> {
  industriasEmCache ??= api
    .get("/suppliers", { params: { active: "true" } })
    .then((r) => (r.data?.data ?? []) as IndustriaBusca[])
    .catch((e) => {
      industriasEmCache = null;
      throw e;
    });
  return industriasEmCache;
}

export interface TransportadoraBusca {
  value: number;
  label: string;
}

let transportadorasEmCache: Promise<TransportadoraBusca[]> | null = null;
/** Cadastro de transportadoras (`GET /aux/transportadoras`, já existente); uma carga por sessão da tela. */
export function listarTransportadoras(): Promise<TransportadoraBusca[]> {
  transportadorasEmCache ??= api
    .get("/aux/transportadoras")
    .then((r) => (r.data?.data ?? []) as TransportadoraBusca[])
    .catch((e) => {
      transportadorasEmCache = null;
      throw e;
    });
  return transportadorasEmCache;
}

export interface VendedoresAtribuiveis {
  pode_escolher: boolean;
  vendedores: { codigo: number; nome: string }[];
}

/** Vendedores ativos que a gerência pode escolher (`GET /orders/vendedores`); quem não pode recebe `pode_escolher: false`. */
export async function listarVendedores(): Promise<VendedoresAtribuiveis> {
  return unwrap(await api.get("/orders/vendedores"));
}

export async function listarTabelas(industria: number): Promise<TabelaPreco[]> {
  const r = await api.get(`/products/tables/${industria}`);
  return ((r.data?.data ?? []) as TabelaPreco[]).filter((t) => t.itab_status);
}

const catalogos = new Map<number, Promise<ProdutoCatalogo[]>>();
/** Catálogo da indústria (códigos e nomes; NENHUM preço: o preço é do servidor). Uma carga por indústria. */
export function catalogo(industria: number): Promise<ProdutoCatalogo[]> {
  let p = catalogos.get(industria);
  if (!p) {
    p = api
      .get(`/products/catalog/${industria}`)
      .then((r) => (r.data?.data ?? []) as ProdutoCatalogo[])
      .catch((e) => {
        catalogos.delete(industria);
        throw e;
      });
    catalogos.set(industria, p);
  }
  return p;
}

/** Linha da TABELA DE PREÇOS da indústria (`GET /price-tables/:industria/items`): só EXIBIÇÃO no catálogo da aba ITENS. */
export interface ProdutoPreco {
  pro_codigo: string;
  pro_nome: string | null;
  pro_embalagem?: string | number | null;
  pro_conversao?: string | number | null;
  preco_bruto?: string | number | null;
  preco_promo?: string | number | null;
  preco_especial?: string | number | null;
}

const catalogosPreco = new Map<string, Promise<ProdutoPreco[]>>();
/** Catálogo COM os preços da tabela do pedido (bruto, promo, conversão, múltiplo). Uma carga por indústria+tabela. */
export function catalogoPrecos(industria: number, tabela: string): Promise<ProdutoPreco[]> {
  const k = `${industria}|${tabela}`;
  let p = catalogosPreco.get(k);
  if (!p) {
    p = api
      .get(`/price-tables/${industria}/items`, { params: { tabela } })
      .then((r) => (r.data?.data ?? []) as ProdutoPreco[])
      .catch((e) => {
        catalogosPreco.delete(k);
        throw e;
      });
    catalogosPreco.set(k, p);
  }
  return p;
}

/** `GET /orders/catalogo-resolvido`: o preço que o MOTOR resolve para o cliente × indústria × tabela (a tela só exibe). */
export interface PrecoResolvido {
  codigo: string;
  preco: string | null;
  preco_txt: string | null;
  camada: string | null;
  motivo: string;
}
export interface CatalogoResolvido {
  tabela: string;
  referencia: string;
  /** o servidor diz se os descontos do pedido diferem do padrão do cliente (a tela só avisa) */
  descontos_do_pedido: boolean;
  itens: PrecoResolvido[];
}

/** Descontos do cabeçalho do pedido na forma da query: `d1..d9`, `add`, `especial` (texto decimal). */
export type ParamsDescontos = Record<string, string>;

const resolvidos = new Map<string, Promise<CatalogoResolvido>>();
/** Uma carga por cliente+indústria+tabela (o servidor resolve o catálogo inteiro numa passada). */
export function catalogoResolvido(
  cliente: number,
  industria: number,
  tabela: string,
  descontos: ParamsDescontos = {},
  sinal?: AbortSignal,
): Promise<CatalogoResolvido> {
  const k = `${cliente}|${industria}|${tabela}|${JSON.stringify(descontos)}`;
  let p = resolvidos.get(k);
  if (!p) {
    p = api
      .get("/orders/catalogo-resolvido", {
        params: { cliente, industria, tabela, ...descontos },
        signal: sinal,
      })
      .then((r) => unwrap<CatalogoResolvido>(r))
      .catch((e) => {
        resolvidos.delete(k);
        throw e;
      });
    resolvidos.set(k, p);
    // pedido cancelado (o REP mudou o desconto de novo): a promessa abortada não é reaproveitada
    sinal?.addEventListener("abort", () => resolvidos.delete(k));
    // o preço depende de cadastro que muda: não vale guardar além de uns minutos
    window.setTimeout(() => resolvidos.delete(k), 5 * 60_000);
  }
  return p;
}

/** `GET /orders/historico-cliente`: o que o cliente já comprou desta indústria, um produto por linha (texto pronto do servidor). */
export interface CompraDoHistorico {
  codigo: string;
  nome: string | null;
  disponivel: boolean;
  vezes: number;
  frequencia: string;
  ultima_compra: string;
  ultimo_pedido: string;
  quantidade_ultima: string;
  quantidade_total: string;
  preco_ultimo: string | null;
  preco_ultimo_txt: string | null;
}
export interface HistoricoDeCompras {
  itens: CompraDoHistorico[];
  truncado: boolean;
  limite: number;
  vazio: string;
}
export async function historicoDoCliente(
  cliente: number,
  industria: number,
): Promise<HistoricoDeCompras> {
  return unwrap(await api.get("/orders/historico-cliente", { params: { cliente, industria } }));
}

/** `GET /orders/fila-consolidacao` (C1): pedidos em `Q` por cliente × indústria contra o pedido mínimo (tudo pronto do servidor). */
export interface GrupoDaFila {
  chave: string;
  cliente: number;
  cliente_nome: string;
  industria: number;
  industria_nome: string;
  pedidos: number;
  numeros: string[];
  mais_antigo: string;
  total: string;
  total_txt: string;
  minimo: string | null;
  minimo_txt: string;
  falta: string;
  falta_txt: string;
  situacao: string;
  pode_consolidar: boolean;
}
export interface FilaDeConsolidacao {
  grupos: GrupoDaFila[];
  truncado: boolean;
  limite: number;
  vazio: string;
  aviso: string;
}
export async function filaConsolidacao(): Promise<FilaDeConsolidacao> {
  return unwrap(await api.get("/orders/fila-consolidacao"));
}

/** `GET /orders/fila-consolidacao/previa` (D-31, C2): o que acontece se consolidar o grupo (só leitura). */
export interface PedidoDaPreviaConsolidacao {
  pedido: string;
  versao: number;
  data: string;
  total: string;
  total_txt: string;
  itens: number;
  papel: "mestre" | "origem";
}
export interface PreviaDaConsolidacao {
  cliente: number;
  cliente_nome: string;
  industria: number;
  industria_nome: string;
  pedidos: PedidoDaPreviaConsolidacao[];
  mestre: string | null;
  origens: string[];
  total: string;
  total_txt: string;
  minimo_txt: string;
  falta_txt: string;
  pode_consolidar: boolean;
  motivo: string | null;
  texto: string;
  disponivel: boolean;
}
export async function previaConsolidacao(
  cliente: number,
  industria: number,
): Promise<PreviaDaConsolidacao> {
  return unwrap(
    await api.get("/orders/fila-consolidacao/previa", { params: { cliente, industria } }),
  );
}

/** `POST /orders/fila-consolidacao/consolidar` (D-31, C2): a LISTA EXATA da prévia (pedido + versão). Devolve o mestre. */
export async function consolidarFila(previa: PreviaDaConsolidacao): Promise<PedidoGravado> {
  return unwrap(
    await api.post("/orders/fila-consolidacao/consolidar", {
      cliente: previa.cliente,
      industria: previa.industria,
      pedidos: previa.pedidos.map((p) => ({ pedido: p.pedido, versao: p.versao })),
    }),
  );
}

/** `POST /orders/:p/:i/desfazer-consolidacao` (D-31, C3, no MESTRE, If-Match): as origens voltam à fila. */
export async function desfazerConsolidacao(
  pedido: string,
  industria: number,
  versao: number,
  motivo?: string,
): Promise<PedidoGravado> {
  return unwrap(
    await api.post(
      `/orders/${encodeURIComponent(pedido)}/${industria}/desfazer-consolidacao`,
      motivo ? { motivo } : {},
      { headers: { "If-Match": `"v${versao}"` } },
    ),
  );
}

/** `GET /orders/expandir-mix` (Onda 2, 2.4): o que a carteira compra e o cliente ainda não (texto e número prontos do servidor). */
export interface SugestaoDeMix {
  codigo: string;
  nome: string | null;
  /** texto pt-BR pronto para o campo de quantidade */
  quantidade: string;
  clientes: number;
  percentual: number;
  selo: "POPULAR" | "EM ALTA" | "NICHO";
  /** «8 de 20 · 40%» */
  resumo: string;
  /** o que foi medido, por extenso */
  motivo: string;
  preco: string;
  preco_txt: string;
  camada: string | null;
  motivo_do_preco: string;
}
export interface ExpandirMix {
  tabela: string;
  itens: SugestaoDeMix[];
  base: number;
  truncado: boolean;
  limite: number;
  vazio: string;
}
export async function expandirMixDoCliente(
  cliente: number,
  industria: number,
  tabela: string,
  descontos: ParamsDescontos = {},
  sinal?: AbortSignal,
): Promise<ExpandirMix> {
  return unwrap(
    await api.get("/orders/expandir-mix", {
      params: { cliente, industria, tabela, ...descontos },
      signal: sinal,
    }),
  );
}

/* ---- ciclo de vida (F9b): rotas que o backend JÁ tem (F6/F7). Nenhuma regra aqui: só o contrato HTTP. ---- */

const rota = (pedido: string, industria: number, acao: string) =>
  `/orders/${encodeURIComponent(pedido)}/${industria}/${acao}`;
const ifMatch = (versao: number) => ({ "If-Match": `"v${versao}"` });

/** Muda a situação (qualquer gravável → gravável; é também o «restaurar» de um excluído). */
export async function situacaoPara(
  pedido: string,
  industria: number,
  versao: number,
  para: string,
  motivo?: string,
): Promise<PedidoGravado> {
  return unwrap(
    await api.post(
      rota(pedido, industria, "situacao"),
      { para, ...(motivo ? { motivo } : {}) },
      { headers: ifMatch(versao) },
    ),
  );
}

/** Exclusão LÓGICA (nunca física): situação E com evento. */
export async function excluirPedido(
  pedido: string,
  industria: number,
  versao: number,
  motivo?: string,
): Promise<PedidoGravado> {
  return unwrap(
    await api.post(rota(pedido, industria, "excluir"), motivo ? { motivo } : {}, {
      headers: ifMatch(versao),
    }),
  );
}

/** Cotação (C/A) → pedido (P), sem reprecificar. */
export async function converterCotacao(
  pedido: string,
  industria: number,
  versao: number,
  motivo?: string,
): Promise<PedidoGravado> {
  return unwrap(
    await api.post(rota(pedido, industria, "converter"), motivo ? { motivo } : {}, {
      headers: ifMatch(versao),
    }),
  );
}

/** Pedido do portal do lojista (J) → pedido (P), validado pelo REP. */
export async function aceitarPortal(
  pedido: string,
  industria: number,
  versao: number,
  motivo?: string,
): Promise<PedidoGravado> {
  return unwrap(
    await api.post(rota(pedido, industria, "aceitar-portal"), motivo ? { motivo } : {}, {
      headers: ifMatch(versao),
    }),
  );
}

/** Registra o envio à indústria (cada envio é um registro). `outro` exige observação (o servidor confere). */
export async function transmitirPedido(
  pedido: string,
  industria: number,
  versao: number,
  envio: { canal: CanalTransmissao; destinatarios?: string[]; observacao?: string },
): Promise<PedidoGravado> {
  return unwrap(
    await api.post(
      rota(pedido, industria, "transmitir"),
      {
        canal: envio.canal,
        ...(envio.destinatarios?.length ? { destinatarios: envio.destinatarios } : {}),
        ...(envio.observacao ? { observacao: envio.observacao } : {}),
      },
      { headers: ifMatch(versao) },
    ),
  );
}

/** Reabre a TRANSMISSÃO para edição (não restaura nem cancela o pedido). */
export async function reabrirTransmissao(
  pedido: string,
  industria: number,
  versao: number,
  motivo?: string,
): Promise<PedidoGravado> {
  return unwrap(
    await api.post(rota(pedido, industria, "reabrir"), motivo ? { motivo } : {}, {
      headers: ifMatch(versao),
    }),
  );
}

/** Duplica para um pedido NOVO em COTAÇÃO (numeração e idempotência são do servidor). `chave` = 1 por confirmação. */
export async function duplicarPedido(
  pedido: string,
  industria: number,
  chave: string,
): Promise<PedidoGravado> {
  return unwrap(
    await api.post(
      rota(pedido, industria, "duplicar"),
      {},
      { headers: { "Idempotency-Key": chave } },
    ),
  );
}

/* ---- trocar cliente e «duplicar para outro cliente» (Onda 1 B2): o servidor reprecifica e devolve a PRÉVIA da diferença ---- */

/** Uma linha da prévia: o item como está e como ficaria para o cliente novo. Dinheiro em TEXTO decimal; a diferença vem pronta. */
export interface ItemDaPrevia {
  ite_lancto: number | null;
  produto: string;
  nome: string | null;
  quantidade: string;
  puniliq_antes: string | null;
  puniliq_depois: string | null;
  totliquido_antes: string | null;
  totliquido_depois: string | null;
  muda: boolean;
  diferenca: string | null;
  camada_depois: string | null;
  motivo_depois: string | null;
  era_manual: boolean;
  erro: { codigo: string; mensagem: string } | null;
}

export interface PreviaDaTroca {
  previa_id: string;
  operacao: "trocar_cliente" | "duplicar_para_rascunho";
  pedido: { ped_pedido: string; ped_industria: number; versao: number };
  cliente_antes: { codigo: number; nome: string | null };
  cliente_depois: { codigo: number; nome: string | null };
  tabela: { antes: string | null; depois: string };
  vendedor: {
    antes: { codigo: number; nome: string | null };
    depois: { codigo: number; nome: string | null };
    padrao: { codigo: number; nome: string | null };
    excecao: { motivo: string } | null;
    pode_escolher: boolean;
  };
  itens: ItemDaPrevia[];
  itens_que_mudam: number;
  itens_recusados: number;
  totais: {
    antes: { bruto: string; liquido: string; com_ipi: string };
    depois: { bruto: string; liquido: string; com_ipi: string };
    diferenca_liquido: string;
  };
  muda_no_cabecalho: string[];
  avisos: { codigo: string; mensagem: string; produto?: string }[];
  pode_gravar: boolean;
}

export interface CorpoDaTroca {
  cliente: number;
  /** só com `confirmar` + o `previa_id` da prévia que o REP viu */
  confirmar?: boolean;
  previa_id?: string;
  /** VR-2: só master/gerência; o servidor recusa dos demais */
  vendedor?: number;
  vendedor_motivo?: string;
}

export interface ResultadoDaTroca {
  confirmado: boolean;
  previa: PreviaDaTroca;
  pedido?: PedidoGravado;
}

export interface ResultadoDaDuplicacao {
  confirmado: boolean;
  previa: PreviaDaTroca;
  rascunho?: Rascunho;
}

/** Sem `confirmar`: só a PRÉVIA (nada é gravado). Com `confirmar` + `previa_id`: grava a troca (`If-Match` = versão que a tela viu). */
export async function trocarCliente(
  pedido: string,
  industria: number,
  versao: number,
  corpo: CorpoDaTroca,
): Promise<ResultadoDaTroca> {
  return unwrap(
    await api.post(rota(pedido, industria, "trocar-cliente"), corpo, { headers: ifMatch(versao) }),
  );
}

/** Sem `confirmar`: a prévia do que o cliente novo pagaria. Com `confirmar` + `previa_id`: cria o RASCUNHO (nunca um pedido). */
export async function duplicarParaRascunho(
  pedido: string,
  industria: number,
  corpo: CorpoDaTroca,
): Promise<ResultadoDaDuplicacao> {
  return unwrap(await api.post(rota(pedido, industria, "duplicar-rascunho"), corpo));
}

/* ---- faturar (F10d): registrar a NF da indústria por VALOR. Rotas da F10b; nenhuma conta aqui. ---- */

/** O que o REP digita numa nota. `valor` é o TEXTO decimal da API («1234.56»), NUNCA número JS. */
export interface CorpoNota {
  nf: string;
  data: string;
  valor: string;
  obs?: string;
  /** raspa R3b (V1 `3894b9f`): «Este é o último faturamento deste pedido» */
  ultimo_faturamento?: boolean;
}

/** Raspa R3b: edição de nota — só os campos alterados (em branco preserva); `limpar: ["obs"]` apaga a observação. */
export interface CorpoEdicaoNota {
  nf?: string;
  data?: string;
  valor?: string;
  obs?: string;
  limpar?: "obs"[];
}

export async function lerFaturamento(
  pedido: string,
  industria: number,
): Promise<ResumoFaturamento> {
  return unwrap(await api.get(rota(pedido, industria, "faturamento")));
}

/** Lança UMA nota. `chave` = Idempotency-Key da intenção (clique duplo/reenvio = 1 nota); `versao` = If-Match lido. */
export async function lancarNota(
  pedido: string,
  industria: number,
  versao: number,
  nota: CorpoNota,
  chave: string,
): Promise<PedidoGravado> {
  return unwrap(
    await api.post(
      rota(pedido, industria, "notas"),
      {
        nf: nota.nf,
        data: nota.data,
        valor: nota.valor,
        ...(nota.obs ? { obs: nota.obs } : {}),
        ...(nota.ultimo_faturamento ? { ultimo_faturamento: true } : {}),
      },
      { headers: { ...ifMatch(versao), "Idempotency-Key": chave } },
    ),
  );
}

/** Exclui a NOTA (física, no escopo da nota; o pedido nunca é apagado). */
export async function excluirNotaFiscal(
  pedido: string,
  industria: number,
  lancto: number,
  versao: number,
  motivo?: string,
): Promise<PedidoGravado> {
  return unwrap(
    await api.delete(rota(pedido, industria, `notas/${lancto}`), {
      data: motivo ? { motivo } : {},
      headers: ifMatch(versao),
    }),
  );
}

/** Raspa R3b: edita UMA nota (`If-Match`). */
export async function editarNotaFiscal(
  pedido: string,
  industria: number,
  lancto: number,
  versao: number,
  corpo: CorpoEdicaoNota,
): Promise<PedidoGravado> {
  return unwrap(
    await api.put(rota(pedido, industria, `notas/${lancto}`), corpo, {
      headers: ifMatch(versao),
    }),
  );
}

/** Raspa R3b: encerra o saldo a faturar (motivo da lista do servidor; observação obrigatória em «Outro motivo»). */
export async function encerrarSaldoFaturar(
  pedido: string,
  industria: number,
  versao: number,
  corpo: { motivo: string; observacao?: string },
): Promise<PedidoGravado> {
  return unwrap(
    await api.post(rota(pedido, industria, "faturamento/saldo/encerrar"), corpo, {
      headers: ifMatch(versao),
    }),
  );
}

/** Raspa R3b: reabre o saldo encerrado. */
export async function reabrirSaldoFaturar(
  pedido: string,
  industria: number,
  versao: number,
): Promise<PedidoGravado> {
  return unwrap(
    await api.post(
      rota(pedido, industria, "faturamento/saldo/reabrir"),
      {},
      { headers: ifMatch(versao) },
    ),
  );
}

/* ---- enviar à indústria (F10e-4): rotas da F10e-1/F10e-3. A tela NÃO formata dinheiro nem monta texto: tudo vem do servidor. ---- */

export interface EnvioDoHistorico {
  id: string | null;
  quando: string;
  por: string;
  canal: string;
  meio: string;
  /** Raspa R2: `cliente` = a cópia ao cliente (não é envio à indústria) */
  finalidade?: string;
  estado: string;
  /** quem RECEBEU (envio aceito) ou os destinatários pedidos */
  para: string[];
  /** endereços que o servidor de e-mail recusou no aceite parcial */
  recusados: string[];
  /** aceite por «Confirmei: saiu»: os destinatários NÃO foram conferidos */
  nao_conferidos?: boolean;
  conteudo: "igual" | "diferente" | null;
  simulado: boolean;
}

export interface PreparoDoEnvio {
  destinatarios: {
    industria: string[];
    contatos_email: { nome: string; cargo: string | null; email: string }[];
    contatos_whatsapp: { nome: string; cargo: string | null; celular: string; link: string }[];
  };
  remetente: { configurado: boolean; endereco: string | null; motivo: string | null };
  envio_disponivel: boolean;
  whatsapp: { texto: string; link_sem_numero: string };
  email: { assunto: string; mensagem: string };
  industria_nome: string;
  /** Raspa R2: o cliente e o e-mail sugerido para a «cópia ao cliente» (`cli_email`, senão `cli_emailnfe`); `null` = sem e-mail */
  cliente?: { nome: string; email: string | null };
  /** o histórico NÃO foi lido (falha de infraestrutura): a tela não diz «sem registro» e desliga os três caminhos */
  historico_indisponivel?: boolean;
  envios: EnvioDoHistorico[];
}

/** `GET …/documento`: conferência, formato, avisos (do documento E do envio) e o preparo do diálogo. */
export interface DocumentoParaEnvio {
  conferencia: string;
  versao: number;
  gerado_em: string;
  formato: { preset: string; nome: string; ajustado: boolean };
  avisos: { codigo: string; mensagem: string }[];
  envio: PreparoDoEnvio;
}

export interface EnvioFeito {
  id: string;
  estado: "enviando" | "aceito" | "recusado" | "incerto" | "registrado";
  para: string[];
  conferencia: string;
  /** só em envio aceito: quem recebeu e quem foi recusado */
  entregues?: string[];
  recusados?: string[];
  destinatarios_nao_conferidos?: true;
  erro: { codigo: string; texto: string } | null;
  desfecho_em: string | null;
  simulado?: boolean;
  modo?: string;
  replay?: true;
}

/** Raspa R2: o desfecho da cópia ao cliente (e-mail SEPARADO, só depois de a indústria aceitar). `nao_enviada` = nem tentou. */
export interface CopiaAoCliente {
  estado: "aceito" | "recusado" | "incerto" | "nao_enviada";
  para: string;
  envio_id?: string;
  codigo?: string;
  texto?: string;
  simulado?: boolean;
  replay?: true;
}

export interface ResultadoDoEnvio {
  envio: EnvioFeito;
  pedido?: PedidoGravado;
  simulado?: boolean;
  avisos?: { codigo: string; mensagem: string }[];
  /** Raspa R2: presente só quando o REP pediu a cópia ao cliente */
  copia_cliente?: CopiaAoCliente;
}

export async function lerDocumento(pedido: string, industria: number): Promise<DocumentoParaEnvio> {
  return unwrap(await api.get(rota(pedido, industria, "documento")));
}

/** Erro de baixar/abrir o PDF: a mensagem JÁ é a do servidor (extraída do blob de erro), nunca «Request failed…». */
export class ErroDoPdf extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroDoPdf";
  }
}

export interface PdfBaixado {
  blob: Blob;
  /** o `X-Conferencia` do PDF que veio (o código impresso no rodapé); `null` se o cabeçalho não veio */
  conferencia: string | null;
  /** `Pedido-<N>-<indústria>.pdf` (do `Content-Disposition` do servidor: sem acento nem espaço) */
  nome: string;
}

/** `GET …/envio-resumo`: o resumo LEVE da linha «Envio à indústria» (sem montar documento nem PDF). */
export interface ResumoDoEnvio {
  ultimo: {
    quando: string;
    por: string;
    canal: string;
    estado: string;
    para: string[];
    recusados: string[];
    simulado: boolean;
    nao_conferidos: boolean;
  } | null;
  industria_nome: string;
  industria_sem_email: boolean;
}
export async function lerResumoDoEnvio(
  pedido: string,
  industria: number,
  signal?: AbortSignal,
): Promise<ResumoDoEnvio> {
  return unwrap(await api.get(rota(pedido, industria, "envio-resumo"), { signal }));
}

/** O PDF do pedido GRAVADO, com o cabeçalho de autenticação (blob): NUNCA token na URL. */
export async function baixarPdfDoPedido(pedido: string, industria: number): Promise<PdfBaixado> {
  try {
    const r = await api.get<Blob>(rota(pedido, industria, "documento.pdf"), {
      responseType: "blob",
    });
    const cab = (k: string): string =>
      String((r.headers as Record<string, unknown> | undefined)?.[k] ?? "");
    const conf = cab("x-conferencia").trim().toUpperCase();
    const nome = /filename="([^"]+)"/.exec(cab("content-disposition"))?.[1];
    return {
      blob: new Blob([r.data], { type: "application/pdf" }),
      conferencia: /^[0-9A-F]{8}$/.test(conf) ? conf : null,
      nome: nome && /^[A-Za-z0-9._-]+$/.test(nome) ? nome : `Pedido-${pedido}.pdf`,
    };
  } catch (e) {
    throw new ErroDoPdf(await mensagemDoErroDoPdf(e));
  }
}

export interface CorpoEmailEnvio {
  para: string[];
  copia_para_mim: boolean;
  assunto: string;
  mensagem: string;
  conferencia: string;
  /** Raspa R2: «Enviar cópia ao cliente» (DESLIGADA por padrão): outro e-mail, só depois do aceite da indústria */
  copia_cliente?: boolean;
  /** Raspa R2: o e-mail do cliente SÓ para este envio (editado na tela); ausente = o do cadastro */
  copia_cliente_para?: string;
}

/** E-mail pelo SERVIDOR. `chave` = Idempotency-Key da intenção; `versao` = If-Match. O desfecho (aceito/recusado/incerto) vem no corpo (200). */
export async function enviarPorEmail(
  pedido: string,
  industria: number,
  versao: number,
  corpo: CorpoEmailEnvio,
  chave: string,
): Promise<ResultadoDoEnvio> {
  return unwrap(
    await api.post(rota(pedido, industria, "envios"), corpo, {
      headers: { ...ifMatch(versao), "Idempotency-Key": chave },
    }),
  );
}

/** «Confirmei: saiu» (`saiu: true`) ou «Não saiu» (`saiu: false`) de um envio `incerto`. */
export async function confirmarEnvioIncerto(
  pedido: string,
  industria: number,
  envioId: string,
  versao: number,
  corpo: { saiu: boolean; confirmoVersaoAnterior?: boolean },
): Promise<ResultadoDoEnvio> {
  return unwrap(
    await api.post(
      rota(pedido, industria, `envios/${encodeURIComponent(envioId)}/confirmar`),
      corpo,
      {
        headers: ifMatch(versao),
      },
    ),
  );
}

/** Registra o que o REP mandou POR FORA (WhatsApp, portal, telefone, e-mail por fora): a rota nova, com a fotografia e a conferência. */
export async function registrarEnvioPorFora(
  pedido: string,
  industria: number,
  versao: number,
  envio: {
    canal: CanalTransmissao;
    destinatarios?: string[];
    observacao?: string;
    conferencia?: string;
  },
): Promise<ResultadoDoEnvio> {
  return unwrap(
    await api.post(
      rota(pedido, industria, "envios/registrar"),
      {
        canal: envio.canal,
        ...(envio.destinatarios?.length ? { destinatarios: envio.destinatarios } : {}),
        ...(envio.observacao ? { observacao: envio.observacao } : {}),
        ...(envio.conferencia ? { conferencia: envio.conferencia } : {}),
      },
      { headers: ifMatch(versao) },
    ),
  );
}

/** Parâmetros: testa a conexão com a configuração GRAVADA do usuário (não envia mensagem). */
export interface ResultadoDoTeste {
  ok: boolean;
  codigo?: string;
  texto?: string;
  modo: string;
  simulado?: boolean;
  /** `false` = conectou mas a senha NÃO foi conferida (o servidor não anunciou AUTH) */
  autenticou?: boolean;
}
export async function testarEmailDoUsuario(): Promise<ResultadoDoTeste> {
  return unwrap(await api.post("/parametros/email/testar", {}));
}

/** UUID para a `Idempotency-Key` (RN-55). */
export function novaChaveDeEnvio(): string {
  return crypto.randomUUID();
}
