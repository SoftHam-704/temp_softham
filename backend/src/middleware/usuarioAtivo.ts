/**
 * O DONO DO TOKEN AINDA PODE ENTRAR? (Hamilton, 05/12/2026: usuário inativado não segue usando o token antigo).
 *
 * O token vale até 24 h e a assinatura sozinha não sabe que o usuário foi desligado. Cada chamada autenticada
 * confere `user_nomes.ativo`; a resposta POSITIVA vale por 30 s para não custar uma consulta por rota.
 * Só o «pode» é guardado: reativar vale na chamada seguinte. Quem não está no cadastro não entra.
 */
import type { Request } from "express";
import { db } from "../shared/db";

export const VALIDADE_DA_CONFERENCIA_MS = 30_000;

const confirmados = new Map<string, number>(); // empresa:código do usuário -> até quando
/** Sobe a cada esquecimento: consulta que começou ANTES não pode guardar a resposta velha. */
let geracao = 0;

export async function usuarioPodeEntrar(
  req: Request,
  codigo: unknown,
): Promise<boolean> {
  if (typeof codigo !== "number" || !Number.isInteger(codigo)) return false;
  const inicio = Date.now();
  /* O código do usuário se repete entre empresas: a empresa faz parte da chave. */
  const chave = `${req.user?.schema ?? "-"}:${codigo}`;
  if ((confirmados.get(chave) ?? 0) > inicio) return true;

  const antes = geracao;
  const r = await db(req).query(
    "SELECT ativo FROM user_nomes WHERE codigo = $1",
    [codigo],
  );
  /* `ativo` NULL é dado do legado e vale como LIGADO — é como o login lê. */
  const pode = r.rows.length > 0 && r.rows[0].ativo !== false;
  if (pode && antes === geracao)
    confirmados.set(chave, inicio + VALIDADE_DA_CONFERENCIA_MS);
  else confirmados.delete(chave);
  return pode;
}

/** Chamar DEPOIS de gravada a mudança de acesso: a próxima chamada de qualquer um volta ao banco. */
export function esquecerUsuariosConferidos(): void {
  geracao++;
  confirmados.clear();
}
