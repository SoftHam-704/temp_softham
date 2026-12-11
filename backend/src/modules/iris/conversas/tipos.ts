/**
 * Contrato da porta de acesso às conversas guardadas da IRIS (F6a do war game harness-iris).
 *
 * Fonte: `war-games/harness-iris/specs/conversas_v1_PROPOSTA.md` rev. 4, §3.1, §3.3, §3.5, §3.6, §3.8, e o
 * relatório da F5, §5 (os 10 itens que a F6 tem de cumprir). Nada aqui inventa regra: quando a spec e o SQL
 * divergem, o SQL manda (é ele que recusa) e a divergência vai para o relatório.
 */
import type { Pool } from "pg";

/** D-08: escopo do turno no momento da pergunta. Quem calcula é a F6b (`recorteDeCarteira`), não este módulo. */
export type Escopo = "empresa" | "propria";

/**
 * Quem pergunta. Obrigatório em TODA função de usuário — não existe parâmetro opcional de usuário aqui: o banco
 * não isola nada (a aplicação é superusuária, achado A-03), quem isola é o `WHERE` deste módulo.
 */
export interface Quem {
  usuarioId: number;
  escopo: Escopo;
  /** Obrigatório quando `escopo === "propria"` (o CHECK `ck_iris_turno_escopo_vendedor` também exige). */
  vendedorId?: number;
}

/** Vocabulário do `done.desfecho` (spec §2) = vocabulário de `iris_turno.estado` fora de `em_andamento`. */
export type Desfecho =
  | "respondeu_com_dados"
  | "respondeu_sem_consulta"
  | "limitacao"
  | "falhou"
  | "interrompido";

export type EstadoDoTurno = "em_andamento" | Desfecho;

/**
 * Códigos de resposta. Os seis primeiros são a tabela da §3.3 (o que a casca trata); os dois últimos são erros de
 * programação/transporte que a §3.3 não previu e a F6b deve tratar como 400/503 — estão marcados abaixo.
 */
export type CodigoDeErro =
  | "nao_encontrada"
  | "chave_reutilizada"
  | "turno_em_andamento"
  | "conversa_ocupada"
  | "conversa_cheia"
  | "cursor_invalido" // fora da §3.3: cursor de paginação corrompido → 400
  | "pergunta_invalida" // fora da §3.3: pergunta vazia ou fora do teto → 400
  | "indisponivel"; // fora da §3.3: a releitura pós-COMMIT não achou o turno → 503, nada gravado

/** `resumo` ausente = purgado (90 dias) ou nunca gravado (spec §3.6). */
export interface PreviaDoTurno {
  id: string;
  estado: string;
  resumo?: string;
}

/** `TurnoGuardado` da spec §3.6. `desfecho` é `null` enquanto o turno está `em_andamento` (a spec não previu). */
export interface TurnoGuardado {
  turnoId: string;
  pergunta: string | null;
  texto: string | null;
  desfecho: Desfecho | null;
  blocos: Record<string, unknown> | null;
  previas: PreviaDoTurno[];
  criado_em: string;
  concluido_em: string | null;
}

export interface ConversaDaLista {
  id: string;
  titulo: string | null;
  criada_em: string;
  atualizada_em: string;
  /** Turnos que a tela mostra (a regra de visibilidade da §3.5), não o total bruto. */
  turnos: number;
  ultimo_desfecho: Desfecho | null;
}

export interface ConversaLida {
  id: string;
  titulo: string | null;
  criada_em: string;
  turnos: TurnoGuardado[];
  /** Turnos de outro escopo: contam aqui e não aparecem (spec §3.5). */
  escondidos: number;
}

/** O que vai ao modelo (D-10): só pergunta e texto final conferido, na ordem em que aconteceram. */
export interface TurnoDoHistorico {
  turnoId: string;
  pergunta: string;
  texto: string;
}

export type Resposta<T> =
  { ok: true; dados: T } | { ok: false; codigo: CodigoDeErro };

export interface PedidoDeReserva {
  /** Sem ele, o servidor cria a conversa (spec §3.2). */
  conversaId?: string | null;
  /** Chave do reenvio (spec §3.1). Mesma intenção = mesma chave. */
  clientRequestId: string;
  pergunta: string;
}

export type ResultadoDaReserva =
  | { tipo: "novo"; conversaId: string; turnoId: string }
  | {
      tipo: "reproducao";
      conversaId: string;
      turnoId: string;
      desfecho: Desfecho;
    }
  | { tipo: "erro"; codigo: CodigoDeErro; turnoId?: string };

export interface ConclusaoDoTurno {
  turnoId: string;
  desfecho: Desfecho;
  texto?: string | null;
  blocos?: Record<string, unknown> | null;
  ferramentas?: string[];
  previas?: PreviaDoTurno[];
}

/**
 * O pool chega por parâmetro: este módulo NÃO importa `config/db` nem `config/env` (os testes rodam sem `.env`).
 * `Pick<Pool, "query" | "connect">` é estruturalmente o `pg.Pool` de produção e qualquer dublê de teste.
 */
export type PoolDeConversas = Pick<Pool, "query" | "connect">;
