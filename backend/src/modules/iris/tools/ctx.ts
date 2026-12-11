/**
 * Contexto de escopo compartilhado por TODAS as tools da IRIS-de-chat (F3
 * `consultar_dados_livre` + F4 as 6 tools nomeadas). Resolvido pelo CHAMADOR (o
 * loop `/iris/chat` da F5, via `resolveVendedorScope` — `shared/scope.ts`) e
 * passado pronto — nenhuma tool lê o JWT nem decide o vendedor sozinha
 * (confused-deputy protection: "de quem é a carteira" nunca vem do que o
 * modelo/usuário mandar no input da tool).
 *
 * Extraído na F4 (2ª ocorrência do mesmo shape + da mesma checagem de "sem
 * escopo" que já existia em `consultar-dados-livre.ts` — regra da casa é não
 * duplicar).
 */
import type { ColetorDePrevias } from "../previas/coletor";

export interface ToolContext {
  tenantSchema: string;
  vendedorId: number;
  /**
   * Request autenticada, mantida apenas para capabilities que reutilizam uma
   * fonte de negócio já existente e que resolve o escopo pelo JWT. Nunca é
   * serializada nem vem do input do modelo.
   */
  request?: import("express").Request;
  /**
   * A mesma sessão SEM o rebaixamento pessoal, presente só quando quem pergunta é gerente/administrador. Usada por
   * pergunta sobre uma indústria, que para o gestor olha a empresa toda (Hamilton, 04/12/2026). Nunca vem do modelo.
   */
  requestDaEmpresa?: import("express").Request;
  /**
   * O usuário é gerente/administrador, calculado pelo chamador a partir do JWT ORIGINAL (antes de `comoPessoal` /
   * `requestPessoal`, que não deixam o papel legível). Travas em tool leem ISTO, nunca `ctx.request.user.role`
   * (war game níveis-de-usuário, R1 #3). Ausente = não é gestor. Nunca vem do modelo.
   */
  ehGestor?: boolean;
  /**
   * Pode ver META (D-13, 04/12/2026), calculado pelo chamador com `podeVerMeta` sobre o request ORIGINAL. Ausente =
   * não vê (falha fechado). Nunca vem do modelo.
   */
  veMeta?: boolean;
  /**
   * `empresa_status.emp_carteira_por_vendedor` da empresa (D-33 (a), 07/12/2026), lido UMA vez por turno pelo leitor do
   * app (`db(req)`, request ORIGINAL — nunca pelo `iris_ro`) onde o contexto é montado. SÓ `false` explícito («todos
   * atendem todos») libera o recorte de carteira própria da D-16; ausente (leitura falhou) ou `true` = recorta (falha
   * fechada). Nunca vem do modelo.
   */
  carteiraPorVendedor?: boolean;
  /**
   * Gerente/administrador SEM vendedor vinculado (D-17, 04/12/2026): conversa sobre a EMPRESA. `vendedorId` vale
   * `SEM_CARTEIRA` e só as tools de `TOOLS_SEM_CARTEIRA` rodam; o resto responde que ele não tem carteira. Nunca vem
   * do modelo, e operador sem vínculo nunca recebe esta marca (continua recusado antes do contexto existir).
   */
  semCarteira?: boolean;
  /**
   * Superfície SEM histórico de prévia→confirmação (a ponte do
   * `/iris/environment`): nenhuma escrita pode ser confirmada por aqui, mesmo
   * com sessão. A prévia (leitura) segue permitida.
   */
  somenteLeitura?: boolean;
  /**
   * Identifica o TURNO do usuário (uma requisição de `/iris/chat`, uuid novo a cada mensagem do REP). Carimbado só
   * pelo `chat.controller`. A confirmação de escrita exige prévia emitida num turno ANTERIOR (F11 R-1,
   * `previaDeTurnoAnterior.ts`); sem `turnoId` ela é recusada (fail-closed).
   */
  turnoId?: string;
  /**
   * Confirmação por botão (D3/D6): presente só quando o interruptor liga alguma ferramenta E o cliente do chat
   * declarou que desenha o cartão. Com ele, a ferramenta ligada NUNCA grava pelo modelo. Nunca vem do modelo.
   */
  previas?: ColetorDePrevias;
  /**
   * F4.1 (D-49 a): a guarda do texto está ATIVA neste turno (`IRIS_GUARDA_TEXTO=true` + `blocos_v1` declarada). Só com
   * ela as ferramentas de série acrescentam `destaques` ao payload. Ausente = payload idêntico ao de antes. Nunca vem
   * do modelo.
   */
  destaquesDaSerie?: boolean;
}

export type ToolErrorResult = { erro: string; mensagem: string; dica: string };

/** `vendedorId` de quem não tem carteira. Nunca é um vendedor: o runner das views (`iris_ro`) recusa id <= 0. */
export const SEM_CARTEIRA = 0;

/**
 * As ÚNICAS tools que rodam para o gestor sem carteira (D-17). O padrão é recusar: tool nova nasce fora daqui, porque
 * as views `v_iris_*` filtram por vendedor e devolveriam zero com cara de resultado. Entrar na lista exige a tool ler
 * a empresa por `requestDaEmpresa` (ou não depender de carteira, como `registrar_lacuna`) e teste.
 */
export const TOOLS_SEM_CARTEIRA: ReadonlySet<string> = new Set([
  "clientes_em_risco",
  "prontidao_dos_cadastros",
  "registrar_lacuna",
]);

export function recusaSemCarteira(): ToolErrorResult {
  /* O motivo verdadeiro: esta consulta só sabe responder por um vendedor (inclusive catálogo, meta e as de escrita,
     que não são «de carteira»). NÃO sugerir vincular o gestor a um vendedor: é a alternativa recusada na D-17 e faria
     o risco voltar à carteira pessoal dele (revisão de 04/12/2026). */
  return {
    erro: "sem_carteira",
    mensagem:
      "A IRIS ainda não faz esta consulta para quem não tem vendedor vinculado: hoje ela só a responde por um vendedor.",
    dica:
      "Diga isso ao usuário com clareza: não é zero nem ausência de vendas, é um limite atual da IRIS (a tela do " +
      "sistema continua mostrando). Pela empresa você consegue ver os clientes em risco e o check-list dos cadastros. " +
      "Não chame registrar_lacuna por causa desta recusa.",
  };
}

/**
 * D-13: quem não pode ver meta recebe o porquê — nunca zero, nunca «não há meta cadastrada». O que se esconde é a
 * META (e o que sai dela: percentual, quanto falta). A venda da representação segue aberta pela decisão de 29/08;
 * por isso a dica não a apresenta como «venda do usuário» (revisão de 04/12/2026).
 */
export function recusaMeta(): ToolErrorResult {
  return {
    erro: "meta_so_gestor",
    mensagem:
      "A meta aparece só para quem enxerga a carteira inteira (a gerência).",
    dica:
      "Diga isso com clareza: não é falta de cadastro nem meta zero. Não informe meta, percentual atingido, quanto " +
      "falta nem estimativa deles. Se o usuário quiser vendas, use as ferramentas de vendas com o rótulo que elas " +
      "trazem. Não chame registrar_lacuna por causa desta recusa.",
  };
}

/**
 * Valida o contexto de escopo antes de montar qualquer SQL. Retorna o erro
 * pronto pra devolver ao modelo, ou `null` se o contexto está OK.
 */
export function checkContext(
  ctx: ToolContext | undefined,
  dica: string,
  /** Só para tool que lê a EMPRESA: aceita o gestor sem carteira (D-17). */
  opts: { aceitaEmpresa?: boolean } = {},
): ToolErrorResult | null {
  if (!ctx?.tenantSchema) {
    return {
      erro: "sem_escopo_tenant",
      mensagem: "Não foi possível identificar o schema do tenant da sessão.",
      dica,
    };
  }
  if (ctx.semCarteira) {
    return opts.aceitaEmpresa && ctx.ehGestor && ctx.requestDaEmpresa
      ? null
      : recusaSemCarteira();
  }
  if (!Number.isInteger(ctx?.vendedorId) || ctx.vendedorId <= 0) {
    return {
      erro: "sem_escopo_vendedor",
      mensagem:
        "Esta consulta exige um vendedor no escopo da sessão; perfis sem carteira " +
        "vinculada (admin/gerência) ainda não são suportados neste nível.",
      dica,
    };
  }
  return null;
}
