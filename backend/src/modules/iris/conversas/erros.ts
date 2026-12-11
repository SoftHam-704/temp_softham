/**
 * Tradução do erro do PostgreSQL para o código da §3.3, pelo NOME DA RESTRIÇÃO (relatório da F5, §5 item 3).
 *
 * Nunca por mensagem: o texto do `RAISE` pode mudar, o nome da restrição é o contrato com o SQL da F5. Um erro que
 * não está no mapa não é regra de negócio — sobe como está (500), e a F6b não inventa código para ele.
 */
import type { CodigoDeErro } from "./tipos";

const POR_RESTRICAO: Readonly<Record<string, CodigoDeErro>> = {
  /* D-09: já existe um turno em andamento nesta conversa. */
  ux_iris_turno_em_andamento: "conversa_ocupada",
  /* Teto de 200 turnos por conversa (rev. 4, §3.3). */
  ck_iris_turno_teto_por_conversa: "conversa_cheia",
  /* Dono, conversa escondida e FK: para quem pergunta, todos são «não existe» (spec §3.3). */
  ck_iris_turno_dono: "nao_encontrada",
  ck_iris_turno_conversa_aberta: "nao_encontrada",
  iris_turno_conversa_id_fkey: "nao_encontrada",
};

/**
 * `null` = erro que não é de negócio. `22P02` é uuid inválido (texto que não é uuid chega ao `::uuid` do driver):
 * a spec manda responder igual a inexistente.
 */
export function codigoDoErro(e: unknown): CodigoDeErro | null {
  const x = e as { code?: string; constraint?: string } | null;
  if (!x?.code) return null;
  if (x.code === "22P02") return "nao_encontrada";
  if (x.code === "23505" || x.code === "23503" || x.code === "23514") {
    return x.constraint ? (POR_RESTRICAO[x.constraint] ?? null) : null;
  }
  return null;
}
