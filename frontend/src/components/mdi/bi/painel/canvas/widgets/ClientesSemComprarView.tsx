import React, { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { Widget } from "../../engine/types";
import { BotoesDeContato } from "./BotoesDeContato";
import { MONO, T } from "../tokens";
import { brl } from "../formato";

interface Props {
  w: Extract<Widget, { kind: "clientes_sem_comprar" }>;
  /** No painel de uma tela: o título e a frase de critério moram no cartão (título e ⓘ); sobram os totais e a lista. */
  compacto?: boolean;
}

export const ClientesSemComprarView: React.FC<Props> = ({ w, compacto }) => {
  const [copiadoId, setCopiadoId] = useState<number | null>(null);
  // Telefones só quando a leitura deu certo; "indisponível" (ou não lida) esconde os botões e o motivo vai ao ⓘ do cartão.
  const contatoOk = w.contato === "ok";

  const copiarNome = (id: number, nome: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(nome).catch(() => {});
      setCopiadoId(id);
      setTimeout(() => setCopiadoId(null), 2000);
    }
  };

  const py = compacto ? "py-1.5" : "py-2.5";

  const formataData = (iso: string) => {
    if (!iso) return "—";
    const [y, m, d] = iso.split("-");
    if (!y || !m || !d) return iso;
    return `${d}/${m}/${y}`;
  };

  return (
    <div className={compacto ? "space-y-1.5" : "space-y-3"}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--bi-line)] pb-2.5">
        {!compacto && (
          <div>
            <h4 className="text-[14px] font-semibold tracking-tight text-[var(--bi-foreground)]">
              {w.title}
            </h4>
            <p className="text-[12px] text-[var(--bi-muted-foreground)]">
              Clientes ativos que compraram nos últimos 12 meses e estão há 90 dias ou mais sem
              compras.
            </p>
          </div>
        )}
        <div className="flex items-center gap-3 text-[12px]">
          <span className="font-medium text-[var(--bi-foreground)]">
            Total na lista:{" "}
            <strong className="tabular-nums" style={{ fontFamily: MONO }}>
              {w.totalClientes}
            </strong>
          </span>
          <span className="text-[var(--bi-line)]">·</span>
          <span className="text-[var(--bi-muted-foreground)]">
            Histórico 12m:{" "}
            <strong
              className="text-[var(--bi-foreground)] tabular-nums"
              style={{ fontFamily: MONO }}
            >
              {brl(w.valorTotal12m)}
            </strong>
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--bi-line)] text-[12px] uppercase tracking-wider text-[var(--bi-soft-foreground)]">
              <th className="py-2 pr-3 font-medium">Cliente</th>
              <th className="py-2 px-3 font-medium">Última compra</th>
              <th className="py-2 px-3 font-medium text-right">Sem comprar</th>
              <th className="py-2 px-3 font-medium text-right">Valor 12m</th>
              <th className="py-2 pl-3 font-medium text-center">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--bi-line)]/50">
            {w.itens.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-[var(--bi-muted-foreground)]">
                  Nenhum cliente ativo sem comprar há 90 dias ou mais no recorte selecionado.
                </td>
              </tr>
            ) : (
              w.itens.map((item) => {
                const foiCopiado = copiadoId === item.cliente_id;
                return (
                  <tr
                    key={item.cliente_id}
                    className="hover:bg-[var(--bi-panel)]/50 transition-colors"
                  >
                    <td className={`${py} pr-3 font-medium text-[var(--bi-foreground)]`}>
                      {item.cliente}
                    </td>
                    <td
                      className={`${py} px-3 tabular-nums whitespace-nowrap text-[var(--bi-muted-foreground)]`}
                      style={{ fontFamily: MONO }}
                    >
                      {formataData(item.ultima_compra)}
                    </td>
                    <td className={`${py} px-3 text-right`}>
                      <span
                        className="inline-block rounded px-1.5 py-0.5 text-[12px] font-semibold tabular-nums text-[var(--bi-amber)] bg-[var(--bi-amber)]/10"
                        style={{ fontFamily: MONO }}
                      >
                        {item.dias_sem_comprar} dias
                      </span>
                    </td>
                    <td
                      className={`${py} px-3 text-right tabular-nums font-medium whitespace-nowrap text-[var(--bi-foreground)]`}
                      style={{ fontFamily: MONO }}
                    >
                      {brl(item.valor_12m)}
                    </td>
                    <td className={`${py} pl-3`}>
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => copiarNome(item.cliente_id, item.cliente)}
                          title="Copiar nome do cliente"
                          {...(compacto ? { "aria-label": `Copiar nome de ${item.cliente}` } : {})}
                          className="flex h-7 items-center gap-1 rounded border border-[var(--bi-line)] px-2 text-[12px] font-medium text-[var(--bi-muted-foreground)] hover:border-[var(--bi-primary)] hover:text-[var(--bi-foreground)] transition-colors"
                        >
                          {foiCopiado ? (
                            <>
                              <Check size={12} className="text-[var(--bi-ok)]" />
                              {!compacto && <span>Copiado</span>}
                            </>
                          ) : (
                            <>
                              <Copy size={12} />
                              {!compacto && <span>Copiar</span>}
                            </>
                          )}
                        </button>
                        {contatoOk && (
                          <BotoesDeContato
                            nome={item.cliente}
                            ligar={item.ligar ?? null}
                            whats={item.whats ?? null}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
