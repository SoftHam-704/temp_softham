import * as React from "react";
import { FileWarning, Lock, LockOpen, ReceiptText, RefreshCw, X } from "lucide-react";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { FinCard, FinHero, FinRaiz, FinRotulo, FinTitulo } from "@/components/mdi/fin/FinKit";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  fecharCompetencia,
  lerContaCorrente,
  lerFila,
  lerNotas,
  mensagemDoErroDaConta,
  previaDoFechamento,
  reabrirCompetencia,
  type ContaCorrente,
  type FilaSemPercentual,
  type LinhaDaConta,
  type NotaDaApuracao,
  type NotaDaFila,
  type NotasDaCompetencia,
  type PreviaDoFechamento,
} from "@/lib/contaCorrente";
import "../pedidos/pedidos-fin.css";
import "./contaCorrente.css";

/* ============================================================
   ContaCorrenteRepresentadasWindow (P4, Financeiro, SÓ ADMINISTRADOR) — o que cada indústria deve ao escritório, mês a
   mês: apurado (valor das NOTAS × % da indústria, arredondado por nota) · faturado à indústria (NFS-e) · recebido ·
   a faturar · a receber. Competência aberta = prévia com o % de hoje; fechada = valor congelado (Fechar/Reabrir).
   A «fila sem %» mostra as notas que NÃO entram (marca e mostra; nada é inventado). Toda conta é do servidor: a tela só
   mostra o texto que vem pronto. Nunca aparece para o REP (menu e servidor barram).
   ============================================================ */

type Linha = LinhaDaConta & Record<string, unknown>;
type LinhaNota = NotaDaApuracao & Record<string, unknown>;
type LinhaFila = NotaDaFila & Record<string, unknown>;

const GRADE_CONTA = chaveGrade("fin-conta-corrente");
const GRADE_NOTAS = chaveGrade("fin-conta-corrente-notas");
const GRADE_FILA = chaveGrade("fin-conta-corrente-fila");

const ordemTexto = (t: string): string => {
  /* «-123.45» → chave ordenável sem conta: sinal + dígitos alinhados */
  const neg = t.startsWith("-");
  const [i, f = ""] = t.replace("-", "").split(".");
  const chave = `${(i ?? "").padStart(14, "0")}.${f.padEnd(2, "0")}`;
  return neg ? `0${chave}` : `1${chave}`;
};

const COLS: DbGridCol<Linha>[] = [
  {
    key: "industria_nome",
    label: "Indústria",
    w: 150,
    flex: true,
    sortVal: (l) => l.industria_nome,
    render: (l) => <b>{l.industria_nome}</b>,
  },
  {
    key: "competencia",
    label: "Mês",
    w: 90,
    sortVal: (l) => l.competencia,
    render: (l) => <span className="fin-num">{l.competencia_txt}</span>,
  },
  {
    key: "notas",
    label: "Notas",
    w: 66,
    align: "right",
    sortVal: (l) => l.notas,
    render: (l) => <span className="fin-num">{l.notas}</span>,
  },
  {
    key: "apurado",
    label: "Apurado",
    w: 112,
    align: "right",
    sortVal: (l) => ordemTexto(l.apurado),
    render: (l) => <b className="fin-num">{l.apurado_txt}</b>,
  },
  {
    key: "faturado",
    label: "NFS-e",
    w: 104,
    align: "right",
    sortVal: (l) => ordemTexto(l.faturado),
    render: (l) => <span className="fin-num">{l.faturado_txt}</span>,
  },
  {
    key: "recebido",
    label: "Recebido",
    w: 104,
    align: "right",
    sortVal: (l) => ordemTexto(l.recebido),
    render: (l) => <span className="fin-num">{l.recebido_txt}</span>,
  },
  {
    key: "a_faturar",
    label: "A faturar",
    w: 108,
    align: "right",
    sortVal: (l) => ordemTexto(l.a_faturar),
    render: (l) => (
      <span className={`fin-num ${l.a_faturar.startsWith("-") ? "cc-risco" : ""}`}>
        {l.a_faturar_txt}
      </span>
    ),
  },
  {
    key: "a_receber",
    label: "A receber",
    w: 108,
    align: "right",
    sortVal: (l) => ordemTexto(l.a_receber),
    render: (l) => <span className="fin-num">{l.a_receber_txt}</span>,
  },
  {
    key: "situacao",
    label: "Situação",
    w: 260,
    sortVal: (l) => (l.fechada ? 1 : 0),
    render: (l) => (
      <span className={l.fechada ? "cc-fechada" : l.na_fila > 0 ? "cc-aviso" : ""}>
        {l.fechada ? <Lock size={12} aria-hidden /> : null} {l.situacao}
      </span>
    ),
  },
];

const COLS_NOTAS: DbGridCol<LinhaNota>[] = [
  {
    key: "pedido",
    label: "Pedido",
    w: 96,
    render: (n) => <span className="fin-num">{n.pedido}</span>,
  },
  { key: "nf", label: "NF", w: 80, render: (n) => <span className="fin-num">{n.nf || "—"}</span> },
  { key: "data", label: "Data", w: 88, render: (n) => <span className="fin-num">{n.data}</span> },
  { key: "cliente", label: "Cliente", w: 140, flex: true, render: (n) => <span>{n.cliente}</span> },
  {
    key: "base_txt",
    label: "Base",
    w: 100,
    align: "right",
    render: (n) => <span className="fin-num">{n.base_txt}</span>,
  },
  {
    key: "percentual_txt",
    label: "%",
    w: 60,
    align: "right",
    render: (n) => <span className="fin-num">{n.percentual_txt}</span>,
  },
  {
    key: "valor_txt",
    label: "Valor",
    w: 92,
    align: "right",
    render: (n) => <b className="fin-num">{n.valor_txt}</b>,
  },
  {
    key: "classe_txt",
    label: "Como conta",
    w: 190,
    render: (n) => <span className={n.na_fila ? "cc-aviso" : ""}>{n.classe_txt}</span>,
  },
];

const COLS_FILA: DbGridCol<LinhaFila>[] = [
  {
    key: "industria_nome",
    label: "Indústria",
    w: 130,
    render: (n) => <b>{n.industria_nome}</b>,
  },
  {
    key: "competencia_txt",
    label: "Mês",
    w: 84,
    render: (n) => <span className="fin-num">{n.competencia_txt}</span>,
  },
  {
    key: "pedido",
    label: "Pedido",
    w: 96,
    render: (n) => <span className="fin-num">{n.pedido}</span>,
  },
  { key: "nf", label: "NF", w: 80, render: (n) => <span className="fin-num">{n.nf || "—"}</span> },
  { key: "data", label: "Data", w: 88, render: (n) => <span className="fin-num">{n.data}</span> },
  { key: "cliente", label: "Cliente", w: 140, flex: true, render: (n) => <span>{n.cliente}</span> },
  {
    key: "base_txt",
    label: "Valor da nota",
    w: 110,
    align: "right",
    render: (n) => <span className="fin-num">{n.base_txt}</span>,
  },
  {
    key: "motivo",
    label: "Por que ficou fora",
    w: 260,
    render: (n) => <span className="cc-aviso">{n.motivo}</span>,
  },
];

type Aba = "conta" | "fila";

export function ContaCorrenteRepresentadasWindow(): React.ReactElement {
  const [de, setDe] = React.useState("");
  const [ate, setAte] = React.useState("");
  const [conta, setConta] = React.useState<ContaCorrente | null>(null);
  const [fila, setFila] = React.useState<FilaSemPercentual | null>(null);
  const [aba, setAba] = React.useState<Aba>("conta");
  const [carregando, setCarregando] = React.useState(true);
  const [erro, setErro] = React.useState<string | null>(null);
  const [sel, setSel] = React.useState<string | null>(null);
  const [notas, setNotas] = React.useState<NotasDaCompetencia | null>(null);
  const [notasDe, setNotasDe] = React.useState<LinhaDaConta | null>(null);
  const [fechando, setFechando] = React.useState<LinhaDaConta | null>(null);
  const [reabrindo, setReabrindo] = React.useState<LinhaDaConta | null>(null);

  const carregar = React.useCallback(async (d: string, a: string) => {
    setCarregando(true);
    setErro(null);
    try {
      const c = await lerContaCorrente(d, a);
      setConta(c);
      setDe(c.de);
      setAte(c.ate);
      setFila(await lerFila(c.de, c.ate));
    } catch (e) {
      setConta(null);
      setFila(null);
      setErro(mensagemDoErroDaConta(e));
    } finally {
      setCarregando(false);
    }
  }, []);

  React.useEffect(() => {
    void carregar("", "");
  }, [carregar]);

  const selecionada = conta?.linhas.find((l) => l.chave === sel) ?? null;

  const abrirNotas = React.useCallback(async (l: LinhaDaConta) => {
    setNotasDe(l);
    setNotas(null);
    try {
      setNotas(await lerNotas(l.industria, l.competencia));
    } catch (e) {
      setErro(mensagemDoErroDaConta(e));
      setNotasDe(null);
    }
  }, []);

  const t = conta?.total;
  return (
    <FinRaiz className="fin-janela pv1 pv1-rasc cc-raiz" data-testid="cc-janela">
      <FinHero compacto>
        <div className="pv1-lista__heroi">
          <FinTitulo
            as="h1"
            teal
            texto="Conta-corrente das *representadas*"
            className="text-[22px]"
          />
          <div className="pv1-lista__heroi-acoes">
            <button
              type="button"
              className="fin-btn"
              onClick={() => void carregar(de, ate)}
              data-testid="cc-atualizar"
            >
              <RefreshCw size={14} aria-hidden /> Atualizar
            </button>
          </div>
        </div>
      </FinHero>

      <div className="cc-barra">
        <label className="cc-campo">
          <span>De</span>
          <input
            type="month"
            value={de}
            onChange={(e) => setDe(e.target.value)}
            data-testid="cc-de"
          />
        </label>
        <label className="cc-campo">
          <span>Até</span>
          <input
            type="month"
            value={ate}
            onChange={(e) => setAte(e.target.value)}
            data-testid="cc-ate"
          />
        </label>
        <button
          type="button"
          className="fin-btn fin-btn--cheio"
          onClick={() => void carregar(de, ate)}
          disabled={carregando}
          data-testid="cc-aplicar"
        >
          {carregando ? "Buscando…" : "Aplicar"}
        </button>
        <div className="cc-abas" role="tablist" aria-label="Visão">
          <button
            type="button"
            role="tab"
            aria-selected={aba === "conta"}
            className={`pv1-aba ${aba === "conta" ? "pv1-aba--on" : ""}`}
            onClick={() => setAba("conta")}
            data-testid="cc-aba-conta"
          >
            Conta-corrente
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={aba === "fila"}
            className={`pv1-aba ${aba === "fila" ? "pv1-aba--on" : ""}`}
            onClick={() => setAba("fila")}
            data-testid="cc-aba-fila"
          >
            <FileWarning size={13} aria-hidden /> Fila sem % ({fila?.notas.length ?? 0})
          </button>
        </div>
      </div>

      {erro && (
        <p className="pv1-modal__erro cc-margem" role="alert" data-testid="cc-erro">
          {erro}
        </p>
      )}

      {aba === "conta" ? (
        <>
          <div className="cc-kpis" data-testid="cc-kpis">
            <Kpi rotulo="Apurado" valor={t?.apurado_txt} destaque />
            <Kpi rotulo="Faturado à indústria (NFS-e)" valor={t?.faturado_txt} />
            <Kpi rotulo="Recebido" valor={t?.recebido_txt} />
            <Kpi rotulo="A faturar" valor={t?.a_faturar_txt} />
            <Kpi rotulo="A receber" valor={t?.a_receber_txt} />
          </div>
          <p className="pv1-modal__texto cc-margem cc-nota" data-testid="cc-aviso">
            {conta?.aviso}
            {conta && !conta.escrita.disponivel && conta.escrita.motivo
              ? ` ${conta.escrita.motivo}`
              : ""}
          </p>
          <div className="cc-acoes">
            <button
              type="button"
              className="fin-btn"
              disabled={!selecionada}
              onClick={() => selecionada && void abrirNotas(selecionada)}
              data-testid="cc-ver-notas"
            >
              <ReceiptText size={14} aria-hidden /> Ver notas
            </button>
            <button
              type="button"
              className="fin-btn fin-btn--cheio"
              disabled={!selecionada?.pode_fechar}
              title={
                selecionada && !selecionada.pode_fechar
                  ? (conta?.escrita.motivo ??
                    (selecionada.fechada ? "Já está fechada" : "Nada a fechar"))
                  : "Congelar o apurado do mês com o % de hoje"
              }
              onClick={() => selecionada && setFechando(selecionada)}
              data-testid="cc-fechar"
            >
              <Lock size={14} aria-hidden /> Fechar mês
            </button>
            <button
              type="button"
              className="fin-btn"
              disabled={!selecionada?.pode_reabrir}
              title={
                selecionada && !selecionada.pode_reabrir
                  ? (conta?.escrita.motivo ?? "O mês não está fechado")
                  : "Voltar à prévia (exige motivo)"
              }
              onClick={() => selecionada && setReabrindo(selecionada)}
              data-testid="cc-reabrir"
            >
              <LockOpen size={14} aria-hidden /> Reabrir
            </button>
          </div>
          <div className="fin-grade cc-grade" data-testid="cc-grade">
            <DbGrid<Linha>
              cols={COLS}
              rows={(conta?.linhas ?? []) as Linha[]}
              rowKey={(l) => l.chave}
              storageKey={GRADE_CONTA}
              rowHeight={36}
              isLoading={carregando}
              emptyText={conta?.vazio ?? "Nada no período."}
              headerClassName="fin-grade__cab"
              ariaLabel="Conta-corrente das representadas por indústria e mês"
              selectedKey={sel ?? undefined}
              onRowClick={(l) => setSel(l.chave)}
              onRowDoubleClick={(l) => void abrirNotas(l)}
            />
          </div>
        </>
      ) : (
        <>
          <p className="pv1-modal__texto cc-margem cc-nota" data-testid="cc-fila-aviso">
            {fila?.aviso}
          </p>
          <div className="fin-grade cc-grade" data-testid="cc-fila-grade">
            <DbGrid<LinhaFila>
              cols={COLS_FILA}
              rows={(fila?.notas ?? []) as LinhaFila[]}
              rowKey={(n) => n.chave}
              storageKey={GRADE_FILA}
              rowHeight={36}
              isLoading={carregando}
              emptyText={fila?.vazio ?? "Nada no período."}
              headerClassName="fin-grade__cab"
              ariaLabel="Notas fora da apuração"
            />
          </div>
        </>
      )}

      {notasDe && (
        <aside className="cc-gaveta" aria-label="Notas da competência" data-testid="cc-gaveta">
          <header className="cc-gaveta__cab">
            <div>
              <FinRotulo>{notasDe.industria_nome}</FinRotulo>
              <h2 className="pv1-modal__titulo">Notas de {notasDe.competencia_txt}</h2>
            </div>
            <button
              type="button"
              className="fin-btn"
              onClick={() => setNotasDe(null)}
              aria-label="Fechar as notas"
              data-testid="cc-gaveta-fechar"
            >
              <X size={14} aria-hidden />
            </button>
          </header>
          <p className="pv1-modal__texto cc-nota">
            Apurado {notasDe.apurado_txt} · {notasDe.situacao}
          </p>
          <div className="fin-grade cc-grade" data-testid="cc-notas-grade">
            <DbGrid<LinhaNota>
              cols={COLS_NOTAS}
              rows={(notas?.notas ?? []) as LinhaNota[]}
              rowKey={(n) => n.chave}
              storageKey={GRADE_NOTAS}
              rowHeight={34}
              isLoading={!notas}
              emptyText={notas?.vazio ?? "Carregando…"}
              headerClassName="fin-grade__cab"
              ariaLabel="Notas fiscais da competência"
            />
          </div>
        </aside>
      )}

      {fechando && (
        <FecharDialog
          linha={fechando}
          onFechar={() => setFechando(null)}
          onFeito={() => void carregar(de, ate)}
        />
      )}
      {reabrindo && (
        <ReabrirDialog
          linha={reabrindo}
          onFechar={() => setReabrindo(null)}
          onFeito={() => void carregar(de, ate)}
        />
      )}
    </FinRaiz>
  );
}

function Kpi({ rotulo, valor, destaque }: { rotulo: string; valor?: string; destaque?: boolean }) {
  return (
    <FinCard className="cc-kpi">
      <span className="cc-kpi__rot">{rotulo}</span>
      <b className={`fin-num cc-kpi__val ${destaque ? "cc-kpi__val--destaque" : ""}`}>
        {valor ?? "—"}
      </b>
    </FinCard>
  );
}

function FecharDialog({
  linha,
  onFechar,
  onFeito,
}: {
  linha: LinhaDaConta;
  onFechar: () => void;
  onFeito: () => void;
}) {
  const [previa, setPrevia] = React.useState<PreviaDoFechamento | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [feito, setFeito] = React.useState<string | null>(null);
  const [executando, setExecutando] = React.useState(false);

  React.useEffect(() => {
    previaDoFechamento(linha.industria, linha.competencia)
      .then(setPrevia)
      .catch((e) => setErro(mensagemDoErroDaConta(e)));
  }, [linha.industria, linha.competencia]);

  const confirmar = async () => {
    if (!previa || executando || feito) return;
    setExecutando(true);
    setErro(null);
    try {
      const r = await fecharCompetencia(previa);
      setFeito(r.mensagem);
      onFeito();
    } catch (e) {
      setErro(mensagemDoErroDaConta(e));
    } finally {
      setExecutando(false);
    }
  };

  return (
    <Modal
      titulo={`Fechar ${linha.competencia_txt}`}
      rotulo={linha.industria_nome}
      onFechar={onFechar}
    >
      {!previa && !erro && <p className="pv1-modal__texto">Conferindo a apuração…</p>}
      {previa && !feito && (
        <>
          <p className="pv1-modal__texto" data-testid="cc-fechar-texto">
            {previa.texto}
          </p>
          {previa.motivo && (
            <p className="pv1-modal__erro" role="note">
              {previa.motivo}
            </p>
          )}
        </>
      )}
      {erro && (
        <p className="pv1-modal__erro" role="alert" data-testid="cc-fechar-erro">
          {erro}
        </p>
      )}
      {feito && (
        <p className="pv1-modal__ok" role="status" data-testid="cc-fechar-feito">
          {feito}
        </p>
      )}
      <div className="pv1-modal__botoes">
        {!feito ? (
          <>
            <button type="button" className="fin-btn" onClick={onFechar} disabled={executando}>
              Cancelar
            </button>
            <button
              type="button"
              className="fin-btn fin-btn--cheio"
              disabled={executando || !previa?.pode_fechar}
              onClick={() => void confirmar()}
              data-testid="cc-fechar-confirmar"
            >
              {executando ? "Aguarde…" : "Fechar mês"}
            </button>
          </>
        ) : (
          <button type="button" className="fin-btn fin-btn--cheio" onClick={onFechar}>
            Fechar
          </button>
        )}
      </div>
    </Modal>
  );
}

function ReabrirDialog({
  linha,
  onFechar,
  onFeito,
}: {
  linha: LinhaDaConta;
  onFechar: () => void;
  onFeito: () => void;
}) {
  const [motivo, setMotivo] = React.useState("");
  const [erro, setErro] = React.useState<string | null>(null);
  const [feito, setFeito] = React.useState<string | null>(null);
  const [executando, setExecutando] = React.useState(false);

  const confirmar = async () => {
    if (executando || feito) return;
    setExecutando(true);
    setErro(null);
    try {
      const r = await reabrirCompetencia(linha.industria, linha.competencia, motivo.trim());
      setFeito(r.mensagem);
      onFeito();
    } catch (e) {
      setErro(mensagemDoErroDaConta(e));
    } finally {
      setExecutando(false);
    }
  };

  return (
    <Modal
      titulo={`Reabrir ${linha.competencia_txt}`}
      rotulo={linha.industria_nome}
      onFechar={onFechar}
    >
      {!feito && (
        <>
          <p className="pv1-modal__texto">
            O mês volta à prévia (com o % de hoje). O fechamento anterior fica no histórico, com o
            motivo.
          </p>
          <label className="pv1-modal__campo">
            <span>Motivo (obrigatório)</span>
            <input
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              maxLength={300}
              data-testid="cc-reabrir-motivo"
            />
          </label>
        </>
      )}
      {erro && (
        <p className="pv1-modal__erro" role="alert" data-testid="cc-reabrir-erro">
          {erro}
        </p>
      )}
      {feito && (
        <p className="pv1-modal__ok" role="status">
          {feito}
        </p>
      )}
      <div className="pv1-modal__botoes">
        {!feito ? (
          <>
            <button type="button" className="fin-btn" onClick={onFechar} disabled={executando}>
              Cancelar
            </button>
            <button
              type="button"
              className="fin-btn pv1-acao pv1-m--vermelho"
              disabled={executando || motivo.trim().length < 5}
              onClick={() => void confirmar()}
              data-testid="cc-reabrir-confirmar"
            >
              {executando ? "Aguarde…" : "Reabrir"}
            </button>
          </>
        ) : (
          <button type="button" className="fin-btn fin-btn--cheio" onClick={onFechar}>
            Fechar
          </button>
        )}
      </div>
    </Modal>
  );
}

function Modal({
  titulo,
  rotulo,
  onFechar,
  children,
}: {
  titulo: string;
  rotulo: string;
  onFechar: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
      data-testid="cc-dialogo"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onFechar();
        }
      }}
    >
      <FinCard className="pv1-modal__cartao">
        <FinRotulo>{rotulo}</FinRotulo>
        <h2 className="pv1-modal__titulo">{titulo}</h2>
        {children}
      </FinCard>
    </div>
  );
}
