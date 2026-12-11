/**
 * Fonte de dados da penetração sobre o banco do RepOne. SÓ no servidor: cada leitura passa pelo `consultar` (READ ONLY,
 * timeout e papel do tenant).
 */
import { consultar } from "../../painel/acesso";
import { consultaNaoCompra, consultaPenetracao } from "./consultas";
import { criarFonteDeRotinas } from "./fonte.server";
import type {
  ClasseDePenetracao,
  FonteDePenetracao,
  LinhaBrutaDePenetracao,
  LinhaDeNaoCompra,
} from "./penetracao.tipos";

const n = (v: unknown) => Number(v ?? 0);

export function criarFonteDePenetracao(schema: string): FonteDePenetracao {
  const { contexto } = criarFonteDeRotinas(schema);
  return {
    contexto,
    async penetracao(j, esc) {
      const q = consultaPenetracao(schema, j, esc);
      const rows = await consultar(schema, q.sql, q.params);
      return rows.map((r): LinhaBrutaDePenetracao => ({
        clienteId: n(r["id"]),
        cliente: String(r["cli"] ?? "—"),
        classe: r["cls"] as ClasseDePenetracao,
        universo: n(r["u"]),
        comprados: n(r["c"]),
        faturamento: n(r["fat"]),
      }));
    },
    async naoCompra(j, esc, clienteId) {
      const q = consultaNaoCompra(schema, j, clienteId, esc);
      const rows = await consultar(schema, q.sql, q.params);
      return rows.map((r): LinhaDeNaoCompra => ({
        industriaId: n(r["industria_id"]),
        industria: String(r["i"] ?? "—"),
        codigo: String(r["cod"] ?? ""),
        produto: String(r["p"] ?? ""),
        classe: r["cls"] as ClasseDePenetracao,
        valor: n(r["v"]),
        posicao: n(r["pos"]),
        acumuladoPct: n(r["acum"]),
      }));
    },
  };
}
