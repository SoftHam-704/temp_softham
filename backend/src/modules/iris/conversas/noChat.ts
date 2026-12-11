/**
 * A LIGAÇÃO do chat com a porta de acesso (F6b). Aqui mora a decisão; no `chat.controller.ts`, só o encaixe.
 *
 * Quatro coisas, todas chamadas de dentro do handler:
 *  - `abrirTurno`      — reserva (ou descobre a reprodução, ou devolve a recusa com status);
 *  - `eventosDaReproducao` — os eventos da §3.3.1, na ordem, sem modelo;
 *  - `mensagensDoHistorico` — `TurnoDoHistorico[]` → mensagens do modelo, contadas em MENSAGENS;
 *  - `concluirDoChat`  — grava o turno antes do `done`; falha vira log e nunca derruba a resposta.
 *
 * Mais `comRegistro`, que embrulha o coletor de prévias só para saber os ids/estados que ele criou (a coluna
 * `iris_turno.previas` da §3.6) — o coletor em si não muda.
 *
 * Nada aqui escreve SSE: transporte é do controller. Nada aqui lê `req`: o `Quem` chega pronto (ver `quem.ts`).
 */
import type { Capacidade } from "../blocos/capacidades";
import type { ColetorDePrevias } from "../previas/coletor";
import type { AnthropicMessage } from "../anthropicStream";
import { concluirTurno, lerConversa, reservarTurno } from "./servico";
import type {
  CodigoDeErro,
  ConclusaoDoTurno,
  Desfecho,
  PoolDeConversas,
  PreviaDoTurno,
  Quem,
  TurnoDoHistorico,
} from "./tipos";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Status HTTP de cada código. `Record` sobre a união: código novo sem status não compila. */
const STATUS: Record<CodigoDeErro, number> = {
  nao_encontrada: 404,
  chave_reutilizada: 409,
  turno_em_andamento: 409,
  conversa_ocupada: 409,
  conversa_cheia: 409,
  cursor_invalido: 400,
  pergunta_invalida: 400,
  indisponivel: 503,
};

export interface Recusa {
  status: number;
  corpo: { code: string; turnoId?: string };
}

export type Abertura =
  | { tipo: "novo"; conversaId: string; turnoId: string }
  | {
      tipo: "reproducao";
      conversaId: string;
      turnoId: string;
      desfecho: Desfecho;
      texto: string | null;
      blocos: Record<string, unknown> | null;
    }
  | ({ tipo: "recusado" } & Recusa);

const msg = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e)).slice(0, 200);

/**
 * Reserva o turno. Devolve o que o handler precisa para escolher o caminho:
 *
 * | Resultado | Resposta |
 * |---|---|
 * | `novo` | segue o turno |
 * | `reproducao` | SSE da §3.3.1 — sem modelo, sem orçamento, sem telemetria, sem prévia |
 * | `nao_encontrada` | 404 · `chave_reutilizada`/`turno_em_andamento`/`conversa_ocupada`/`conversa_cheia` 409 |
 * | `pergunta_invalida` | 400 · `indisponivel` (ou exceção na reserva) 503 — o modelo NÃO é chamado |
 *
 * `clientRequestId` é validado AQUI (e só no caminho novo): ausente ou fora do formato uuid = 400. A porta não faz
 * essa checagem porque o banco aceitaria qualquer texto na chave; quem promete "mesma chave, mesmo destino" é o
 * cliente, e um id inventado viraria uma segunda execução silenciosa.
 */
export async function abrirTurno(p: {
  pool: PoolDeConversas;
  quem: Quem;
  conversaId: unknown;
  clientRequestId: unknown;
  pergunta: string;
}): Promise<Abertura> {
  if (
    typeof p.clientRequestId !== "string" ||
    !UUID.test(p.clientRequestId.trim())
  ) {
    return {
      tipo: "recusado",
      status: 400,
      corpo: { code: "CLIENT_REQUEST_ID_INVALIDO" },
    };
  }
  const bruto = p.conversaId;
  const conversaId =
    bruto === undefined || bruto === null
      ? null
      : typeof bruto === "string" && bruto.trim() !== ""
        ? bruto.trim()
        : undefined;
  if (conversaId === undefined) {
    /* Não é id: a porta trataria como `nao_encontrada` de qualquer jeito (22P02). Responde o mesmo, sem inventar código. */
    return { tipo: "recusado", status: 404, corpo: { code: "nao_encontrada" } };
  }

  let r;
  try {
    r = await reservarTurno(p.pool, p.quem, {
      conversaId,
      clientRequestId: p.clientRequestId.trim(),
      pergunta: p.pergunta,
    });
  } catch (e) {
    console.error(`❌ [iris/conversas] reserva indisponível: ${msg(e)}`);
    return { tipo: "recusado", status: 503, corpo: { code: "indisponivel" } };
  }

  if (r.tipo === "novo") {
    return { tipo: "novo", conversaId: r.conversaId, turnoId: r.turnoId };
  }
  if (r.tipo === "erro") {
    return {
      tipo: "recusado",
      status: STATUS[r.codigo],
      corpo: { code: r.codigo, ...(r.turnoId ? { turnoId: r.turnoId } : {}) },
    };
  }

  /* Reprodução: o conteúdo vem da leitura (que já aplica a §3.5). Turno que não está lá = 404, como se não existisse. */
  try {
    const lida = await lerConversa(p.pool, p.quem, r.conversaId);
    if (!lida.ok) {
      return {
        tipo: "recusado",
        status: STATUS[lida.codigo],
        corpo: { code: lida.codigo },
      };
    }
    const turno = lida.dados.turnos.find((t) => t.turnoId === r.turnoId);
    if (!turno) {
      return {
        tipo: "recusado",
        status: 404,
        corpo: { code: "nao_encontrada" },
      };
    }
    return {
      tipo: "reproducao",
      conversaId: r.conversaId,
      turnoId: r.turnoId,
      desfecho: turno.desfecho ?? r.desfecho,
      texto: turno.texto,
      blocos: turno.blocos,
    };
  } catch (e) {
    console.error(`❌ [iris/conversas] reprodução indisponível: ${msg(e)}`);
    return { tipo: "recusado", status: 503, corpo: { code: "indisponivel" } };
  }
}

/**
 * Os eventos da reprodução, na ordem da §3.3.1 — e só eles:
 *
 * - `turno {turnoId, conversaId, reproducao: true}` sempre;
 * - `delta` com o texto guardado INTEIRO, uma vez, só em `respondeu_*` e `limitacao` (e só se há texto);
 * - `blocos` só com `blocos_v1` declarada **e** turno que guardou blocos;
 * - `done {desfecho}` sempre — o `desfecho` é de `conversas_v1`, não depende de `sinal_de_vida_v1`;
 * - `ping`, `atividade`, `tool_call`, `tool_result`, `previa`, `previa_estado`: nunca. O reenvio não reabre
 *   confirmação antiga (§3.3.1) e não reexecuta nada (§5).
 */
export function eventosDaReproducao(
  r: {
    turnoId: string;
    conversaId: string;
    desfecho: Desfecho;
    texto: string | null;
    blocos: Record<string, unknown> | null;
  },
  capacidades: ReadonlySet<Capacidade>,
): Array<{ evento: string; dados: Record<string, unknown> }> {
  const eventos: Array<{ evento: string; dados: Record<string, unknown> }> = [
    {
      evento: "turno",
      dados: {
        turnoId: r.turnoId,
        conversaId: r.conversaId,
        reproducao: true,
      },
    },
  ];
  const comTexto =
    r.desfecho === "respondeu_com_dados" ||
    r.desfecho === "respondeu_sem_consulta" ||
    r.desfecho === "limitacao";
  if (comTexto && r.texto !== null && r.texto !== "") {
    eventos.push({ evento: "delta", dados: { text: r.texto } });
  }
  /* `blocos` só em desfecho com resposta final: `interrompido` e `falhou` saem sem bloco nenhum, mesmo que algum
     tivesse sobrado no registro (§3.3.1 — "sem texto parcial, sem blocos"). */
  if (comTexto && capacidades.has("blocos_v1") && r.blocos) {
    eventos.push({ evento: "blocos", dados: r.blocos });
  }
  eventos.push({ evento: "done", dados: { desfecho: r.desfecho } });
  return eventos;
}

/**
 * O histórico do banco → mensagens do modelo, contado em MENSAGENS (`MAX_HISTORY` é 20 mensagens, não 20 turnos:
 * cada turno são duas). `slice(-limite)` garante o teto mesmo que o chamador peça turnos demais.
 */
export function mensagensDoHistorico(
  turnos: TurnoDoHistorico[],
  limiteMensagens: number,
): AnthropicMessage[] {
  const mensagens: AnthropicMessage[] = [];
  for (const t of turnos) {
    mensagens.push({ role: "user", content: t.pergunta });
    mensagens.push({ role: "assistant", content: t.texto });
  }
  return limiteMensagens > 0 ? mensagens.slice(-limiteMensagens) : [];
}

export interface ColetorComRegistro {
  coletor: ColetorDePrevias;
  /** As prévias criadas neste turno, com o estado DEPOIS do `encerrar` (§3.6). */
  registradas: () => PreviaDoTurno[];
}

/**
 * Embrulha o coletor para lembrar o id e o resumo de cada prévia criada. O objeto entregue ao `ctx` é este, então as
 * tools chamam `registrar` daqui sem saber. `estado` só é final depois do `encerrar`; antes disso, `pendente`.
 */
export function comRegistro(base: ColetorDePrevias): ColetorComRegistro {
  const criadas: Array<{ id: string; resumo?: string }> = [];
  let estadoFinal: "confirmavel" | "descartada" | null = null;
  const coletor: ColetorDePrevias = {
    ativa: (f) => base.ativa(f),
    total: () => base.total(),
    async registrar(ferramenta, preparada) {
      const cartao = await base.registrar(ferramenta, preparada);
      const item: { id: string; resumo?: string } = { id: cartao.previaId };
      if (typeof cartao.resumo === "string" && cartao.resumo.trim() !== "") {
        item.resumo = cartao.resumo;
      }
      criadas.push(item);
      return cartao;
    },
    async encerrar(estado) {
      estadoFinal = estado;
      await base.encerrar(estado);
    },
  };
  return {
    coletor,
    registradas: () =>
      criadas.map((c) => ({
        id: c.id,
        estado: estadoFinal ?? "pendente",
        ...(c.resumo ? { resumo: c.resumo } : {}),
      })),
  };
}

/**
 * Fecha o turno ANTES do `done`. `interrompido` e `falhou` gravam sem texto e sem blocos (missão F6b) — conteúdo
 * parcial nunca vira resposta guardada (§3.5). Nunca grava `tool_result.dados`: `ferramentas` são só nomes.
 *
 * Falha aqui vira log e devolve `false`: a resposta já está pronta, e perder a gravação não pode custar a resposta.
 */
export async function concluirDoChat(p: {
  pool: PoolDeConversas;
  quem: Quem;
  turnoId: string;
  desfecho: Desfecho;
  texto?: string | null;
  blocos?: Record<string, unknown> | null;
  ferramentas?: string[];
  previas?: PreviaDoTurno[];
}): Promise<boolean> {
  const semConteudo = p.desfecho === "interrompido" || p.desfecho === "falhou";
  const conclusao: ConclusaoDoTurno = {
    turnoId: p.turnoId,
    desfecho: p.desfecho,
    texto: semConteudo ? null : (p.texto ?? null),
    blocos: semConteudo ? null : (p.blocos ?? null),
    ferramentas: p.ferramentas ?? [],
    previas: p.previas ?? [],
  };
  try {
    const r = await concluirTurno(p.pool, p.quem, conclusao);
    if (!r.gravou) {
      console.log(
        `⏳ [iris/conversas] conclusão tardia descartada (outra coisa já fechou o turno) · ${p.desfecho}`,
      );
    }
    return r.gravou;
  } catch (e) {
    console.error(
      `❌ [iris/conversas] não gravei o turno (a resposta segue): ${msg(e)}`,
    );
    return false;
  }
}
