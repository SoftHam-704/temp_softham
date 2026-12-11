/**
 * ADAPTADOR PURO do «Fechamento do mês» (F9b-ligação, 28/11/2026): `data.plano` de `GET /fechamento` (o plano que a F9a
 * monta no servidor, `backend/src/modules/fechamento/fechamento.plano.ts`) → `DocumentoDoFechamento`
 * (`lib/fechamentoDocumento.ts`, o que a casca `components/mdi/fech/` sabe mostrar).
 *
 * SÓ TROCA NOME E FORMA. Nenhum número nasce aqui: valores, frases, rótulos, a ordem das linhas e o recorte do REP vêm
 * do servidor. O que o adaptador faz é mecânico — renomear campo, embrulhar frase em trecho, achar a seção de uma âncora.
 * F9c (29/11/2026): as três decisões de apresentação da ligação (⚑) saíram da tela e foram para o SERVIDOR:
 *   - o SINAL de cada cartão vem pronto (`cartoes[].sinal`, a régua do plano de 24/11 em `sinalDoCartao`) — a tela só pinta;
 *   - a ação vem com o TÍTULO em negrito (`acoes[].titulo`) separado do resto (`texto`), como no HTML;
 *   - o celular do WhatsApp vem (`cliente.celular` = `cli_fone3`, sem cair no fone1, só da carteira): o ícone aparece
 *     quando ele é um número válido.
 * Teste: `fechamentoAdaptador.test.ts`.
 */
import type {
  AcaoDoDia,
  CabecaDaLista,
  CartaoDoRetrato,
  ClienteRef,
  ContatoRef,
  DestinoNoDocumento,
  DocumentoDoFechamento,
  FormatoDoValor,
  LinhaPorIndustria,
  MotivoDaAcao,
  ProdutoParaOferecer,
  SecaoDoDocumento,
  SinalDoFechamento,
  Trecho,
  VendedorRef,
} from "./fechamentoDocumento";

/* ── O plano como o servidor entrega (espelho de `fechamento.plano.ts`; só o que a tela lê) ──────────────────────── */

export interface ClienteDoPlano {
  id: number;
  nome: string;
  /** `cli_fone1` (Ligar) */
  telefone: string | null;
  /** F9c: `cli_fone3` (WhatsApp, sem cair no fone1); ausente numa resposta antiga */
  celular?: string | null;
}
export interface GrupoDoPlano {
  tipo: "rede" | "cliente";
  chave: string;
  nome: string;
  lojas: number;
}
export interface VendedorDoPlano {
  chave: string;
  id: number | null;
  nome: string;
  semDono: boolean;
}
type IndustriaDoPlano = { id: number; nome: string };

export type IdDaListaDoPlano =
  | "converter"
  | "fieis"
  | "industria_que_faltou"
  | "recompra"
  | "industrias_abaixo"
  | "ampliar"
  | "prioridades";

export interface AcaoDoPlano {
  ordem: number;
  id: string;
  /** F9c: o trecho em negrito (ausente numa resposta antiga: a frase inteira vai em `texto`) */
  titulo?: string;
  texto: string;
  valor: number;
  referencias: Array<{ lista: IdDaListaDoPlano; chave: string }>;
}
export interface CartaoDoPlano {
  id: CartaoDoRetrato["id"];
  titulo: string;
  valor: number | null;
  destaque: string;
  detalhe: string;
  /** F9c: a cor do cartão, decidida no servidor (ausente numa resposta antiga = neutro) */
  sinal?: SinalDoFechamento;
}
export interface ListaDoPlano<T> {
  id: IdDaListaDoPlano;
  titulo: string;
  descricao: string;
  colunas: string[];
  linhas: T[];
}
export interface LinhaConverterDoPlano {
  chave: string;
  situacao: string;
  rotuloSituacao: string;
  pedido: string;
  data: string;
  dias: number;
  cliente: ClienteDoPlano;
  grupo: GrupoDoPlano;
  industria: IndustriaDoPlano;
  itens: number | null;
  valor: number;
  emJogo: number;
  ultimaCompra: string | null;
  vendedor?: VendedorDoPlano;
  aviso: string | null;
}
export interface LinhaFielDoPlano {
  chave: string;
  grupo: GrupoDoPlano;
  cliente: ClienteDoPlano;
  mesesComCompra: number;
  meses: number;
  mediaMensal: number;
  emJogo: number;
  ultimaCompra: string | null;
  diasParado: number | null;
  industriasHabituais: IndustriaDoPlano[];
  vendedor?: VendedorDoPlano;
}
export interface LinhaFaltouDoPlano {
  chave: string;
  grupo: GrupoDoPlano;
  industria: IndustriaDoPlano;
  lojasCompradoras: number;
  mesesComCompra: number;
  mediaMensal: number;
  emJogo: number;
  ultimaCompra: string | null;
  comprouOutraIndustriaNoMes: boolean;
  vendedor?: VendedorDoPlano;
}
export interface LojaQueFaltouDoPlano {
  chave: string;
  cliente: ClienteDoPlano;
  rede: string | null;
  industria: IndustriaDoPlano;
  mesesComCompra: number;
  mediaMensal: number;
  ultimaCompra: string | null;
  comprouOutraIndustriaNoMes: boolean;
  vendedor?: VendedorDoPlano;
}
export interface LinhaRecompraDoPlano {
  chave: string;
  tipo: "loja" | "rede";
  grupo: GrupoDoPlano;
  cliente: ClienteDoPlano;
  ritmoDias: number;
  ultimaCompra: string;
  vence: string;
  situacao: "vence" | "venceu" | "atrasada";
  rotuloSituacao: string;
  diasParado: number;
  compraMedia: number | null;
  emJogo: number;
  industriasPrincipais: IndustriaDoPlano[];
  vendedor?: VendedorDoPlano;
}
export interface LinhaIndustriaAbaixoDoPlano {
  id: number;
  nome: string;
  meta: number;
  vendido: number;
  projecao: number | null;
  falta: number;
  cotacoesAbertas: number;
  clientes: number;
  emJogo: number;
  metaForaDaCurva: boolean;
}
export interface ParAbaixoDoPlano {
  chave: string;
  industria: IndustriaDoPlano;
  grupo: GrupoDoPlano;
  cliente: ClienteDoPlano;
  vezes: number;
  meses: number;
  emJogo: number;
  ultimaCompra: string | null;
  metaForaDaCurva: boolean;
  vendedor: VendedorDoPlano;
}
export interface AlvoDoAmpliarDoPlano {
  prioridade: number;
  chave: string;
  grupo: GrupoDoPlano;
  cliente: ClienteDoPlano;
  industria: IndustriaDoPlano;
  vendedor?: VendedorDoPlano;
  produtos: Array<{
    codigo: string;
    nome: string | null;
    clientes: number;
    base: number;
    percentual: number;
    selo: "POPULAR" | "EM ALTA" | "NICHO";
  }> | null;
  vazio: string | null;
}
export interface LinhaDePrioridadeDoPlano {
  prioridade: number;
  chave: string;
  grupo: GrupoDoPlano;
  cliente: ClienteDoPlano;
  vendedor?: VendedorDoPlano;
  motivos: string[];
  porQue: string[];
  oQueOferecer: string[];
  emJogo: number;
  costumaVirar: number | null;
  ultimaCompra: string | null;
  telefone: string | null;
}
export interface LinhaIndustriaDoPlano {
  id: number;
  nome: string;
  ativa: boolean;
  vendido: number;
  vendidoNoPonto: number;
  anterior: number;
  anoAnterior: number;
  variacaoPct: number | null;
  variacao: number;
  clientes: number;
  clientesAnterior: number;
  projecao: number | null;
  meta?: number;
  pctDaMeta?: number | null;
  faltaParaMeta?: number;
}
export interface LinhaVendedorDoPlano {
  chave: string;
  id: number | null;
  nome: string;
  semDono: boolean;
  clientesAtivos: number;
  vendido: number;
  anterior: number;
  variacaoPct: number | null;
  anoAnterior: number;
  mediaMensal: number;
  emJogo: number;
  clientes: number;
}
export interface AcoesDoVendedorDoPlano extends LinhaVendedorDoPlano {
  titulo: string;
  subtitulo: string;
  acoes: LinhaDePrioridadeDoPlano[];
}

export interface PlanoDoFechamento {
  versao: 1;
  cabecalho: { titulo: string; subtitulo: string };
  momento: { tipo: string; rotulo: string; titulo: string; texto: string };
  retrato: { cartoes: CartaoDoPlano[]; diz: string };
  acoes: AcaoDoPlano[];
  quantoVale: {
    tabela: Array<{ id: string; rotulo: string; valor: number | null; detalhe: string }>;
    leitura: string;
  };
  porIndustria: { linhas: LinhaIndustriaDoPlano[]; nota: string };
  /** SÓ gestor. */
  porVendedor?: { linhas: LinhaVendedorDoPlano[]; nota: string };
  listas: {
    converter: ListaDoPlano<LinhaConverterDoPlano>;
    fieis: ListaDoPlano<LinhaFielDoPlano>;
    industriaQueFaltou: ListaDoPlano<LinhaFaltouDoPlano> & { porLoja: LojaQueFaltouDoPlano[] };
    recompra: ListaDoPlano<LinhaRecompraDoPlano>;
    /** SÓ gestor. */
    industriasAbaixo?: ListaDoPlano<LinhaIndustriaAbaixoDoPlano> & { pares: ParAbaixoDoPlano[] };
    ampliar: ListaDoPlano<AlvoDoAmpliarDoPlano>;
  };
  prioridades: ListaDoPlano<LinhaDePrioridadeDoPlano>;
  /** SÓ gestor. */
  acoesPorVendedor?: { texto: string; vendedores: AcoesDoVendedorDoPlano[] };
  limites: string[];
}

/** `GET /fechamento/planilha` (F9a): uma aba por lista, as colunas do plano de 24/11; `null` antes do dia 15. */
export type CelulaDaPlanilha = string | number | null;
export interface PlanilhaDoFechamento {
  arquivo: string;
  abas: Array<{ nome: string; colunas: string[]; linhas: CelulaDaPlanilha[][] }>;
}

/* ── Peças ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Contexto que não está DENTRO do plano mas vem na mesma resposta (escopo, meta.geradoEm, a régua de meses da fila). */
export interface ContextoDoPlano {
  escopo: "gestor" | "rep" | "sem_carteira";
  geradoEm: string;
  /** os meses do costume (`fila.regra.meses`) — o «de 6» da coluna «Meses c/ compra» por loja */
  mesesDoCostume: number;
}

/** A seção do documento de cada lista do servidor. «prioridades» = a fila única (aba «Visão geral»). */
export const SECAO_DA_LISTA: Record<IdDaListaDoPlano, SecaoDoDocumento> = {
  converter: "l1",
  fieis: "l2",
  industria_que_faltou: "l2b",
  recompra: "l3",
  industrias_abaixo: "l4",
  ampliar: "l5",
  prioridades: "geral",
};

const NUMERO_DA_LISTA: Record<string, string> = {
  converter: "1",
  fieis: "2",
  industria_que_faltou: "2b",
  recompra: "3",
  industrias_abaixo: "4",
  ampliar: "5",
};

const FORMATO_DO_CARTAO: Record<CartaoDoRetrato["id"], FormatoDoValor> = {
  vendido: "moeda_curta",
  mes_anterior: "variacao",
  ano_anterior: "variacao",
  meta: "moeda_curta",
  projecao: "moeda_curta",
};

/** ⚑ O vocabulário do «Por quê» do servidor (`MOTIVO_NO_PLANO`) → o motivo da casca (só decide o TOM do selo). */
const MOTIVO_DO_ROTULO: Record<string, MotivoDaAcao> = {
  "Pedido do portal": "converter",
  Converter: "converter",
  "Fiel parado": "fiel",
  "Indústria que faltou": "faltou",
  Recompra: "recompra",
  "Meta da indústria": "meta",
};

const SELO_DO_PRODUTO: Record<string, ProdutoParaOferecer["selo"]> = {
  POPULAR: "popular",
  "EM ALTA": "em_alta",
  NICHO: "nicho",
};

/** O vendedor de uma linha do REP (a chave nem vem): a coluna não aparece para ele. */
const SEM_VENDEDOR: VendedorRef = { id: null, nome: "" };

const trechos = (t: string | null | undefined): Trecho[] => (t ? [{ texto: t }] : []);

const cliente = (c: ClienteDoPlano, grupo?: GrupoDoPlano | null): ClienteRef => ({
  codigo: c.id,
  nome: c.nome,
  rede: grupo && grupo.tipo === "rede" ? grupo.nome : null,
});

/** Ligar = `cli_fone1`; WhatsApp = `cli_fone3` (F9c) — cada botão o seu campo, sem cair um no outro. */
const contato = (c: ClienteDoPlano): ContatoRef => ({
  telefone: c.telefone,
  whatsapp: c.celular ?? null,
});

const vendedor = (v: VendedorDoPlano | undefined): VendedorRef =>
  v ? { id: v.id, nome: v.nome } : SEM_VENDEDOR;

const nomes = (xs: IndustriaDoPlano[]) => xs.map((i) => i.nome);

/** «1. Converter — …» → número «1» + título «Converter — …» (o número da lista vem no título do servidor). */
function cabeca(l: ListaDoPlano<unknown>): CabecaDaLista {
  const m = /^(\d+b?)\.\s+(.*)$/s.exec(l.titulo);
  return {
    numero: m ? m[1] : (NUMERO_DA_LISTA[l.id] ?? ""),
    titulo: m ? m[2] : l.titulo,
    nota: trechos(l.descricao),
    recorte: null,
  };
}

/**
 * Para onde a ação leva: a lista da 1ª referência e as chaves das referências dessa lista. Duas exceções, pelo id que o
 * servidor deu à ação: «por_vendedor» aponta vendedores (vai à seção «Por vendedor», só gestor) e «sua_lista» (REP)
 * não traz referência e abre a fila inteira. Sem referência e sem essas, a ação não tem «Abrir».
 */
export function destinoDaAcao(a: AcaoDoPlano, gestor: boolean): DestinoNoDocumento | null {
  if (a.id === "por_vendedor")
    return gestor ? { secao: "vend", chaves: a.referencias.map((r) => r.chave) } : null;
  const primeira = a.referencias[0];
  if (!primeira) return a.id === "sua_lista" ? { secao: "geral", chaves: [] } : null;
  const secao = SECAO_DA_LISTA[primeira.lista];
  if (!secao || (secao === "l4" && !gestor)) return null;
  return {
    secao,
    chaves: a.referencias.filter((r) => r.lista === primeira.lista).map((r) => r.chave),
  };
}

/* ── O documento ────────────────────────────────────────────────────────────────────────────────────────────────── */

export function documentoDoPlano(p: PlanoDoFechamento, x: ContextoDoPlano): DocumentoDoFechamento {
  const gestor = x.escopo === "gestor";
  const L = p.listas;
  const loja = new Map(L.industriaQueFaltou.porLoja.map((y) => [y.chave, y.cliente]));

  const acoes: AcaoDoDia[] = p.acoes.map((a) => {
    const destino = destinoDaAcao(a, gestor);
    return {
      titulo: a.titulo ?? "",
      texto: a.texto,
      valor: a.valor,
      lista: destino?.secao ?? null,
      destino,
    };
  });

  const porIndustria = p.porIndustria.linhas.map((l): LinhaPorIndustria => {
    const linha: LinhaPorIndustria = {
      industria: { id: l.id, nome: l.nome },
      vendido: l.vendido,
      mesAnterior: l.anterior,
      anoAnterior: l.anoAnterior,
      variacaoPct: l.variacaoPct,
      projecao: l.projecao,
      clientes: { atual: l.clientes, anterior: l.clientesAnterior },
    };
    /* a meta só existe quando o servidor a mandou (para o REP as chaves nem vêm, D-PF-03) */
    if (gestor && "meta" in l) {
      linha.meta = l.meta ?? null;
      linha.pctMeta = l.pctDaMeta ?? null;
      linha.falta = l.faltaParaMeta ?? null;
    }
    return linha;
  });

  const abaixo = gestor ? L.industriasAbaixo : undefined;

  return {
    cabecalho: {
      titulo: p.cabecalho.titulo,
      empresa: null,
      subtitulo: p.cabecalho.subtitulo,
      geradoEm: x.geradoEm,
      escopo: x.escopo,
    },
    retrato: {
      cartoes: p.retrato.cartoes.map((c) => ({
        id: c.id,
        rotulo: c.titulo,
        valor: { n: c.valor, formato: FORMATO_DO_CARTAO[c.id] ?? "inteiro" },
        destaque: c.destaque,
        detalhe: c.detalhe,
        /* F9c: a cor é do servidor (a tela não decide se -12% é ruim) */
        sinal: c.sinal ?? "neutro",
      })),
      leitura: trechos(p.retrato.diz),
      tituloDasAcoes: p.momento.titulo,
      acoes,
    },
    quantoVale: {
      linhas: p.quantoVale.tabela.map((l) => ({
        id: l.id,
        rotulo: l.rotulo,
        valor: l.valor,
        destaque: l.id === "em_jogo" || l.id === "costuma_virar",
        nota: l.detalhe,
      })),
      /* a casca já escreve o lide «Leitura honesta:» em negrito; a frase do servidor começa por ele */
      leitura: trechos(p.quantoVale.leitura.replace(/^Leitura honesta:\s*/, "")),
    },
    porIndustria: {
      periodos: {
        atual: "Vendido no mês",
        mesAnterior: "Mês anterior",
        anoAnterior: "Ano anterior",
      },
      linhas: porIndustria,
      nota: p.porIndustria.nota || null,
    },
    porVendedor:
      gestor && p.porVendedor
        ? {
            periodos: {
              atual: "Vendido no mês",
              mesAnterior: "Mês anterior",
              anoAnterior: "Ano anterior",
              media: `Média de ${x.mesesDoCostume} meses`,
            },
            linhas: p.porVendedor.linhas.map((v) => ({
              vendedor: { id: v.id, nome: v.nome },
              clientesAtivos: v.clientesAtivos,
              vendido: v.vendido,
              mesAnterior: v.anterior,
              variacaoPct: v.variacaoPct,
              anoAnterior: v.anoAnterior,
              mediaMensal: v.mediaMensal,
              emJogo: v.emJogo,
              clientesParaProcurar: v.clientes,
            })),
            nota: p.porVendedor.nota || null,
          }
        : null,
    listas: {
      converter: {
        ...cabeca(L.converter),
        linhas: L.converter.linhas.map((c) => ({
          chave: c.chave,
          situacao: {
            codigo:
              c.rotuloSituacao === "portal" ? "J" : c.rotuloSituacao === "CONFIRMADA" ? "A" : "C",
            rotulo: c.rotuloSituacao,
          },
          numero: c.pedido,
          data: c.data,
          cliente: cliente(c.cliente, c.grupo),
          industria: c.industria,
          itens: c.itens,
          valor: c.valor,
          ultimaCompra: c.ultimaCompra,
          vendedor: vendedor(c.vendedor),
          contato: contato(c.cliente),
          aviso: c.aviso,
        })),
      },
      fieis: {
        ...cabeca(L.fieis),
        linhas: L.fieis.linhas.map((f) => ({
          chave: f.chave,
          cliente: cliente(f.cliente, f.grupo),
          mesesComCompra: f.mesesComCompra,
          mesesOlhados: f.meses,
          mediaMensal: f.mediaMensal,
          ultimaCompra: f.ultimaCompra,
          diasParado: f.diasParado,
          industriasHabituais: nomes(f.industriasHabituais),
          vendedor: vendedor(f.vendedor),
          contato: contato(f.cliente),
        })),
      },
      faltou: {
        ...cabeca(L.industriaQueFaltou),
        porRede: L.industriaQueFaltou.linhas.map((y) => {
          const c = y.grupo.tipo === "cliente" ? loja.get(y.chave) : undefined;
          return {
            chave: y.chave,
            grupo: {
              tipo: y.grupo.tipo,
              nome: y.grupo.nome,
              cliente: c ? { codigo: c.id, nome: y.grupo.nome } : null,
            },
            industria: y.industria,
            lojas: y.lojasCompradoras,
            mediaMensal: y.mediaMensal,
            ultimaCompra: y.ultimaCompra,
            vendedor: vendedor(y.vendedor),
          };
        }),
        porLoja: L.industriaQueFaltou.porLoja.map((y) => ({
          chave: y.chave,
          cliente: cliente(y.cliente),
          rede: y.rede,
          industria: y.industria,
          mesesComCompra: y.mesesComCompra,
          mesesOlhados: x.mesesDoCostume,
          mediaMensal: y.mediaMensal,
          ultimaCompra: y.ultimaCompra,
          vendedor: vendedor(y.vendedor),
          contato: contato(y.cliente),
        })),
      },
      recompra: {
        ...cabeca(L.recompra),
        linhas: L.recompra.linhas.map((r) => {
          /* o selo leva o rótulo curto; a régua entre parênteses («atrasada (1,5–3× o ritmo)») vai na dica */
          const corte = r.rotuloSituacao.indexOf(" (");
          return {
            chave: r.chave,
            cliente: cliente(r.cliente, r.grupo),
            ritmoDias: r.ritmoDias,
            ultimaCompra: r.ultimaCompra,
            deviaComprarEm: r.vence,
            situacao: {
              codigo: r.situacao,
              rotulo: corte > 0 ? r.rotuloSituacao.slice(0, corte) : r.rotuloSituacao,
              dica: corte > 0 ? r.rotuloSituacao : null,
            },
            compraMedia: r.compraMedia,
            industriasPrincipais: nomes(r.industriasPrincipais),
            vendedor: vendedor(r.vendedor),
            contato: contato(r.cliente),
          };
        }),
      },
      abaixoDaMeta: abaixo
        ? {
            ...cabeca(abaixo),
            industrias: abaixo.linhas.map((i) => ({
              industria: { id: i.id, nome: i.nome },
              meta: i.meta,
              vendido: i.vendido,
              projecao: i.projecao,
              falta: i.falta,
              cotacoesAbertas: i.cotacoesAbertas,
              clientesDeUltimaSemana: i.clientes,
              emJogo: i.emJogo,
              foraDaCurva: i.metaForaDaCurva,
            })),
            clientes: abaixo.pares.map((y) => ({
              chave: y.chave,
              industria: y.industria,
              cliente: cliente(y.cliente, y.grupo),
              vezes: y.vezes,
              mesesOlhados: y.meses,
              mediaPorVez: y.emJogo,
              ultimaCompraDaIndustria: y.ultimaCompra,
              vendedor: vendedor(y.vendedor),
              contato: contato(y.cliente),
            })),
          }
        : null,
      ampliar: {
        ...cabeca(L.ampliar),
        linhas: L.ampliar.linhas.map((a) => ({
          chave: a.chave,
          cliente: cliente(a.cliente, a.grupo),
          industria: a.industria,
          vendedor: vendedor(a.vendedor),
          produtos: (a.produtos ?? []).map((q) => ({
            codigo: q.codigo,
            nome: q.nome,
            clientes: q.clientes,
            deClientes: q.base,
            selo: SELO_DO_PRODUTO[q.selo] ?? null,
            percentual: q.percentual,
          })),
          vazio: a.vazio,
        })),
      },
    },
    acoesPorVendedor:
      gestor && p.acoesPorVendedor
        ? {
            nota: trechos(p.acoesPorVendedor.texto),
            blocos: p.acoesPorVendedor.vendedores.map((v) => ({
              chave: v.chave,
              titulo: v.titulo,
              vendedor: { id: v.id, nome: v.nome },
              emJogo: v.emJogo,
              clientes: v.clientes,
              resumo: v.subtitulo,
              acoes: v.acoes.map((a, i) => ({
                ordem: i + 1,
                cliente: cliente(a.cliente, a.grupo),
                motivos: a.porQue.map((r) => ({ id: MOTIVO_DO_ROTULO[r] ?? "outro", rotulo: r })),
                oferecer: a.oQueOferecer,
                emJogo: a.emJogo,
                contato: contato(a.cliente),
              })),
            })),
          }
        : { nota: [], blocos: [] },
    naoMedido: p.limites.map((t) => trechos(t)),
  };
}
