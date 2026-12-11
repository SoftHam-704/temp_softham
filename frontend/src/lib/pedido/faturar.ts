import {
  editarNotaFiscal,
  encerrarSaldoFaturar,
  excluirNotaFiscal,
  ler,
  lancarNota,
  lerFaturamento,
  reabrirSaldoFaturar,
  type CorpoEdicaoNota,
  normalizarErro,
  type AvisoPedido,
  type CorpoNota,
  type ErroPedidoApi,
  type NotaLancada,
  type PedidoGravado,
  type ResumoFaturamento,
} from "./api";
import { ErroDeAcao, habilitacao, mensagemDaAcao, type PedidoAlvo } from "./ciclo";
import { decimalDeMascara, fmtDecimalExibicao, fmtReaisExibicao } from "./formato";

/* ============================================================
   FATURAR no FRONT (F10d): registrar a NF que a INDÚSTRIA emitiu, por VALOR (nº da NF, data, valor, observação).
   O servidor é dono de TODA a conta (total, faturado, saldo, percentual, o limiar para virar Faturado, o excesso): aqui só se
   (1) confere a forma do que o REP digitou, (2) lê o pedido para pegar a versão (If-Match) e conferir a situação, (3) chama a rota
   com UMA Idempotency-Key por intenção, (4) traduz o erro em português e (5) escolhe COMO mostrar o que o servidor devolveu.
   Aqui só há VALOR de nota (lei VENDAS: nenhum percentual sobre a nota), NÃO existe conta de dinheiro e NÃO existe o número do
   limiar: o pedido vira Faturado sozinho, no servidor, e a tela apenas mostra o `atingiu_limiar` que ele devolve.
   ============================================================ */

/** Dinheiro: até 13 dígitos inteiros e 2 decimais (o limite do servidor). */
const LIMITE_INTEIROS = 13;
const MAX_NF = 10;
const MAX_OBS = 100;

export interface FormularioNota {
  nf: string;
  /** AAAA-MM-DD (input type=date) */
  data: string;
  /** o que está digitado no campo mascarado («1.234,56») */
  valorMascara: string;
  obs: string;
}

export type ValidacaoNota =
  | { ok: true; corpo: CorpoNota }
  | { ok: false; campo: "nf" | "data" | "valor" | "obs"; mensagem: string };

/** Hoje, no relógio LOCAL do navegador (o `toISOString` daria o dia seguinte à noite no Brasil e o servidor recusa data futura). */
export function hojeLocal(agora: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}`;
}

/**
 * Confere a FORMA do que foi digitado e monta o corpo da requisição. O valor sai como TEXTO decimal («1234.56»), nunca como
 * número JS. A regra de negócio (maior que o pedido, duplicada, situação) é do servidor.
 */
export function validarNota(f: FormularioNota): ValidacaoNota {
  const nf = f.nf.trim();
  if (!nf) return { ok: false, campo: "nf", mensagem: "Informe o número da nota fiscal." };
  if (nf.length > MAX_NF)
    return {
      ok: false,
      campo: "nf",
      mensagem: `O número da nota tem no máximo ${MAX_NF} caracteres.`,
    };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.data))
    return { ok: false, campo: "data", mensagem: "Informe a data da nota." };
  const valor = decimalDeMascara(f.valorMascara);
  if (valor === undefined || !/[1-9]/.test(valor))
    return { ok: false, campo: "valor", mensagem: "Informe o valor da nota (maior que zero)." };
  const inteiros = valor.split(".")[0] ?? "";
  if (inteiros.length > LIMITE_INTEIROS || (valor.split(".")[1] ?? "").length > 2)
    return { ok: false, campo: "valor", mensagem: "Valor fora do limite aceito." };
  const obs = f.obs.trim();
  if (obs.length > MAX_OBS)
    return {
      ok: false,
      campo: "obs",
      mensagem: `A observação tem no máximo ${MAX_OBS} caracteres.`,
    };
  return { ok: true, corpo: { nf, data: f.data, valor, ...(obs ? { obs } : {}) } };
}

/** O que a tela pede de fora (injetável: os testes trocam o HTTP). */
export interface DepsFaturar {
  ler: typeof ler;
  lerFaturamento: typeof lerFaturamento;
  lancarNota: typeof lancarNota;
  excluirNotaFiscal: typeof excluirNotaFiscal;
  editarNotaFiscal?: typeof editarNotaFiscal;
  encerrarSaldoFaturar?: typeof encerrarSaldoFaturar;
  reabrirSaldoFaturar?: typeof reabrirSaldoFaturar;
}
export const DEPS_FATURAR: DepsFaturar = {
  ler,
  lerFaturamento,
  lancarNota,
  excluirNotaFiscal,
  editarNotaFiscal,
  encerrarSaldoFaturar,
  reabrirSaldoFaturar,
};

export interface ResultadoNota {
  pedido: PedidoGravado;
  /** o resumo que o servidor devolveu (nunca recalculado aqui) */
  resumo: ResumoFaturamento | null;
  avisos: AvisoPedido[];
}

/** Códigos em que a frase do SERVIDOR já é a explicação certa para o REP (nunca trocada por texto genérico). */
const FRASE_DO_SERVIDOR = new Set([
  "NOTA_JA_LANCADA",
  "NOTA_COM_APURACAO",
  "SALDO_JA_ENCERRADO",
  "SALDO_NAO_ENCERRADO",
  "SEM_SALDO_A_FATURAR",
  "RECURSO_INDISPONIVEL",
  "SITUACAO_SEM_SALDO",
  "EXCLUSAO_DEIXARIA_PEDIDO_FATURAVEL",
  "SITUACAO_NAO_FATURA",
  "DATA_FUTURA",
  "NOTA_NAO_ENCONTRADA",
  "NAO_IMPLEMENTADO",
  "PEDIDO_SEM_VALOR",
]);

export type OperacaoDeNota = "lancar" | "excluir";

/** A resposta se perdeu depois de a requisição sair: sem rede/tempo esgotado (status 0) ou erro do servidor (5xx). Não se sabe se gravou. */
export const ehAmbiguo = (status: number) => status === 0 || status >= 500;

const TEXTO_AMBIGUO: Record<OperacaoDeNota, string> = {
  lancar:
    "Não foi possível confirmar se a nota foi gravada. Estamos conferindo o resumo agora: se a nota aparecer na lista, ela já foi lançada.",
  excluir:
    "Não foi possível confirmar se a nota foi excluída. Estamos conferindo o resumo agora: se a nota ainda aparecer na lista, ela continua lançada.",
};

/**
 * Traduz o erro do servidor. 403 (permissão/laboratório), 428, sem rede e versão velha (`PEDIDO_ALTERADO`) seguem o padrão das
 * outras ações do ciclo; os 409/422 de REGRA DA NOTA (NF repetida, exclusão que deixaria o pedido faturável…) mostram o texto
 * do servidor, porque 409 aqui NÃO quer dizer versão velha. `CHAVE_REUTILIZADA` só sai quando a tentativa anterior FOI gravada:
 * vira frase de REP (o texto técnico do servidor não aparece).
 */
export function mensagemDaNota(e: ErroPedidoApi, operacao: OperacaoDeNota = "lancar"): ErroDeAcao {
  // VR-4: o Faturar tem interruptor próprio no servidor. Desligado não é falta de permissão: a frase do servidor é a honesta.
  if (e.codigo === "FATURAR_DESLIGADO") {
    return new ErroDeAcao(
      e.codigo,
      e.mensagem ||
        "O Faturar ainda não está liberado para a sua empresa. Registre a nota fiscal pela indústria; nada foi alterado.",
      e.status,
    );
  }
  if (e.codigo === "CHAVE_REUTILIZADA") {
    return new ErroDeAcao(
      e.codigo,
      "Uma tentativa anterior com esta mesma chave já foi gravada. Confira a lista de notas antes de lançar outra.",
      e.status,
      true,
    );
  }
  if (operacao === "excluir" && e.status === 403 && e.codigo !== "TENANT_NAO_AUTORIZADO") {
    return new ErroDeAcao(
      e.codigo,
      "Você não tem permissão para excluir a nota fiscal. Peça a liberação ao administrador do sistema.",
      403,
    );
  }
  const versaoVelha = e.codigo === "PEDIDO_ALTERADO";
  const regraDaNota =
    FRASE_DO_SERVIDOR.has(e.codigo) ||
    ((e.status === 409 || e.status === 422 || e.status === 400 || e.status === 404) &&
      !versaoVelha);
  if (regraDaNota && e.status !== 403 && e.status !== 428 && e.status !== 0) {
    return new ErroDeAcao(
      e.codigo,
      e.mensagem || "Não foi possível concluir a operação com a nota.",
      e.status,
      e.codigo === "NOTA_NAO_ENCONTRADA",
    );
  }
  return mensagemDaAcao("faturar", e);
}

async function lerParaAgir(
  alvo: PedidoAlvo,
  deps: DepsFaturar,
  exigeSituacao: boolean,
): Promise<number> {
  const atual = await deps.ler(alvo.pedido, alvo.industria);
  if (exigeSituacao) {
    const h = habilitacao("faturar", atual.ped_situacao);
    if (!h.ok) {
      throw new ErroDeAcao(
        "SITUACAO_MUDOU",
        `O pedido mudou desde que a lista foi carregada. ${h.motivo ?? ""} Atualize a lista.`.trim(),
        409,
        true,
      );
    }
  }
  return atual.versao;
}

/** Lê o resumo de faturamento do pedido (para o diálogo e para o bloco do detalhe). */
export async function carregarFaturamento(
  alvo: PedidoAlvo,
  deps: DepsFaturar = DEPS_FATURAR,
): Promise<ResumoFaturamento> {
  try {
    return await deps.lerFaturamento(alvo.pedido, alvo.industria);
  } catch (e) {
    throw mensagemDaNota(normalizarErro(e));
  }
}

/**
 * O que o diálogo mostra: o resumo E a situação do pedido, os dois lidos do SERVIDOR agora (o selo nunca vem da linha da lista,
 * que pode estar velha). Se só a situação falhar, o selo fica sem valor («—»); o resumo manda.
 */
export async function carregarDialogo(
  alvo: PedidoAlvo,
  deps: DepsFaturar = DEPS_FATURAR,
): Promise<{ resumo: ResumoFaturamento; situacao: string | null }> {
  const [resumo, situacao] = await Promise.all([
    carregarFaturamento(alvo, deps),
    deps.ler(alvo.pedido, alvo.industria).then(
      (p) => p.ped_situacao,
      () => null,
    ),
  ]);
  return { resumo, situacao };
}

/** Erro DEPOIS de a requisição de gravação sair: se a resposta se perdeu, a frase é a honesta («não foi possível confirmar»). */
function aposEnvio(e: unknown, operacao: OperacaoDeNota): ErroDeAcao {
  if (e instanceof ErroDeAcao) return e;
  const er = normalizarErro(e);
  if (ehAmbiguo(er.status)) {
    return new ErroDeAcao(er.codigo, TEXTO_AMBIGUO[operacao], er.status, true, true);
  }
  return mensagemDaNota(er, operacao);
}

/**
 * Lança UMA nota. Lê o pedido (versão para o If-Match + situação), chama a rota com a chave da INTENÇÃO e devolve o que o
 * servidor respondeu (resumo e avisos). Lança `ErroDeAcao` (português) em qualquer falha; `ambiguo` = a resposta se perdeu.
 */
export async function lancarNotaFiscal(
  alvo: PedidoAlvo,
  corpo: CorpoNota,
  chave: string,
  deps: DepsFaturar = DEPS_FATURAR,
): Promise<ResultadoNota> {
  let versao: number;
  try {
    versao = await lerParaAgir(alvo, deps, true);
  } catch (e) {
    throw e instanceof ErroDeAcao ? e : mensagemDaNota(normalizarErro(e)); // nada saiu: não é ambíguo
  }
  try {
    const p = await deps.lancarNota(alvo.pedido, alvo.industria, versao, corpo, chave);
    return { pedido: p, resumo: p.faturamento ?? null, avisos: p.avisos ?? [] };
  } catch (e) {
    throw aposEnvio(e, "lancar");
  }
}

/** Exclui UMA nota (física, no escopo da nota). A situação do pedido pode voltar a Pedido: o servidor avisa. */
export async function excluirNotaDoPedido(
  alvo: PedidoAlvo,
  lancto: number,
  motivo?: string,
  deps: DepsFaturar = DEPS_FATURAR,
): Promise<ResultadoNota> {
  let versao: number;
  try {
    versao = await lerParaAgir(alvo, deps, false);
  } catch (e) {
    throw e instanceof ErroDeAcao ? e : mensagemDaNota(normalizarErro(e), "excluir");
  }
  try {
    const p = await deps.excluirNotaFiscal(alvo.pedido, alvo.industria, lancto, versao, motivo);
    return { pedido: p, resumo: p.faturamento ?? null, avisos: p.avisos ?? [] };
  } catch (e) {
    throw aposEnvio(e, "excluir");
  }
}

/**
 * Raspa R3b — a EDIÇÃO de uma nota: só os campos que mudaram desde a abertura (em branco preserva). Confere a forma como o
 * lançar (`validarNota`) e devolve o corpo; `null` = nada mudou. A observação apagada vai como `limpar: ["obs"]` (ação explícita).
 */
export function corpoDaEdicao(
  original: NotaLancada,
  f: FormularioNota,
): { ok: true; corpo: CorpoEdicaoNota | null } | Extract<ValidacaoNota, { ok: false }> {
  const v = validarNota(f);
  if (!v.ok) return v;
  const c: CorpoEdicaoNota = {};
  if (v.corpo.nf !== (original.nf ?? "")) c.nf = v.corpo.nf;
  if (v.corpo.data !== (original.data ?? "")) c.data = v.corpo.data;
  if (v.corpo.valor !== (original.valor ?? "")) c.valor = v.corpo.valor;
  const obs = v.corpo.obs ?? "";
  if (obs !== (original.obs ?? "")) {
    if (obs) c.obs = obs;
    else c.limpar = ["obs"];
  }
  return { ok: true, corpo: Object.keys(c).length ? c : null };
}

/** Raspa R3b: edita a nota (lê a versão, If-Match). Sem idempotência: o PUT repetido cai no 409 de versão (nada duplica). */
export async function editarNotaDoPedido(
  alvo: PedidoAlvo,
  lancto: number,
  corpo: CorpoEdicaoNota,
  deps: DepsFaturar = DEPS_FATURAR,
): Promise<ResultadoNota> {
  let versao: number;
  try {
    versao = await lerParaAgir(alvo, deps, false);
  } catch (e) {
    throw e instanceof ErroDeAcao ? e : mensagemDaNota(normalizarErro(e));
  }
  try {
    const p = await deps.editarNotaFiscal!(alvo.pedido, alvo.industria, lancto, versao, corpo);
    return { pedido: p, resumo: p.faturamento ?? null, avisos: p.avisos ?? [] };
  } catch (e) {
    throw aposEnvio(e, "lancar");
  }
}

/** Raspa R3b: encerra (motivo + observação) ou reabre o saldo a faturar. */
export async function mudarSaldoDoPedido(
  alvo: PedidoAlvo,
  acao: { tipo: "encerrar"; motivo: string; observacao: string } | { tipo: "reabrir" },
  deps: DepsFaturar = DEPS_FATURAR,
): Promise<ResultadoNota> {
  let versao: number;
  try {
    versao = await lerParaAgir(alvo, deps, false);
  } catch (e) {
    throw e instanceof ErroDeAcao ? e : mensagemDaNota(normalizarErro(e));
  }
  try {
    const obs = acao.tipo === "encerrar" ? acao.observacao.trim() : "";
    const p =
      acao.tipo === "encerrar"
        ? await deps.encerrarSaldoFaturar!(alvo.pedido, alvo.industria, versao, {
            motivo: acao.motivo,
            ...(obs ? { observacao: obs } : {}),
          })
        : await deps.reabrirSaldoFaturar!(alvo.pedido, alvo.industria, versao);
    return { pedido: p, resumo: p.faturamento ?? null, avisos: p.avisos ?? [] };
  } catch (e) {
    throw aposEnvio(e, "lancar");
  }
}

/** Cor do erro por SIGNIFICADO: recusa de regra conhecida = neutro/âmbar · erro inesperado (rede, 5xx, desconhecido) = vermelho. */
export function tomDoErro(e: Pick<ErroDeAcao, "codigo" | "http">): "regra" | "erro" {
  if ([400, 403, 409, 422, 428].includes(e.http)) return "regra";
  if (FRASE_DO_SERVIDOR.has(e.codigo) || e.codigo === "SITUACAO_MUDOU") return "regra";
  return "erro";
}

/* ---------------- INTENÇÃO de lançar nota (idempotência) ---------------- */

export type PassoDoEnvio = { acao: "enviar"; chave: string } | { acao: "reler" };

export interface IntencaoDeNota {
  /**
   * Decide o que fazer com este envio. `reler` = o conteúdo mudou depois de um erro SEM confirmação: não envia, e NADA é trocado
   * ou zerado aqui; a chave e a pendência só mudam em `conferido()`, depois de uma releitura que DEU CERTO.
   */
  preparar(corpo: CorpoNota): PassoDoEnvio;
  /** A tentativa falhou. `ambiguo` = a resposta se perdeu (o servidor pode ter gravado). */
  falhou(ambiguo: boolean): void;
  /** Gravação confirmada: a próxima nota é OUTRA intenção (chave nova). */
  sucesso(): void;
  /** O resumo do servidor foi RELIDO com sucesso: a pendência ambígua acaba e a próxima tentativa nasce com chave nova. */
  conferido(): void;
  /** A chave desta intenção (a mesma até o sucesso ou a conferência). */
  chave(): string;
}

/**
 * UMA chave por INTENÇÃO do formulário (gerada ao abrir o diálogo e renovada só depois de um sucesso confirmado ou de uma
 * releitura bem-sucedida), NUNCA derivada do conteúdo. Depois de um erro ambíguo, a chave só é reaproveitada se o conteúdo for
 * IDÊNTICO (o servidor responde replay se já gravou); se o REP mexeu em NF/data/valor/observação, o envio fica BARRADO até o
 * resumo ser relido com sucesso (`conferido`). Se a releitura falha, o bloqueio continua: a tela não sabe o que já está lançado.
 */
export function criarIntencaoDeNota(
  gerar: () => string = () => crypto.randomUUID(),
): IntencaoDeNota {
  let chave = gerar();
  let ultimo: string | null = null;
  let ambiguo: string | null = null;
  const renovar = () => {
    chave = gerar();
    ultimo = null;
    ambiguo = null;
  };
  return {
    preparar(corpo) {
      const assinatura = JSON.stringify(corpo);
      if (ambiguo !== null && ambiguo !== assinatura) return { acao: "reler" };
      ultimo = assinatura;
      return { acao: "enviar", chave };
    },
    falhou(foiAmbiguo) {
      if (foiAmbiguo) ambiguo = ultimo;
    },
    sucesso: renovar,
    conferido: renovar,
    chave: () => chave,
  };
}

export const TEXTO_RELEITURA =
  "Os dados mudaram depois de uma falha sem confirmação. Conferimos de novo o que já está lançado: veja a lista de notas e, se for mesmo outra nota, lance outra vez.";
export const TEXTO_NAO_CONFERIU =
  "Não foi possível conferir o que já está lançado (a leitura do servidor falhou). Por segurança, não lançamos uma nota com dados diferentes antes de conferir. Use «Conferir de novo».";
export const TEXTO_DESATUALIZADO =
  "Não foi possível atualizar o resumo agora: o selo e a lista de notas podem estar desatualizados.";
export const TEXTO_REPLAY =
  "O servidor respondeu com o registro de uma tentativa anterior e não lançou nenhuma nota nova. Conferimos o resumo: veja a lista de notas antes de lançar de novo.";

export const TEXTO_REPLAY_SEM_CONFERIR =
  "O servidor respondeu com o registro de uma tentativa anterior e não lançou nenhuma nota nova, mas não foi possível conferir o resumo agora: a lista pode não mostrar a nota já lançada. Use «Conferir de novo» antes de lançar outra.";

/** Resultado de uma leitura do diálogo: `descartada` = uma resposta mais nova tomou o lugar (não é confirmação). */
export type ResultadoLeitura = "ok" | "falhou" | "descartada";

export interface DepsDeEnvio {
  intencao: IntencaoDeNota;
  recarregar: () => Promise<ResultadoLeitura>;
}

export type DesfechoDeLancar =
  | { tipo: "releitura"; conferido: boolean }
  | { tipo: "replay"; resultado: ResultadoNota; leitura: ResultadoLeitura }
  | { tipo: "sucesso"; resultado: ResultadoNota; leitura: ResultadoLeitura }
  | { tipo: "erro"; erro: ErroDeAcao; leitura: ResultadoLeitura };

export type DesfechoDeExcluir =
  | { tipo: "sucesso"; resultado: ResultadoNota; leitura: ResultadoLeitura }
  | { tipo: "erro"; erro: ErroDeAcao; leitura: ResultadoLeitura };

const comoErro = (e: unknown): ErroDeAcao =>
  e instanceof ErroDeAcao ? e : new ErroDeAcao("ERRO", "Não foi possível concluir agora.", 0);

/** Relê o resumo; só uma releitura que DEU CERTO encerra a pendência ambígua e troca a chave. */
export async function conferirDeNovo(
  deps: DepsDeEnvio,
): Promise<{ tipo: "releitura"; conferido: boolean }> {
  const leitura = await deps.recarregar();
  const conferido = leitura === "ok";
  if (conferido) deps.intencao.conferido();
  return { tipo: "releitura", conferido };
}

/**
 * O envio de UMA nota, de ponta a ponta e sem tela: decide pela intenção, envia, e DEPOIS de qualquer resposta (sucesso, replay
 * ou erro) relê o resumo do servidor antes de devolver o desfecho. Uma resposta guardada (`replay`) nunca é tratada como sucesso novo.
 */
export async function executarLancamento(
  corpo: CorpoNota,
  lancar: (corpo: CorpoNota, chave: string) => Promise<ResultadoNota>,
  deps: DepsDeEnvio,
): Promise<DesfechoDeLancar> {
  const passo = deps.intencao.preparar(corpo);
  if (passo.acao === "reler") return conferirDeNovo(deps);
  let resultado: ResultadoNota;
  try {
    resultado = await lancar(corpo, passo.chave);
  } catch (e) {
    const erro = comoErro(e);
    deps.intencao.falhou(erro.ambiguo);
    return { tipo: "erro", erro, leitura: await deps.recarregar() };
  }
  if (resultado.pedido.replay === true) {
    // resposta GUARDADA: a tela não a usa como estado, então a chave e a pendência só caem se a releitura confirmar o que há no servidor
    const leitura = await deps.recarregar();
    if (leitura === "ok") deps.intencao.sucesso();
    return { tipo: "replay", resultado, leitura };
  }
  deps.intencao.sucesso(); // gravação nova confirmada pela resposta: a próxima tentativa é outra intenção
  const leitura = await deps.recarregar();
  return { tipo: "sucesso", resultado, leitura };
}

/**
 * A exclusão de UMA nota. Excluir com sucesso renova a intenção (chave nova) quando o resumo relido confirma o estado: a chave
 * antiga pode estar guardada no servidor e devolveria uma resposta velha em vez de lançar. Se a releitura falhar, a pendência
 * ambígua e a chave continuam (a trava de conteúdo diferente e o aviso de replay seguem valendo).
 */
export async function executarExclusao(
  excluir: () => Promise<ResultadoNota>,
  deps: DepsDeEnvio,
): Promise<DesfechoDeExcluir> {
  let resultado: ResultadoNota;
  try {
    resultado = await excluir();
  } catch (e) {
    return { tipo: "erro", erro: comoErro(e), leitura: await deps.recarregar() };
  }
  const leitura = await deps.recarregar();
  if (leitura === "ok") deps.intencao.sucesso();
  return { tipo: "sucesso", resultado, leitura };
}

export interface Apresentacao {
  mensagem: { texto: string; tom: "regra" | "erro"; conferir: boolean } | null;
  /** limpar NF/valor/observação do formulário (só quando uma nota nova foi mesmo gravada) */
  limparFormulario: boolean;
  /** mostrar os avisos que o servidor devolveu junto da gravação (nunca os de uma resposta guardada) */
  mostrarAvisos: boolean;
}

/**
 * Como a tela conta o desfecho. Mensagem de «não foi possível confirmar» é âmbar (é de «confira», não de «não gravou»);
 * vermelho só para erro inesperado.
 */
export function apresentarDesfecho(d: DesfechoDeLancar | DesfechoDeExcluir): Apresentacao {
  switch (d.tipo) {
    case "releitura":
      return {
        mensagem: d.conferido
          ? { texto: TEXTO_RELEITURA, tom: "regra", conferir: false }
          : { texto: TEXTO_NAO_CONFERIU, tom: "regra", conferir: true },
        limparFormulario: false,
        mostrarAvisos: false,
      };
    case "replay":
      return {
        mensagem:
          d.leitura === "ok"
            ? { texto: TEXTO_REPLAY, tom: "regra", conferir: false }
            : { texto: TEXTO_REPLAY_SEM_CONFERIR, tom: "regra", conferir: true },
        limparFormulario: false,
        mostrarAvisos: false,
      };
    case "sucesso":
      return { mensagem: null, limparFormulario: true, mostrarAvisos: true };
    case "erro":
      return {
        mensagem: {
          texto: d.erro.message,
          tom: d.erro.ambiguo ? "regra" : tomDoErro(d.erro),
          conferir: d.erro.ambiguo && d.leitura !== "ok",
        },
        limparFormulario: false,
        mostrarAvisos: false,
      };
  }
}

/** «Última resposta vence»: cada leitura recebe um número; só a mais recente pode gravar na tela. */
export function criarUltimaRespostaVence() {
  let n = 0;
  return {
    iniciar(): () => boolean {
      const meu = ++n;
      return () => meu === n;
    },
    /** descarta tudo o que está em voo (uma resposta mais nova chegou, ou a tela fechou) */
    invalidar(): void {
      n++;
    },
  };
}

/** Foco preso no diálogo: o índice do próximo elemento (Tab/Shift+Tab dão a volta). `atual` = -1 quando o foco está fora da lista. */
export function proximoFocoPreso(quantos: number, atual: number, voltar: boolean): number {
  if (quantos <= 0) return -1;
  if (atual < 0) return voltar ? quantos - 1 : 0;
  return voltar ? (atual - 1 + quantos) % quantos : (atual + 1) % quantos;
}

/** Nome humano de onde a nota nasceu (nunca o código cru do banco). */
export function rotuloDaOrigem(origem: string | null | undefined): string {
  switch ((origem ?? "").trim().toLowerCase()) {
    case "v1":
      return "Sistema anterior";
    case "janela":
      return "Lançada na tela";
    case "importacao":
      return "Importação";
    case "iris":
      return "IRIS";
    default:
      return "Outra origem";
  }
}

/* ---------------- apresentação (só texto; nada de conta) ---------------- */

const temValor = (t: string | null | undefined) => /[1-9]/.test(t ?? "");

/** Cor da barra por SIGNIFICADO: excesso = âmbar · atingiu o limiar do servidor = ok (teal) · senão saldo = neutro. */
export type TomDaBarra = "neutro" | "ok" | "aviso";
export function tomDaBarra(r: Pick<ResumoFaturamento, "atingiu_limiar" | "excesso">): TomDaBarra {
  if (temValor(r.excesso)) return "aviso";
  return r.atingiu_limiar ? "ok" : "neutro";
}

/** Largura (CSS) da barra a partir do TEXTO do percentual do servidor: «94.99» → «94.99%»; 100 ou mais → «100%». Só texto. */
export function larguraDaBarra(percentual: string | null | undefined): string {
  const t = (percentual ?? "").trim();
  const m = /^(\d+)(?:\.(\d+))?$/.exec(t);
  if (!m) return "0%";
  if ((m[1] ?? "").replace(/^0+(?=\d)/, "").length >= 3) return "100%";
  return `${t}%`;
}

/** «94,99%» a partir do texto do servidor (o percentual real, mesmo acima de 100). */
export function textoDoPercentual(percentual: string | null | undefined): string {
  const v = fmtDecimalExibicao(percentual);
  return v ? `${v}%` : "—";
}

/** A frase de excesso do resumo, ou nulo quando não há excesso. É a MESMA frase do aviso do servidor. */
export function linhaDeExcesso(r: Pick<ResumoFaturamento, "excesso">): string | null {
  return temValor(r.excesso) ? `Nota maior que o pedido em ${fmtReaisExibicao(r.excesso)}` : null;
}

/**
 * Avisos do servidor a mostrar: se a linha de excesso (ou a de notas com valor inválido) já está na tela, o aviso de mesmo
 * assunto não repete.
 */
export function avisosParaExibir(
  avisos: AvisoPedido[],
  resumo: (Pick<ResumoFaturamento, "excesso"> & { notas_anomalas?: number }) | null,
): AvisoPedido[] {
  const comLinha = !!resumo && linhaDeExcesso(resumo) !== null;
  const comAnomala = !!resumo && (resumo.notas_anomalas ?? 0) > 0;
  return avisos.filter(
    (a) =>
      !(comLinha && a.codigo === "NOTA_MAIOR_QUE_PEDIDO") &&
      !(comAnomala && a.codigo === "NOTAS_COM_VALOR_INVALIDO"),
  );
}

/** Tom do aviso: teal só para a boa notícia de ter virado Faturado pelas notas; o resto pede atenção (âmbar). */
export function tomDoAviso(codigo: string): "ok" | "aviso" {
  return codigo === "FATURADO_PELAS_NOTAS" ? "ok" : "aviso";
}

/** Texto da confirmação de exclusão de nota (a exclusão da NOTA é física; o pedido nunca é apagado). */
export function textoDeExcluirNota(n: Pick<NotaLancada, "nf" | "valor">): string[] {
  return [
    `Excluir a nota NF ${n.nf ?? "—"} (${fmtReaisExibicao(n.valor)})?`,
    "A exclusão da nota é DEFINITIVA: a nota sai do pedido e não volta (o registro do que foi feito fica no histórico do pedido). O pedido em si não é apagado.",
    "Se for a última nota e o pedido estiver Faturado por causa das notas, ele volta a Pedido.",
  ];
}
