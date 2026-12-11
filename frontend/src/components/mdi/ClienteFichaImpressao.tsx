import * as React from "react";
import { Loader2, Printer } from "lucide-react";
import { api } from "@/lib/api";
import { FinImpressao, useImpressao } from "@/components/mdi/fin/FinImpressao";
import { montarFichaImpressa, type Campo, type FichaImpressa } from "@/lib/clienteFichaImpressao";
import "./cliente-impressao.css";

/* ============================================================
   «Imprimir ficha» do cliente — Raspa R1 (30/11/2026). O V1 abria um pop-up com HTML próprio; aqui é o PAPEL da casa
   (`FinImpressao`, o mesmo do pedido e do Financeiro): botão → busca a ficha GRAVADA no servidor (cliente, contatos,
   indústrias e o nome do vendedor) → monta a folha → diálogo de imprimir/PDF do navegador. Só imprime o que está
   salvo: com alteração não gravada na ficha, o botão pede para salvar antes (não sai papel diferente da tela).
   Tabelas da folha = documento estático para o papel (exceção registrada em `gradeDbGrid.test.ts`).
   ============================================================ */

type Bruto = Record<string, unknown>;
const lista = (data: unknown): Bruto[] => {
  const d = (data as { data?: unknown } | null)?.data ?? data;
  return Array.isArray(d) ? (d as Bruto[]) : [];
};

export function BotaoImprimirFicha({
  clienteId,
  vendedorId,
  sujo,
}: {
  clienteId: string;
  vendedorId: string;
  /** a ficha tem alteração não gravada */
  sujo: boolean;
}) {
  const { imprimindo, imprimir } = useImpressao();
  const [ficha, setFicha] = React.useState<FichaImpressa | null>(null);
  const [lendo, setLendo] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);

  async function preparar() {
    setErro(null);
    setLendo(true);
    try {
      const [rc, rk, ri] = await Promise.all([
        api.get(`/clients/${clienteId}`),
        api.get(`/clients/${clienteId}/contacts`),
        api.get(`/clients/${clienteId}/industries`),
      ]);
      /* o nome do vendedor: a mesma lista do seletor da ficha; sem ela, a folha sai sem o nome (nunca o código cru) */
      let nomeVendedor = "";
      if (vendedorId) {
        const rv = await api.get("/aux/vendedores").catch(() => null);
        nomeVendedor = String(
          lista(rv?.data).find((v) => String(v.ven_codigo) === vendedorId)?.ven_nome ?? "",
        );
      }
      const cli = (rc.data?.data ?? rc.data ?? {}) as Bruto;
      setFicha(montarFichaImpressa(cli, lista(rk.data), lista(ri.data), nomeVendedor));
      imprimir();
    } catch {
      setErro("Não foi possível carregar a ficha para imprimir. Tente de novo.");
    } finally {
      setLendo(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={preparar}
        disabled={lendo || sujo}
        title={
          sujo
            ? "Salve a ficha antes de imprimir — a folha sai com o que está gravado"
            : "Imprimir a ficha completa (ou salvar em PDF)"
        }
        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] font-semibold text-foreground hover:bg-white/[0.08] focus:outline-none focus:ring-2 focus:ring-white/30 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {lendo ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        ) : (
          <Printer className="h-4 w-4" aria-hidden />
        )}
        Imprimir
      </button>
      {erro && (
        <span role="alert" className="text-[12.5px] text-risk">
          {erro}
        </span>
      )}
      {imprimindo && ficha && <FolhaDaFicha ficha={ficha} />}
    </>
  );
}

function Grade({ campos }: { campos: Campo[] }) {
  return (
    <dl className="cli-imp__dados">
      {campos.map(([rot, v]) => (
        <div key={rot}>
          <dt>{rot}</dt>
          <dd>{v || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function FolhaDaFicha({ ficha }: { ficha: FichaImpressa }) {
  return (
    <FinImpressao
      rotulo="Cadastros"
      titulo={`Ficha do cliente *${ficha.titulo}*`}
      subtitulo={`Código ${ficha.codigo} · ${ficha.situacao}`}
      periodo="Ficha completa"
    >
      <style>{"@page { size: A4 portrait; margin: 12mm; }"}</style>
      <section className="fin-doc__bloco">
        <h2 className="cli-imp__sec">Dados cadastrais</h2>
        <Grade campos={ficha.cadastrais} />
      </section>
      <section className="fin-doc__bloco">
        <h2 className="cli-imp__sec">Endereço</h2>
        <Grade campos={ficha.endereco} />
      </section>
      <section className="fin-doc__bloco">
        <h2 className="cli-imp__sec">Contato</h2>
        <Grade campos={ficha.contato} />
      </section>
      {ficha.cobranca.length > 0 && (
        <section className="fin-doc__bloco">
          <h2 className="cli-imp__sec">Cobrança</h2>
          <Grade campos={ficha.cobranca} />
        </section>
      )}
      <section className="fin-doc__bloco">
        <h2 className="cli-imp__sec">Contatos / pessoas</h2>
        <table className="fin-rel cli-imp__tab">
          <thead>
            <tr>
              <th>Nome</th>
              <th>Função</th>
              <th>Telefone</th>
              <th>E-mail</th>
              <th>Aniversário</th>
            </tr>
          </thead>
          <tbody>
            {ficha.contatos.length === 0 ? (
              <tr>
                <td colSpan={5} className="cli-imp__vazio">
                  Nenhum contato cadastrado
                </td>
              </tr>
            ) : (
              ficha.contatos.map((k, i) => (
                <tr key={`${k.nome}-${i}`}>
                  <td>{k.nome || "—"}</td>
                  <td>{k.funcao || "—"}</td>
                  <td>{k.telefone || "—"}</td>
                  <td>{k.email || "—"}</td>
                  <td>{k.aniversario || "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
      <section className="fin-doc__bloco">
        <h2 className="cli-imp__sec">Indústrias vinculadas</h2>
        <table className="fin-rel cli-imp__tab">
          <thead>
            <tr>
              <th>Indústria</th>
              <th>Tabela</th>
              <th>Prazo</th>
              <th>Frete</th>
              <th>Canal</th>
              <th>Comprador</th>
              <th>Transportadora</th>
              <th>Cód. na indústria</th>
            </tr>
          </thead>
          <tbody>
            {ficha.industrias.length === 0 ? (
              <tr>
                <td colSpan={8} className="cli-imp__vazio">
                  Nenhuma indústria vinculada
                </td>
              </tr>
            ) : (
              ficha.industrias.map((x, i) => (
                <tr key={`${x.industria}-${i}`}>
                  <td>{x.industria || "—"}</td>
                  <td>{x.tabela || "—"}</td>
                  <td>{x.prazo || "—"}</td>
                  <td>{x.frete || "—"}</td>
                  <td>{x.canal || "—"}</td>
                  <td>{x.comprador || "—"}</td>
                  <td>{x.transportadora || "—"}</td>
                  <td>{x.codigoNaIndustria || "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
      {ficha.observacao && (
        <section className="fin-doc__bloco">
          <h2 className="cli-imp__sec">Observação do pedido</h2>
          <p className="cli-imp__obs">{ficha.observacao}</p>
        </section>
      )}
    </FinImpressao>
  );
}
