import * as React from "react";
import { Layers, RefreshCw } from "lucide-react";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { FinHero, FinRaiz, FinTitulo } from "@/components/mdi/fin/FinKit";
import { useMdi } from "@/lib/mdi";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  filaConsolidacao,
  mensagemDoErro,
  normalizarErro,
  type FilaDeConsolidacao,
  type GrupoDaFila,
} from "@/lib/pedido/api";
import { TAM_EDITOR } from "./tema";
import { ConsolidarDialog } from "./ConsolidacaoDialog";
import "./pedidos-fin.css";

/* ============================================================
   FilaConsolidacaoWindow (C1/C2 da consolidação, D-31) — os pedidos em «Aguardando consolidação» (situação Q), agrupados
   por cliente × indústria, com o total do grupo contra o pedido mínimo da indústria. «Consolidar» (C2) abre a PRÉVIA do
   servidor e confirma em cima dela (o mais antigo recebe os itens e vira pedido; os outros ficam «Consolidado em outro
   pedido»). Só texto do servidor (total, mínimo, quanto falta e o veredito vêm prontos): nenhuma conta aqui.
   ============================================================ */

type Linha = { [K in keyof GrupoDaFila]: GrupoDaFila[K] };

const GRADE_FILA = chaveGrade("pedido-fila");

export function FilaConsolidacaoWindow(): React.ReactElement {
  const { openWindow } = useMdi();
  const [fila, setFila] = React.useState<FilaDeConsolidacao | null>(null);
  const [carregando, setCarregando] = React.useState(true);
  const [erro, setErro] = React.useState<string | null>(null);
  const [sel, setSel] = React.useState<string | null>(null);
  const [consolidando, setConsolidando] = React.useState<Linha | null>(null);

  const carregar = React.useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      setFila(await filaConsolidacao());
    } catch (e) {
      setFila(null);
      setErro(mensagemDoErro(normalizarErro(e)));
    } finally {
      setCarregando(false);
    }
  }, []);

  React.useEffect(() => {
    void carregar();
  }, [carregar]);

  const abrir = React.useCallback(
    (g: Linha) => {
      const pedido = g.numeros[0];
      if (!pedido) return;
      openWindow("pedido-visualizar", {
        size: TAM_EDITOR,
        ctx: { pedido, industria: g.industria },
      });
    },
    [openWindow],
  );

  const colunas = React.useMemo<DbGridCol<Linha>[]>(
    () => [
      {
        key: "cliente_nome",
        label: "Cliente",
        w: 200,
        flex: true,
        sortVal: (g) => g.cliente_nome,
        render: (g) => (
          <span>
            <b>{g.cliente_nome || `Cliente ${g.cliente}`}</b>
          </span>
        ),
      },
      {
        key: "industria_nome",
        label: "Indústria",
        w: 150,
        sortVal: (g) => g.industria_nome,
        render: (g) => <span>{g.industria_nome || `Indústria ${g.industria}`}</span>,
      },
      {
        key: "pedidos",
        label: "Pedidos",
        w: 190,
        align: "right",
        sortVal: (g) => g.pedidos,
        render: (g) => (
          <span className="pv1-mono" title={g.numeros.join(", ")}>
            {g.pedidos} · desde {g.mais_antigo}
          </span>
        ),
      },
      {
        key: "total",
        label: "Total da fila",
        w: 120,
        align: "right",
        /* texto decimal não negativo com zeros à esquerda: ordena sem conta na tela */
        sortVal: (g) => g.total.padStart(18, "0"),
        render: (g) => <span className="pv1-mono">{g.total_txt}</span>,
      },
      {
        key: "minimo",
        label: "Pedido mínimo",
        w: 140,
        align: "right",
        sortVal: (g) => (g.minimo ?? "0").padStart(18, "0"),
        render: (g) => <span className="pv1-mono">{g.minimo_txt}</span>,
      },
      {
        key: "situacao",
        label: "Situação",
        w: 270,
        sortVal: (g) => (g.pode_consolidar ? 1 : 0),
        render: (g) => (
          <span
            className={g.pode_consolidar ? "pv1-v--teal" : "pv1-v--ambar"}
            data-testid="fila-situacao"
          >
            {g.situacao}
          </span>
        ),
      },
    ],
    [],
  );

  const selecionado = fila?.grupos.find((g) => g.chave === sel) ?? null;

  return (
    <FinRaiz className="fin-janela pv1 pv1-rasc" data-testid="ped-fila-janela">
      <FinHero compacto>
        <div className="pv1-lista__heroi">
          <FinTitulo as="h1" teal texto="Fila de *consolidação*" className="text-[22px]" />
          <div className="pv1-lista__heroi-acoes">
            <button
              type="button"
              className="fin-btn fin-btn--cheio"
              onClick={() => selecionado && setConsolidando(selecionado)}
              disabled={!selecionado?.pode_consolidar}
              title={
                !selecionado
                  ? "Selecione um grupo da fila"
                  : selecionado.pode_consolidar
                    ? "Ver a prévia e consolidar este grupo"
                    : selecionado.situacao
              }
              data-testid="ped-fila-consolidar"
            >
              <Layers size={14} aria-hidden /> Consolidar
            </button>
            <button
              type="button"
              className="fin-btn"
              onClick={() => void carregar()}
              title="Atualizar a fila"
              data-testid="ped-fila-atualizar"
            >
              <RefreshCw size={14} aria-hidden /> Atualizar
            </button>
          </div>
        </div>
      </FinHero>
      <p className="pv1-modal__texto pv1-rasc__nota" data-testid="ped-fila-aviso">
        {fila?.aviso ??
          "Pedidos na fila ainda não são venda: ficam fora das suas vendas até serem consolidados."}{" "}
        Selecione um grupo e use «Consolidar»: o pedido mais antigo recebe os itens dos outros.
      </p>
      {erro && (
        <p className="pv1-modal__erro" role="alert" data-testid="ped-fila-erro">
          {erro}
        </p>
      )}
      {fila?.truncado && (
        <p className="pv1-modal__texto pv1-rasc__nota">
          Mostrando os {fila.limite} grupos mais antigos.
        </p>
      )}
      <div className="fin-grade pv1-rasc__grade" data-testid="ped-fila-grade">
        <DbGrid<Linha>
          cols={colunas}
          rows={fila?.grupos ?? []}
          rowKey={(g) => g.chave}
          storageKey={GRADE_FILA}
          rowHeight={38}
          isLoading={carregando}
          emptyText={fila?.vazio ?? "Nenhum pedido aguardando consolidação."}
          headerClassName="fin-grade__cab"
          ariaLabel="Fila de consolidação de pedidos"
          selectedKey={sel ?? undefined}
          onRowClick={(g) => setSel(g.chave)}
          onRowDoubleClick={(g) => abrir(g)}
        />
      </div>
      {consolidando && (
        <ConsolidarDialog
          key={consolidando.chave}
          cliente={consolidando.cliente}
          industria={consolidando.industria}
          onFechar={() => setConsolidando(null)}
          onConsolidado={() => void carregar()}
          onAbrirPedido={(pedido, industria) => {
            setConsolidando(null);
            openWindow("pedido-visualizar", { size: TAM_EDITOR, ctx: { pedido, industria } });
          }}
        />
      )}
    </FinRaiz>
  );
}
