import * as React from "react";
import { Eraser, FolderOpen, RefreshCw } from "lucide-react";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { FinHero, FinRaiz, FinTitulo } from "@/components/mdi/fin/FinKit";
import { useMdi } from "@/lib/mdi";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  mensagemDoErro,
  normalizarErro,
  rascunhoDescartar,
  rascunhosListar,
  type RascunhoResumo,
} from "@/lib/pedido/api";
import { fmtQuando } from "@/lib/pedido/formato";
import { rotuloDaOrigem } from "@/lib/pedido/troca";
import { TAM_EDITOR } from "./tema";
import "./pedidos-fin.css";

/* ============================================================
   RascunhosPedidoWindow (Onda 1 B2) — a LISTA dos rascunhos de pedido DO REP: cliente, indústria, origem (janela · duplicação ·
   importação · IRIS), quando e quantos itens. Abrir leva o rascunho para a janela do pedido; Descartar o tira da lista (a linha
   fica no banco como «descartado»; nada vira pedido). O rascunho que a IRIS preparou aparece aqui. O «Novo pedido» continua
   oferecendo o mais recente; esta lista é para quando há mais de um. Só texto do servidor: nenhuma conta.
   ============================================================ */

type Linha = { [K in keyof RascunhoResumo]: RascunhoResumo[K] };

const GRADE_RASCUNHOS = chaveGrade("pedido-rascunhos");

export function RascunhosPedidoWindow(): React.ReactElement {
  const { openWindow } = useMdi();
  const [linhas, setLinhas] = React.useState<Linha[]>([]);
  const [carregando, setCarregando] = React.useState(true);
  const [erro, setErro] = React.useState<string | null>(null);
  const [sel, setSel] = React.useState<string | null>(null);
  const [confirmando, setConfirmando] = React.useState<string | null>(null);
  const [descartando, setDescartando] = React.useState(false);

  const carregar = React.useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      setLinhas(await rascunhosListar());
    } catch (e) {
      setLinhas([]);
      setErro(mensagemDoErro(normalizarErro(e)));
    } finally {
      setCarregando(false);
    }
  }, []);

  React.useEffect(() => {
    void carregar();
  }, [carregar]);

  const abrir = React.useCallback(
    (r: Linha) => {
      openWindow("pedido-editor", {
        size: TAM_EDITOR,
        ctx:
          r.tipo === "edicao" && r.ped_pedido !== null && r.ped_industria !== null
            ? { pedido: r.ped_pedido, industria: r.ped_industria, rascunhoId: r.id }
            : { rascunhoId: r.id },
      });
    },
    [openWindow],
  );

  const descartar = React.useCallback(
    async (id: string): Promise<void> => {
      setDescartando(true);
      setErro(null);
      try {
        await rascunhoDescartar(id);
        setConfirmando(null);
        setSel((s) => (s === id ? null : s));
        await carregar();
      } catch (e) {
        setErro(mensagemDoErro(normalizarErro(e)));
      } finally {
        setDescartando(false);
      }
    },
    [carregar],
  );

  const colunas = React.useMemo<DbGridCol<Linha>[]>(
    () => [
      {
        key: "cliente_nome",
        label: "Cliente",
        w: 200,
        flex: true,
        sortVal: (r) => r.cliente_nome ?? "",
        render: (r) => (
          <span>
            <b>{r.cliente_nome ?? "Sem cliente ainda"}</b>
            {r.tipo === "edicao" && r.ped_pedido && (
              <span className="pv1-mute"> · edição do #{r.ped_pedido}</span>
            )}
          </span>
        ),
      },
      {
        key: "industria_nome",
        label: "Indústria",
        w: 150,
        sortVal: (r) => r.industria_nome ?? "",
        render: (r) => <span>{r.industria_nome ?? "—"}</span>,
      },
      {
        key: "origem",
        label: "Origem",
        w: 170,
        sortVal: (r) => rotuloDaOrigem(r.origem),
        render: (r) => <span>{rotuloDaOrigem(r.origem)}</span>,
      },
      {
        key: "itens",
        label: "Itens",
        w: 60,
        align: "right",
        sortVal: (r) => r.itens,
        render: (r) => <span className="pv1-mono">{r.itens}</span>,
      },
      {
        key: "atualizado_em",
        label: "Última alteração",
        w: 130,
        firstDir: -1,
        sortVal: (r) => r.atualizado_em,
        render: (r) => <span className="pv1-mono">{fmtQuando(r.atualizado_em) || "—"}</span>,
      },
      {
        key: "acoes",
        label: "",
        w: 232,
        sortable: false,
        render: (r) =>
          confirmando === r.id ? (
            <span className="pv1-rasc__confirma">
              <span className="pv1-mute">Descartar?</span>
              <button
                type="button"
                className="fin-btn pv1-acao pv1-m--vermelho"
                disabled={descartando}
                onClick={() => void descartar(r.id)}
                data-testid="ped-rasc-descartar-sim"
              >
                Sim, descartar
              </button>
              <button
                type="button"
                className="fin-btn"
                disabled={descartando}
                onClick={() => setConfirmando(null)}
              >
                Não
              </button>
            </span>
          ) : (
            <span className="pv1-rasc__confirma">
              <button
                type="button"
                className="fin-btn pv1-acao pv1-m--teal"
                onClick={() => abrir(r)}
                data-testid="ped-rasc-abrir"
              >
                <FolderOpen size={14} aria-hidden /> Abrir
              </button>
              <button
                type="button"
                className="fin-btn pv1-acao pv1-m--vermelho"
                onClick={() => setConfirmando(r.id)}
                data-testid="ped-rasc-descartar"
              >
                <Eraser size={14} aria-hidden /> Descartar
              </button>
            </span>
          ),
      },
    ],
    [confirmando, descartando, abrir, descartar],
  );

  return (
    <FinRaiz className="fin-janela pv1 pv1-rasc" data-testid="ped-rascunhos-janela">
      <FinHero compacto>
        <div className="pv1-lista__heroi">
          <FinTitulo as="h1" teal texto="Meus *rascunhos* de pedido" className="text-[22px]" />
          <div className="pv1-lista__heroi-acoes">
            <button
              type="button"
              className="fin-btn"
              onClick={() => void carregar()}
              title="Atualizar a lista"
              data-testid="ped-rasc-atualizar"
            >
              <RefreshCw size={14} aria-hidden /> Atualizar
            </button>
          </div>
        </div>
      </FinHero>
      <p className="pv1-modal__texto pv1-rasc__nota">
        Trabalho em andamento seu: ainda não é pedido (sem número, não vai à indústria). Os que a
        IRIS preparou e os de «Duplicar para outro cliente» aparecem aqui. Nada é apagado sozinho.
      </p>
      {erro && (
        <p className="pv1-modal__erro" role="alert" data-testid="ped-rasc-erro">
          {erro}
        </p>
      )}
      <div className="fin-grade pv1-rasc__grade" data-testid="ped-rasc-grade">
        <DbGrid<Linha>
          cols={colunas}
          rows={linhas}
          rowKey={(r) => r.id}
          storageKey={GRADE_RASCUNHOS}
          rowHeight={38}
          isLoading={carregando}
          emptyText="Você não tem rascunhos abertos."
          headerClassName="fin-grade__cab"
          ariaLabel="Meus rascunhos de pedido"
          selectedKey={sel ?? undefined}
          onRowClick={(r) => setSel(r.id)}
          onRowDoubleClick={(r) => abrir(r)}
        />
      </div>
    </FinRaiz>
  );
}
