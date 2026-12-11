import * as React from "react";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { FinCard, FinRotulo } from "@/components/mdi/fin/FinKit";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  consolidarFila,
  desfazerConsolidacao,
  ler,
  mensagemDoErro,
  normalizarErro,
  previaConsolidacao,
  type AvisoPedido,
  type PedidoDaPreviaConsolidacao,
  type PedidoGravado,
  type PreviaDaConsolidacao,
} from "@/lib/pedido/api";

/* ============================================================
   ConsolidacaoDialog (D-31, C2/C3) — a CONFIRMAÇÃO de «Consolidar» (na Fila de consolidação) e de «Desfazer
   consolidação» (no detalhe do pedido mestre). Tudo o que aparece vem pronto do servidor: a prévia (mestre, origens,
   total, mínimo, a frase do que acontece) e os avisos depois. A tela NÃO calcula nada e não decide quem é o mestre.
   O «Consolidar» devolve ao servidor a LISTA EXATA da prévia (pedido + versão): se a fila mudou, ele recusa (409).
   ============================================================ */

type Linha = PedidoDaPreviaConsolidacao & Record<string, unknown>;
const GRADE_CONSOL = chaveGrade("pedido-consolidar");

const COLUNAS: DbGridCol<Linha>[] = [
  {
    key: "pedido",
    label: "Pedido",
    w: 120,
    render: (p) => <span className="pv1-mono">{p.pedido}</span>,
  },
  {
    key: "papel",
    label: "Fica como",
    w: 200,
    flex: true,
    render: (p) =>
      p.papel === "mestre" ? (
        <b className="pv1-v--teal">Recebe os itens (mais antigo)</b>
      ) : (
        <span>Consolidado no mais antigo</span>
      ),
  },
  { key: "data", label: "Data", w: 100, render: (p) => <span className="pv1-mono">{p.data}</span> },
  {
    key: "itens",
    label: "Itens",
    w: 70,
    align: "right",
    render: (p) => <span className="pv1-mono">{p.itens}</span>,
  },
  {
    key: "total",
    label: "Total",
    w: 120,
    align: "right",
    render: (p) => <span className="pv1-mono">{p.total_txt}</span>,
  },
];

function Avisos({ avisos }: { avisos: AvisoPedido[] }) {
  return (
    <>
      {avisos.map((a, i) => (
        <p key={`${a.codigo}-${i}`} className="pv1-modal__aviso">
          {a.mensagem}
        </p>
      ))}
    </>
  );
}

function Moldura({
  titulo,
  rotulo,
  onFechar,
  testid,
  children,
}: {
  titulo: string;
  rotulo: string;
  onFechar: () => void;
  testid: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
      data-testid={testid}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onFechar();
        }
      }}
    >
      <FinCard className="pv1-modal__cartao pv1-modal__cartao--largo">
        <FinRotulo>{rotulo}</FinRotulo>
        <h2 className="pv1-modal__titulo">{titulo}</h2>
        {children}
      </FinCard>
    </div>
  );
}

/** «Consolidar» a fila de um cliente × indústria: prévia do servidor → confirma → o mestre gravado. */
export function ConsolidarDialog({
  cliente,
  industria,
  onFechar,
  onConsolidado,
  onAbrirPedido,
}: {
  cliente: number;
  industria: number;
  onFechar: () => void;
  onConsolidado: (mestre: PedidoGravado) => void;
  onAbrirPedido: (pedido: string, industria: number) => void;
}) {
  const [previa, setPrevia] = React.useState<PreviaDaConsolidacao | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [executando, setExecutando] = React.useState(false);
  const [feito, setFeito] = React.useState<PedidoGravado | null>(null);
  const cancelar = React.useRef<HTMLButtonElement>(null);

  const carregar = React.useCallback(async () => {
    setErro(null);
    try {
      setPrevia(await previaConsolidacao(cliente, industria));
    } catch (e) {
      setPrevia(null);
      setErro(mensagemDoErro(normalizarErro(e)));
    }
  }, [cliente, industria]);

  React.useEffect(() => {
    void carregar();
    cancelar.current?.focus();
  }, [carregar]);

  const confirmar = async () => {
    if (!previa || executando || feito) return;
    setExecutando(true);
    setErro(null);
    try {
      const m = await consolidarFila(previa);
      setFeito(m);
      onConsolidado(m);
    } catch (e) {
      const n = normalizarErro(e);
      setErro(mensagemDoErro(n));
      if (n.status === 409) void carregar(); // a fila mudou: a prévia nova aparece no lugar
    } finally {
      setExecutando(false);
    }
  };

  const titulo = "Consolidar a fila";
  return (
    <Moldura
      titulo={titulo}
      rotulo={
        previa
          ? `${previa.cliente_nome || `Cliente ${previa.cliente}`} · ${previa.industria_nome}`
          : "Fila de consolidação"
      }
      onFechar={onFechar}
      testid="ped-consolidar-dialogo"
    >
      {!previa && !erro && <p className="pv1-modal__texto">Conferindo a fila…</p>}
      {previa && !feito && (
        <>
          <p className="pv1-modal__texto" data-testid="ped-consolidar-texto">
            {previa.texto}
          </p>
          <div className="fin-grade pv1-consol__grade" data-testid="ped-consolidar-grade">
            <DbGrid<Linha>
              cols={COLUNAS}
              rows={previa.pedidos as Linha[]}
              rowKey={(p) => p.pedido}
              storageKey={GRADE_CONSOL}
              rowHeight={34}
              emptyText="Nenhum pedido na fila deste cliente × indústria."
              headerClassName="fin-grade__cab"
              ariaLabel="Pedidos que entram na consolidação"
            />
          </div>
          <p className="pv1-modal__texto pv1-consol__totais" data-testid="ped-consolidar-totais">
            Total da fila <b className="pv1-mono">{previa.total_txt}</b> · mínimo da indústria{" "}
            <b className="pv1-mono">{previa.minimo_txt}</b>
          </p>
          {previa.motivo && (
            <p className="pv1-modal__erro" role="note" data-testid="ped-consolidar-motivo">
              {previa.motivo}
            </p>
          )}
        </>
      )}
      {erro && (
        <p className="pv1-modal__erro" role="alert" data-testid="ped-consolidar-erro">
          {erro}
        </p>
      )}
      {feito && (
        <div className="pv1-modal__ok" role="status" data-testid="ped-consolidar-feito">
          <p>
            Pedido {feito.ped_pedido} consolidado: {feito.consolidacao?.texto ?? ""}
          </p>
          <Avisos avisos={feito.avisos} />
        </div>
      )}
      <div className="pv1-modal__botoes">
        {!feito ? (
          <>
            <button
              ref={cancelar}
              type="button"
              className="fin-btn"
              onClick={onFechar}
              disabled={executando}
              data-testid="ped-consolidar-cancelar"
            >
              Cancelar
            </button>
            <button
              type="button"
              className="fin-btn fin-btn--cheio"
              onClick={() => void confirmar()}
              disabled={executando || !previa?.pode_consolidar}
              title={previa?.motivo ?? undefined}
              data-testid="ped-consolidar-confirmar"
            >
              {executando ? "Aguarde…" : "Consolidar"}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="fin-btn"
              onClick={() => onAbrirPedido(feito.ped_pedido, feito.ped_industria)}
              data-testid="ped-consolidar-abrir"
            >
              Abrir pedido {feito.ped_pedido}
            </button>
            <button
              type="button"
              className="fin-btn fin-btn--cheio"
              onClick={onFechar}
              data-testid="ped-consolidar-fechar"
            >
              Fechar
            </button>
          </>
        )}
      </div>
    </Moldura>
  );
}

/** «Desfazer consolidação» no MESTRE: as origens voltam à fila (texto do servidor; a regra é dele). */
export function DesfazerConsolidacaoDialog({
  pedido,
  industria,
  origens,
  onFechar,
  onFeito,
}: {
  pedido: string;
  industria: number;
  origens: string[];
  onFechar: () => void;
  onFeito: () => void;
}) {
  const [motivo, setMotivo] = React.useState("");
  const [executando, setExecutando] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);
  const [feito, setFeito] = React.useState<PedidoGravado | null>(null);
  const cancelar = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    cancelar.current?.focus();
  }, []);

  const confirmar = async () => {
    if (executando || feito) return;
    setExecutando(true);
    setErro(null);
    try {
      const atual = await ler(pedido, industria); // a versão de agora (If-Match)
      const r = await desfazerConsolidacao(
        pedido,
        industria,
        atual.versao,
        motivo.trim() || undefined,
      );
      setFeito(r);
      onFeito();
    } catch (e) {
      setErro(mensagemDoErro(normalizarErro(e)));
    } finally {
      setExecutando(false);
    }
  };

  const lista = origens.join(", ");
  return (
    <Moldura
      titulo="Desfazer consolidação"
      rotulo={`Pedido ${pedido}`}
      onFechar={onFechar}
      testid="ped-desfazer-dialogo"
    >
      {!feito && (
        <>
          <p className="pv1-modal__texto">
            O pedido {pedido} devolve os itens que recebeu de {lista} e volta à fila (Aguardando
            consolidação), com a data de antes. {origens.length === 1 ? "O pedido" : "Os pedidos"}{" "}
            {lista} {origens.length === 1 ? "volta" : "voltam"} à fila como estava
            {origens.length === 1 ? "" : "m"}.
          </p>
          <p className="pv1-modal__texto">
            Enquanto estiverem na fila, nenhum deles conta como venda.
          </p>
          <label className="pv1-modal__campo">
            <span>Motivo (opcional)</span>
            <input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} />
          </label>
        </>
      )}
      {erro && (
        <p className="pv1-modal__erro" role="alert" data-testid="ped-desfazer-erro">
          {erro}
        </p>
      )}
      {feito && (
        <div className="pv1-modal__ok" role="status" data-testid="ped-desfazer-feito">
          <p>Consolidação desfeita.</p>
          <Avisos avisos={feito.avisos} />
        </div>
      )}
      <div className="pv1-modal__botoes">
        {!feito ? (
          <>
            <button
              ref={cancelar}
              type="button"
              className="fin-btn"
              onClick={onFechar}
              disabled={executando}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="fin-btn pv1-acao pv1-m--vermelho"
              onClick={() => void confirmar()}
              disabled={executando}
              data-testid="ped-desfazer-confirmar"
            >
              {executando ? "Aguarde…" : "Desfazer consolidação"}
            </button>
          </>
        ) : (
          <button type="button" className="fin-btn fin-btn--cheio" onClick={onFechar}>
            Fechar
          </button>
        )}
      </div>
    </Moldura>
  );
}
