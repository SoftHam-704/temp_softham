/**
 * Leitura em LOTE do contato dos clientes de uma página (uma consulta só). Sem I/O próprio: recebe o `rodar` (o mesmo
 * caminho read-only do BI), então a falha é injetável nos testes. Falha NUNCA derruba o cartão: vira `indisponivel`,
 * com registro no log do servidor (código do banco, sem valores).
 */
import type { Linha } from "../consulta";
import { consultaContatoDosClientes } from "./contato.consultas";
import { contatoDe, type LeituraDeContato } from "./contato";

type Rodar = (q: { sql: string; params: unknown[] }) => Promise<Linha[]>;

/** Tenant sem a view (42P01) ou sem permissão nela (42501): esperado enquanto a view não chega a todos os tenants. */
const SEM_VIEW = ["42P01", "42501"];

export async function lerContatoDosClientes(
  schema: string,
  ids: number[],
  rodar: Rodar,
): Promise<LeituraDeContato> {
  const unicos = [...new Set(ids.filter((x) => Number.isInteger(x) && x > 0))];
  if (unicos.length === 0) return { estado: "ok", porId: {} };
  try {
    const linhas = await rodar(consultaContatoDosClientes(schema, unicos));
    const porId: Record<number, ReturnType<typeof contatoDe>> = {};
    for (const l of linhas) {
      const id = Number(l["cliente_id"]);
      if (Number.isInteger(id)) porId[id] = contatoDe(l["fone1_digitos"], l["fone3_digitos"]);
    }
    return { estado: "ok", porId };
  } catch (e) {
    const codigo =
      (e as { codigoPg?: string; code?: string }).codigoPg ?? (e as { code?: string }).code ?? "?";
    const esperado = SEM_VIEW.includes(codigo);
    console.warn(
      `[rotinas] contato dos clientes indisponível no schema ${schema} (${esperado ? "tenant sem a view vw_clientes_contato ou sem acesso" : "falha na consulta"}; código ${codigo}); botões Ligar/WhatsApp desligados`,
    );
    return { estado: "indisponivel" };
  }
}
