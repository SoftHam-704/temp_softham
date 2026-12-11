/**
 * Conferência da prévia nas cinco ferramentas antigas de escrita (05/12/2026).
 *
 * Até aqui `confirmar: true` refazia a conta com os argumentos daquela chamada: o conjunto afetado podia ser outro, e o
 * modelo podia pedir a prévia e confirmar na mesma mensagem. Agora cada ferramenta declara o EFEITO (ids, valores
 * anteriores e novos); a gravação só segue se esse mesmo efeito foi mostrado como prévia numa mensagem ANTERIOR.
 *
 * O modelo não precisa devolver id nenhum: o servidor recalcula o efeito e compara. Cada prévia vale uma gravação.
 * Guarda em memória, como o rascunho de pedido (`previaDeTurnoAnterior.ts`): perdeu, mostra de novo.
 */
import { createHash } from "node:crypto";
import { ToolContext } from "./ctx";
import { marcarPrevia } from "./leiDaEscrita";
import {
  consumirPrevia,
  previaVistaEmTurnoAnterior,
  registrarPreviaDaFerramenta,
} from "./previaDeTurnoAnterior";

export type FerramentaDeEscrita =
  | "mesclar_itens"
  | "remover_itens"
  | "inativar_sem_movimento"
  | "atualizar_descontos"
  | "cadastrar_cadastro";

export interface PedidoDeConferencia {
  ferramenta: FerramentaDeEscrita;
  ctx: ToolContext;
  confirmar: boolean;
  /** Tudo que decide o que será gravado, em ordem estável. */
  efeito: unknown;
  /** O que o REP lê na prévia. */
  corpo: Record<string, unknown>;
  resumo: string;
}

/** `null` = pode gravar. Qualquer outra resposta é uma prévia: devolva-a e não grave. */
export function exigirPreviaVista(
  p: PedidoDeConferencia,
): Record<string, unknown> | null {
  const userId = p.ctx.request?.user?.userId;
  const previaId = `${p.ferramenta}:${createHash("sha256")
    .update(JSON.stringify(p.efeito))
    .digest("hex")
    .slice(0, 16)}`;

  if (
    p.confirmar &&
    userId !== undefined &&
    previaVistaEmTurnoAnterior(
      p.ctx.tenantSchema,
      userId,
      previaId,
      p.ctx.turnoId,
    )
  ) {
    consumirPrevia(p.ctx.tenantSchema, userId, previaId);
    return null;
  }

  if (userId !== undefined) {
    registrarPreviaDaFerramenta(
      p.ctx.tenantSchema,
      userId,
      p.ferramenta,
      previaId,
      p.ctx.turnoId,
    );
  }
  if (!p.confirmar) return marcarPrevia(p.corpo, p.resumo);
  return marcarPrevia(
    { ...p.corpo, confirmacao_recusada: true },
    "NÃO gravei: o que seria feito agora não confere com uma prévia mostrada ao REP numa mensagem anterior " +
      `(pode ter mudado, ou ainda não ter sido mostrado). Mostre esta prévia e espere o REP responder. ${p.resumo}`,
  );
}
