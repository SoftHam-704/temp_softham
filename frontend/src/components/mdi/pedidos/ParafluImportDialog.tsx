import * as React from "react";
import { AlertTriangle, CheckCircle2, Download, FileUp, Loader2 } from "lucide-react";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { FinCard, FinRotulo } from "@/components/mdi/fin/FinKit";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  baixarErrosDoParaflu,
  importarParaflu,
  previaDoParaflu,
  validarArquivoParaflu,
  type NotaDaPrevia,
  type PreviaDoParaflu,
  type ResultadoDoParaflu,
} from "@/lib/pedido/paraflu";

/* ============================================================
   ParafluImportDialog — «Faturamento PARAFLU» (LAG): carga do relatório de faturamento do portal da indústria. PORTE FIEL
   do V1 (decisão do Hamilton, 01/12/2026): o servidor cria/atualiza o pedido F de cada nota, com as mesmas regras e mensagens
   do V1. A tela só escolhe o arquivo, mostra a PRÉVIA por nota (nada gravado), confirma e mostra o resultado, com a lista de
   erros exportável. Cabe em 1366x768.
   ============================================================ */

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

type Linha = NotaDaPrevia & { chave: string };

const COLS: DbGridCol<Linha>[] = [
  { key: "documento", label: "Documento", w: 120, mono: true },
  { key: "periodo", label: "Período", w: 84, mono: true },
  { key: "cnpj", label: "CNPJ", w: 150, mono: true },
  { key: "pedidoCompra", label: "Pedido de compra", w: 130 },
  {
    key: "qtdItens",
    label: "Linhas",
    w: 70,
    align: "right",
    tabular: true,
    sortVal: (r) => r.qtdItens,
  },
  {
    key: "totalFat",
    label: "Faturado",
    w: 120,
    align: "right",
    tabular: true,
    sortVal: (r) => r.totalFat,
    render: (r) => brl(r.totalFat),
  },
  {
    key: "dataPrevista",
    label: "Data do pedido",
    w: 110,
    render: (r) =>
      r.periodoValido ? (
        (r.dataPrevista ?? "").split("-").reverse().join("/")
      ) : (
        <span className="text-risk">período inválido</span>
      ),
  },
];

type Etapa =
  | { tipo: "escolher" }
  | { tipo: "lendo"; nome: string }
  | { tipo: "previa"; nome: string; previa: PreviaDoParaflu }
  | { tipo: "importando"; nome: string }
  | { tipo: "pronto"; resultado: ResultadoDoParaflu };

export function ParafluImportDialog({
  onFechar,
  onImportado,
}: {
  onFechar: () => void;
  /** a importação gravou: a lista de pedidos se atualiza */
  onImportado?: () => void;
}) {
  const [etapa, setEtapa] = React.useState<Etapa>({ tipo: "escolher" });
  const [erro, setErro] = React.useState<string | null>(null);
  const [confirmando, setConfirmando] = React.useState(false);
  const arquivo = React.useRef<File | null>(null);
  const entrada = React.useRef<HTMLInputElement>(null);

  const escolher = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const invalido = validarArquivoParaflu(f.name, f.size);
    if (invalido) {
      setErro(invalido);
      return;
    }
    setErro(null);
    arquivo.current = f;
    setEtapa({ tipo: "lendo", nome: f.name });
    try {
      setEtapa({ tipo: "previa", nome: f.name, previa: await previaDoParaflu(f) });
    } catch (x) {
      setErro((x as Error).message);
      setEtapa({ tipo: "escolher" });
    }
  };

  const importar = async () => {
    const f = arquivo.current;
    if (!f || etapa.tipo !== "previa") return;
    setConfirmando(false);
    setErro(null);
    setEtapa({ tipo: "importando", nome: etapa.nome });
    try {
      const r = await importarParaflu(f);
      setEtapa({ tipo: "pronto", resultado: r });
      if ((r.inserted ?? 0) + (r.updated ?? 0) > 0) onImportado?.();
    } catch (x) {
      setErro((x as Error).message);
      setEtapa({ tipo: "escolher" });
    }
  };

  const linhas = React.useMemo<Linha[]>(
    () =>
      etapa.tipo === "previa"
        ? etapa.previa.data.map((n) => ({ ...n, chave: `${n.documento}|${n.periodo}` }))
        : [],
    [etapa],
  );

  const previa = etapa.tipo === "previa" ? etapa.previa : null;
  const bloqueado = !!previa && previa.semPeriodo > 0;

  return (
    <div
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Faturamento PARAFLU"
      data-testid="paraflu-dialogo"
      onKeyDown={(e) => {
        if (e.key === "Escape" && etapa.tipo !== "importando") {
          e.stopPropagation();
          onFechar();
        }
      }}
    >
      <FinCard
        className="pv1-modal__cartao"
        style={{ width: "min(980px, 94vw)", maxHeight: "92vh" }}
      >
        <FinRotulo>Portais</FinRotulo>
        <h2 className="pv1-modal__titulo">Importar faturamento da PARAFLU</h2>

        {erro && (
          <p className="pv1-modal__erro" role="alert" data-testid="paraflu-erro">
            {erro}
          </p>
        )}

        {etapa.tipo === "escolher" && (
          <>
            <p className="pv1-modal__texto">
              Escolha a planilha de faturamento exportada do portal PARAFLU (.xlsx ou .xls, até 15
              MB). Você vê o resumo por nota antes de gravar qualquer coisa. Pedidos que já existem
              são atualizados e os novos são criados.
            </p>
            <input
              ref={entrada}
              type="file"
              accept=".xlsx,.xls"
              hidden
              onChange={escolher}
              data-testid="paraflu-arquivo"
            />
            <div className="pv1-modal__botoes">
              <button type="button" className="fin-btn" onClick={onFechar}>
                Fechar
              </button>
              <button
                type="button"
                className="fin-btn fin-btn--cheio"
                onClick={() => entrada.current?.click()}
              >
                <FileUp size={14} aria-hidden /> Escolher a planilha
              </button>
            </div>
          </>
        )}

        {(etapa.tipo === "lendo" || etapa.tipo === "importando") && (
          <p className="pv1-modal__texto" role="status" data-testid="paraflu-ocupado">
            <Loader2 className="inline h-4 w-4 animate-spin" aria-hidden />{" "}
            {etapa.tipo === "lendo" ? "Lendo" : "Importando"} {etapa.nome}… Não feche esta janela.
          </p>
        )}

        {previa && (
          <>
            <p className="pv1-modal__texto">
              <b data-testid="paraflu-notas">{previa.totalNFes}</b> nota(s) em{" "}
              <b>{previa.totalRows}</b> linha(s) · faturado <b>{brl(previa.totalFaturado)}</b>
              {" · "}
              <span className="pv1-mute">{etapa.tipo === "previa" ? etapa.nome : ""}</span>
            </p>
            {bloqueado && (
              <p className="pv1-modal__erro" role="alert" data-testid="paraflu-sem-periodo">
                <AlertTriangle className="inline h-4 w-4" aria-hidden /> {previa.semPeriodo} nota(s)
                sem Período válido (formato AA-MM). A importação será recusada até a planilha ser
                corrigida.
              </p>
            )}
            <div style={{ height: 300 }}>
              <DbGrid<Linha>
                cols={COLS}
                rows={linhas}
                rowKey={(r) => r.chave}
                storageKey={chaveGrade("paraflu-previa")}
                emptyText="A planilha não tem nenhuma nota."
                resetKey={etapa.tipo === "previa" ? etapa.nome : ""}
              />
            </div>
            <div className="pv1-modal__botoes">
              {confirmando ? (
                <>
                  <span className="pv1-modal__texto" style={{ margin: 0 }}>
                    Importar {previa.totalNFes} nota(s)? Pedidos existentes serão atualizados e os
                    novos, inseridos.
                  </span>
                  <button type="button" className="fin-btn" onClick={() => setConfirmando(false)}>
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="fin-btn fin-btn--cheio"
                    onClick={() => void importar()}
                    data-testid="paraflu-confirmar"
                  >
                    Confirmar e importar
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="fin-btn"
                    onClick={() => setEtapa({ tipo: "escolher" })}
                  >
                    Trocar planilha
                  </button>
                  <button
                    type="button"
                    className="fin-btn fin-btn--cheio"
                    disabled={bloqueado || previa.totalNFes === 0}
                    onClick={() => setConfirmando(true)}
                    data-testid="paraflu-importar"
                  >
                    Importar {previa.totalNFes} nota(s)
                  </button>
                </>
              )}
            </div>
          </>
        )}

        {etapa.tipo === "pronto" && (
          <>
            <p
              className={etapa.resultado.success ? "pv1-modal__texto" : "pv1-modal__erro"}
              role={etapa.resultado.success ? "status" : "alert"}
              data-testid="paraflu-resultado"
            >
              {etapa.resultado.success ? (
                <CheckCircle2 className="inline h-4 w-4" aria-hidden />
              ) : (
                <AlertTriangle className="inline h-4 w-4" aria-hidden />
              )}{" "}
              {etapa.resultado.message}
            </p>
            {etapa.resultado.success && (
              <p className="pv1-modal__texto">
                {etapa.resultado.totalNFes} nota(s) lidas · <b>{etapa.resultado.inserted}</b>{" "}
                pedidos novos · <b>{etapa.resultado.updated}</b> atualizados
                {etapa.resultado.errors?.length ? (
                  <>
                    {" · "}
                    <b className="text-attention" data-testid="paraflu-erros-qtd">
                      {etapa.resultado.errors.length}
                    </b>{" "}
                    nota(s) com erro
                  </>
                ) : null}
                .
              </p>
            )}
            {!!etapa.resultado.errors?.length && (
              <ul
                className="pv1-modal__texto"
                style={{ maxHeight: 160, overflow: "auto" }}
                data-testid="paraflu-erros"
              >
                {etapa.resultado.errors.slice(0, 12).map((e) => (
                  <li key={e.nfe + e.error}>
                    <b>{e.nfe}</b>: {e.error}
                  </li>
                ))}
                {etapa.resultado.errors.length > 12 && (
                  <li>… e mais {etapa.resultado.errors.length - 12} (baixe a lista).</li>
                )}
              </ul>
            )}
            <div className="pv1-modal__botoes">
              {!!etapa.resultado.errors?.length && (
                <button
                  type="button"
                  className="fin-btn"
                  onClick={() => void baixarErrosDoParaflu(etapa.resultado.errors!)}
                  data-testid="paraflu-baixar-erros"
                >
                  <Download size={14} aria-hidden /> Baixar lista de erros
                </button>
              )}
              <button type="button" className="fin-btn fin-btn--cheio" onClick={onFechar}>
                Fechar
              </button>
            </div>
          </>
        )}
      </FinCard>
    </div>
  );
}
