import { FinImpressao } from "@/components/mdi/fin/FinImpressao";
import {
  dataBR,
  textoParado,
  type ClienteDaViagem,
  type ParadaDaViagem,
} from "@/lib/roteiroViagem";
import { rotuloSituacao } from "@/lib/filaRisco";
import "../cliente-impressao.css";

/* ============================================================
   Folha do roteiro — o papel que o representante leva na viagem (F2 da revisão do itinerário, 04/12/2026).
   Mesmo PAPEL da casa (`FinImpressao`, o do pedido, da ficha e do Financeiro): só os clientes MARCADOS, agrupados por
   cidade na ordem do trajeto, com situação, última compra, quanto compraram a menos, telefone e o motivo.
   Tabelas = documento estático para o papel (exceção registrada em `gradeDbGrid.test.ts`): a tela usa DbGrid.
   ============================================================ */

const brl = (v: number) =>
  v > 0
    ? v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })
    : "—";

export function FolhaDoRoteiro({
  titulo,
  subtitulo,
  hoje,
  paradas,
  clientes,
  km,
}: {
  titulo: string;
  subtitulo: string;
  /** O «hoje» da base (AAAA-MM-DD): a situação é de quando os pedidos pararam de entrar. */
  hoje: string;
  /** Só as cidades com cliente marcado, na ordem do trajeto. */
  paradas: ParadaDaViagem[];
  /** Só os clientes marcados. */
  clientes: ClienteDaViagem[];
  km: number;
}) {
  return (
    <FinImpressao
      rotulo="Itinerário de visita"
      titulo={`Roteiro *${titulo}*`}
      subtitulo={subtitulo}
      periodo={`Situação com as vendas até ${dataBR(hoje)}`}
    >
      <style>{"@page { size: A4 landscape; margin: 10mm; }"}</style>
      {paradas.map((p, i) => {
        const daCidade = clientes.filter((c) => c.cidadeId === p.cidadeId);
        return (
          <section key={p.cidadeId} className="fin-doc__bloco">
            <h2 className="cli-imp__sec">
              {i + 1}. {p.cidade}/{p.uf} · {daCidade.length}{" "}
              {daCidade.length === 1 ? "cliente" : "clientes"}
            </h2>
            <table className="fin-rel">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Situação</th>
                  <th>Última compra</th>
                  <th style={{ textAlign: "right" }}>A menos no semestre</th>
                  <th>Telefone</th>
                  <th>Por quê</th>
                </tr>
              </thead>
              <tbody>
                {daCidade.map((c) => (
                  <tr key={c.clienteId}>
                    <td>
                      {c.clienteId} · {c.nome}
                    </td>
                    <td>{rotuloSituacao(c.situacao)}</td>
                    <td>
                      {dataBR(c.ultimaCompra)} ({textoParado(c)})
                    </td>
                    <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                      {brl(c.valorEmRisco)}
                    </td>
                    <td>{c.telefone ?? "—"}</td>
                    <td>{c.motivo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
      <p className="fin-doc__meta">
        {km > 0 ? `${km} km entre as cidades, em linha reta (a estrada é mais longa). ` : ""}
        Cada cidade está no centro do município; a ordem dentro da cidade é livre.
      </p>
    </FinImpressao>
  );
}
