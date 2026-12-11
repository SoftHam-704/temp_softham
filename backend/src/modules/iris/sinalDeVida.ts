/**
 * Sinal de vida do chat da IRIS (F1 do harness; contrato em `war-games/harness-iris/specs/conversas_v1_PROPOSTA.md` §2).
 * Funções PURAS: o `chat.controller` só liga os eventos (`ping`, `atividade`) e o campo `desfecho` do `done`.
 * Nada aqui guarda texto, conversa ou valor — só decide a frase da atividade e classifica como o turno terminou.
 */

/** Desfecho do turno: separa "terminou" de "respondeu". */
export type Desfecho =
  | "respondeu_com_dados"
  | "respondeu_sem_consulta"
  | "limitacao"
  | "falhou"
  | "interrompido";

/** Intervalo do `ping` (ms): abaixo dos cortes comuns de proxy ocioso. */
export const INTERVALO_PING_MS = 15_000;

/** Interruptor da fase: `IRIS_SINAL_DE_VIDA=off` desliga TUDO (ping, atividade e `desfecho`). Ausente = ligado. */
export function sinalDeVidaLigado(): boolean {
  return (process.env.IRIS_SINAL_DE_VIDA ?? "").trim().toLowerCase() !== "off";
}

/* Frases para o representante, em VENDAS (nunca "comissão"). O nome técnico NUNCA aparece. */
const ROTULOS: Record<string, string> = {
  minha_carteira: "Consultando a sua carteira de clientes",
  meus_pedidos: "Consultando os seus pedidos",
  minhas_vendas: "Consultando as vendas",
  minha_meta: "Consultando a meta",
  panorama_vendas: "Montando o panorama das vendas",
  clientes_nunca_compraram: "Buscando clientes que nunca compraram",
  clientes_que_sumiram: "Buscando clientes que deixaram de comprar",
  clientes_ocultos_estatisticas: "Conferindo clientes fora das estatísticas",
  itens_ineditos: "Buscando produtos que ainda não foram vendidos",
  consultar_vendas_periodo: "Consultando as vendas do período",
  comparar_anos: "Comparando as vendas entre os anos",
  consultar_vendas_cruzado: "Cruzando as vendas",
  curva_abc: "Montando a curva ABC",
  curva_abc_cruzada: "Cruzando a curva ABC",
  ranking_clientes: "Montando o ranking de clientes",
  consultar_itens_periodo: "Consultando os itens vendidos no período",
  consultar_pedidos: "Consultando os pedidos",
  consultar_pedidos_por_item: "Buscando pedidos por produto",
  agrupar_clientes_rede: "Agrupando clientes da mesma rede",
  ultimo_preco: "Conferindo o último preço praticado",
  meta_da_industria: "Conferindo a meta da indústria",
  catalogo: "Consultando o catálogo",
  clientes_em_risco: "Buscando clientes em risco",
  fechamento_do_mes: "Montando o fechamento do mês",
  prontidao_dos_cadastros: "Conferindo a situação dos cadastros",
  inativar_sem_movimento: "Preparando a inativação de itens sem movimento",
  cadastrar_cadastro: "Preparando o cadastro",
  atualizar_descontos: "Preparando a atualização de descontos",
  remover_itens: "Preparando a alteração de itens",
  mesclar_itens: "Preparando a união de itens",
  registrar_lacuna: "Anotando o que ainda não consigo responder",
  pedidos_a_transmitir: "Conferindo pedidos a transmitir",
  historico_de_envios: "Consultando o histórico de envios",
  envios_pendentes_de_decisao: "Conferindo envios aguardando decisão",
  explicar_preco_item: "Conferindo como o preço do item foi formado",
  preparar_rascunho_pedido: "Preparando o rascunho do pedido",
  consultar_dados_livre: "Consultando seus dados",
};

const ROTULO_PADRAO = "Consultando seus dados";

/** Frase PT-BR da atividade; nunca devolve o nome técnico da ferramenta. */
export function rotuloDaFerramenta(nome: string): string {
  return Object.prototype.hasOwnProperty.call(ROTULOS, nome)
    ? ROTULOS[nome]!
    : ROTULO_PADRAO;
}

/** Nomes com rótulo próprio (para o teste cobrir o registro). */
export const FERRAMENTAS_COM_ROTULO = Object.keys(ROTULOS);

/**
 * `vazio` — REGRA CONSERVADORA (só é vazio quando é evidente):
 *  - `null`/`undefined`, ou array de 0 itens;
 *  - objeto que tem ao menos uma das listas conhecidas (`CHAVES_DE_LISTA`) e TODAS as que tem estão em 0 itens.
 * Fora disso NÃO é vazio — objeto sem lista conhecida, lista com itens, total numérico, texto. Ficam de fora (não
 * detectados): payload só com totais zerados, lista com nome fora da relação, e vazio aninhado (ex.: `grupos` cheio de
 * linhas zeradas). Errar para "tem dado" é o lado menos pior: o desfecho só afirma `respondeu_com_dados` quando há
 * algo, e a medição de qualidade não é inflada por uma lista que apenas veio estranha.
 */
const CHAVES_DE_LISTA = [
  "grupos",
  "linhas",
  "itens",
  "clientes",
  "pedidos",
  "rows",
  "resultados",
  "produtos",
  "industrias",
  "serie_mensal",
  "items",
  "registros",
];

export function payloadVazio(dados: unknown): boolean {
  if (dados === null || dados === undefined) return true;
  if (Array.isArray(dados)) return dados.length === 0;
  if (typeof dados !== "object") return false;
  const o = dados as Record<string, unknown>;
  const listas = CHAVES_DE_LISTA.filter((k) => Array.isArray(o[k]));
  if (listas.length === 0) return false;
  return listas.every((k) => (o[k] as unknown[]).length === 0);
}

export interface FatosDoTurno {
  cancelado: boolean;
  desconectado: boolean;
  erro: boolean;
  saidaAntecipada?: "sem_tenant" | "sem_escopo" | "orcamento" | null;
  /** Uma entrada por ferramenta que terminou (`tool_result`). */
  ferramentas: Array<{ ok: boolean; vazio: boolean }>;
  houveTexto: boolean;
}

/**
 * Precedência (da mais forte): cancelado/desconectado → erro → saída antecipada → (sem ferramenta: texto ⇒
 * `respondeu_sem_consulta`) → ferramenta `ok` e não vazia ⇒ `respondeu_com_dados` → ferramentas só falhas/vazias ⇒
 * `limitacao` → sem texto e sem ferramenta ⇒ `falhou`. A guarda que troca o texto NÃO entra: só vai para o log.
 */
export function calcularDesfecho(f: FatosDoTurno): Desfecho {
  if (f.cancelado || f.desconectado) return "interrompido";
  if (f.erro) return "falhou";
  if (f.saidaAntecipada) return "limitacao";
  if (f.ferramentas.length === 0)
    return f.houveTexto ? "respondeu_sem_consulta" : "falhou";
  if (f.ferramentas.some((t) => t.ok && !t.vazio)) return "respondeu_com_dados";
  return "limitacao";
}
