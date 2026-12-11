/**
 * A ÚNICA regra de visibilidade (spec §3.5): decide o que aparece na tela, o que se devolve no reenvio e o que
 * entra no histórico mandado ao modelo. Uma função, três usos — se amanhã a regra mudar, muda aqui e nos três
 * lugares ao mesmo tempo. Não duplique isto em SQL: foi por isso que a lista e a leitura buscam os turnos e
 * filtram em TypeScript.
 */
import type { Escopo, Quem } from "./tipos";

export type UsoDaVisibilidade = "tela" | "reenvio" | "historico";

/** O mínimo que a regra precisa saber de um turno. */
export interface TurnoParaVisibilidade {
  escopo: Escopo;
  vendedorId: number | null;
  estado: string;
  /** `null` = conteúdo purgado (90 dias, emenda D-07). */
  pergunta: string | null;
  texto: string | null;
}

/** Desfechos que carregam resposta final. `falhou` e `interrompido` não carregam (spec §2). */
const COM_TEXTO: ReadonlySet<string> = new Set([
  "respondeu_com_dados",
  "respondeu_sem_consulta",
  "limitacao",
]);

/**
 * Escopo igual: mesmo `escopo` e, se `propria`, mesmo `vendedorId`. O escopo chega pronto no `Quem`.
 *
 * - `tela`: tudo do escopo, inclusive turno `em_andamento` e turno purgado (a spec §3.8 manda mostrar o purgado
 *   com os campos nulos).
 * - `reenvio`: exige conteúdo — turno purgado responde `nao_encontrada` (relatório da F5, §5 item 6).
 * - `historico`: exige desfecho com texto final. Conteúdo parcial, `falhou` e `interrompido` nunca vão ao modelo.
 */
export function turnoVisivel(
  turno: TurnoParaVisibilidade,
  quem: Quem,
  uso: UsoDaVisibilidade,
): boolean {
  if (turno.escopo !== quem.escopo) return false;
  if (quem.escopo === "propria" && turno.vendedorId !== quem.vendedorId) {
    return false;
  }
  if (uso === "tela") return true;
  if (turno.pergunta === null) return false;
  if (uso === "reenvio") return true;
  return (
    COM_TEXTO.has(turno.estado) &&
    turno.texto !== null &&
    turno.texto.trim() !== ""
  );
}

/**
 * Regra que a spec não escreveu e a missão fixou: o título é a primeira pergunta. Se o primeiro turno não é
 * visível para este `Quem` (ou perdeu a pergunta na purga), o título sai `null` — na lista e na leitura.
 */
export function tituloVisivel(
  titulo: string | null,
  primeiroTurno: TurnoParaVisibilidade | undefined,
  quem: Quem,
): string | null {
  if (titulo === null) return null;
  if (!primeiroTurno) return null;
  if (primeiroTurno.pergunta === null) return null;
  return turnoVisivel(primeiroTurno, quem, "tela") ? titulo : null;
}
