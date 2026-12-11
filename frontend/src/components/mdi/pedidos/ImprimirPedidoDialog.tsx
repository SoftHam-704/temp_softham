import * as React from "react";
import { FileSpreadsheet, Printer } from "lucide-react";
import { FinCard, FinRotulo } from "@/components/mdi/fin/FinKit";
import {
  MODELOS_IMPRESSAO,
  ORDENS_IMPRESSAO,
  modeloPorNumero,
  type OrdemImpressao,
} from "@/lib/pedido/modelosImpressao";
import { carregarPreferencias } from "@/lib/pedido/preferencias";
import {
  lerImpressao,
  mensagemDaImpressao,
  type FolhaDoPedido,
  type OpcoesDeImpressao,
} from "@/lib/pedido/impressao";
import { baixarExcelDoPedido } from "@/lib/planilhas/pedidoExcel";
import { FolhaPedidoV1 } from "./FolhaPedidoV1";

/* ============================================================
   «Imprimir pedido» (raspa R2, item 4) — o diálogo do V1 (`RepOne/src/modules/pedidos/pages/PrintOrderDialog.tsx`) com NOME
   nos modelos (estranheza C.4: no V1 eram só números), ordenação Digitação/Código/Alfabética (:126-130), «Separar por grupo
   de produto» (`par_separalinhas`, `PedidosPage.tsx:1473`) e o Excel com «Incluir código interno (SAP)» (:197-208, marcado
   por padrão). Abre no modelo padrão do usuário (`par_pedidopadrao`, `PedidosPage.tsx:1466-1476`); a escolha feita aqui não
   é gravada (como o V1). A folha e o Excel vêm PRONTOS do servidor; a tela não calcula nada.
   ============================================================ */

export interface AlvoImpressao {
  pedido: string;
  industria: number;
}

export function ImprimirPedidoDialog({
  alvo,
  onFechar,
}: {
  alvo: AlvoImpressao;
  onFechar: () => void;
}) {
  const [modelo, setModelo] = React.useState<number | null>(null);
  const [aviso, setAviso] = React.useState("");
  const [ordem, setOrdem] = React.useState<OrdemImpressao>("digitacao");
  const [separar, setSeparar] = React.useState(false);
  const [sap, setSap] = React.useState(true);
  const [ocupado, setOcupado] = React.useState<"" | "imprimir" | "excel">("");
  const [erro, setErro] = React.useState("");
  const [folha, setFolha] = React.useState<FolhaDoPedido | null>(null);
  const primeiro = React.useRef<HTMLSelectElement>(null);

  /* o padrão do usuário: modelo e «separar por grupo» (uma carga; falha = padrões do V1) */
  React.useEffect(() => {
    let vivo = true;
    void carregarPreferencias().then((p) => {
      if (!vivo) return;
      const m = modeloPorNumero(p.pedidoPadrao);
      setModelo(m.numero);
      setSeparar(p.separaLinhas);
      if (m.numero !== p.pedidoPadrao) {
        setAviso(
          `O seu modelo padrão (${p.pedidoPadrao}) ainda não existe no RepOne novo: abrimos no «${m.nome}».`,
        );
      }
    });
    return () => {
      vivo = false;
    };
  }, []);
  React.useEffect(() => {
    if (modelo !== null) primeiro.current?.focus();
  }, [modelo]);

  const opcoes = (): OpcoesDeImpressao => ({ modelo: modelo ?? 13, ordem, separar });

  const imprimir = async () => {
    setErro("");
    setOcupado("imprimir");
    try {
      const r = await lerImpressao(alvo.pedido, alvo.industria, opcoes());
      setFolha(r.folha);
    } catch (e) {
      setErro(mensagemDaImpressao(e));
      setOcupado("");
    }
  };

  const excel = async () => {
    setErro("");
    setOcupado("excel");
    try {
      const r = await lerImpressao(alvo.pedido, alvo.industria, opcoes());
      await baixarExcelDoPedido(r.excel, sap);
    } catch (e) {
      setErro(mensagemDaImpressao(e));
    } finally {
      setOcupado("");
    }
  };

  const escolhido = modelo !== null ? modeloPorNumero(modelo) : null;
  return (
    <div
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Imprimir pedido"
      data-testid="ped-imprimir-dialogo"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onFechar();
        }
      }}
    >
      <FinCard className="pv1-modal__cartao pv1-imp">
        <FinRotulo>Pedido {alvo.pedido}</FinRotulo>
        <h2 className="pv1-modal__titulo">Imprimir pedido</h2>
        {modelo === null ? (
          <p className="pv1-modal__texto">Carregando o seu padrão…</p>
        ) : (
          <>
            <div className="pv1-imp__modelos" role="radiogroup" aria-label="Modelo de impressão">
              {MODELOS_IMPRESSAO.map((m) => (
                <label
                  key={m.numero}
                  className={`pv1-imp__modelo ${m.numero === modelo ? "pv1-imp__modelo--on" : ""}`}
                  data-testid={`ped-imprimir-modelo-${m.numero}`}
                >
                  <input
                    type="radio"
                    name="modelo"
                    checked={m.numero === modelo}
                    onChange={() => setModelo(m.numero)}
                  />
                  <span className="pv1-imp__nome">
                    {m.nome} <span className="pv1-mute">(modelo {m.numero})</span>
                  </span>
                  <span className="pv1-imp__desc">{m.descricao}</span>
                </label>
              ))}
            </div>
            {aviso && <p className="pv1-modal__aviso">{aviso}</p>}
            <div className="pv1-imp__linha">
              <label className="pv1-modal__campo">
                <span>Ordem dos itens</span>
                <select
                  ref={primeiro}
                  value={ordem}
                  onChange={(e) => setOrdem(e.target.value as OrdemImpressao)}
                  data-testid="ped-imprimir-ordem"
                >
                  {ORDENS_IMPRESSAO.map((o) => (
                    <option key={o.valor} value={o.valor}>
                      {o.rotulo}
                    </option>
                  ))}
                </select>
              </label>
              <label className="pv1-imp__check">
                <input
                  type="checkbox"
                  checked={separar}
                  onChange={(e) => setSeparar(e.target.checked)}
                  data-testid="ped-imprimir-separar"
                />
                Separar por grupo de produto
              </label>
            </div>
            <label className="pv1-imp__check">
              <input
                type="checkbox"
                checked={sap}
                onChange={(e) => setSap(e.target.checked)}
                data-testid="ped-imprimir-sap"
              />
              No Excel, incluir o código interno (SAP) — para importar no portal da fábrica
            </label>
          </>
        )}
        {erro && (
          <p className="pv1-modal__erro" role="alert" data-testid="ped-imprimir-erro">
            {erro}
          </p>
        )}
        <div className="pv1-modal__botoes">
          <button
            type="button"
            className="fin-btn"
            onClick={onFechar}
            data-testid="ped-imprimir-fechar"
          >
            Fechar
          </button>
          <button
            type="button"
            className="fin-btn"
            disabled={modelo === null || ocupado !== ""}
            onClick={() => void excel()}
            data-testid="ped-imprimir-excel"
          >
            <FileSpreadsheet size={14} aria-hidden />
            {ocupado === "excel" ? "Gerando…" : "Excel"}
          </button>
          <button
            type="button"
            className="fin-btn fin-btn--cheio"
            disabled={modelo === null || ocupado !== ""}
            onClick={() => void imprimir()}
            data-testid="ped-imprimir-ok"
            title={escolhido ? `Imprimir no modelo «${escolhido.nome}» (ou salvar em PDF)` : ""}
          >
            <Printer size={14} aria-hidden />
            {ocupado === "imprimir" ? "Montando…" : "Imprimir / PDF"}
          </button>
        </div>
      </FinCard>
      {folha && (
        <FolhaPedidoV1
          folha={folha}
          onImpresso={() => {
            setFolha(null);
            setOcupado("");
          }}
        />
      )}
    </div>
  );
}
