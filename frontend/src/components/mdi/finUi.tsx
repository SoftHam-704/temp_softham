import * as React from "react";
import { X, AlertTriangle, Calculator } from "lucide-react";
import { maskMoneyBR } from "@/lib/br-format";
import { FinTitulo } from "./fin/FinKit";
import { SELETOR_FOCAVEL, proximoFoco } from "./fin/finLogica";

/* ============================================================
   finUi — UI compartilhada do Financeiro (Livro Caixa + Contas a
   Pagar/Receber). Helpers de dinheiro/data, ModalShell, ConfirmModal e
   o ParcelasEditor (gerador de parcelas fiel ao V1: intervalo/dia-fixo +
   distribuição com arredondamento a 2 casas, última parcela absorve o
   resto). Fonte única — nada de reimplementar em cada tela.
   ============================================================ */

/* Campos: tokens --fin-in-* (definidos em .fin-raiz) com FALLBACK no visual de antes, então DRE/fluxo/relatórios,
   que ainda não estão sob .fin-raiz (fase 4), não mudam. */
export const inputCls =
  "h-[var(--fin-in-h,2.25rem)] w-full rounded-md border border-[color:var(--fin-in-borda,rgb(255_255_255/0.15))] bg-[color:var(--fin-in-bg,rgb(255_255_255/0.04))] px-3 text-[13px] text-foreground placeholder:text-foreground/40 focus:border-[color:var(--fin-in-foco,var(--iris))] focus:outline-none";
export const labelCls =
  "mb-1 block text-[length:var(--fin-lbl-tam,11px)] font-semibold uppercase tracking-wide text-foreground/60";

export const brl = (v: number) =>
  (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const numBR = (v: string) => {
  if (!v) return 0;
  const n = Number(String(v).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
export const round2 = (n: number) => Math.round(n * 100) / 100;
export const fmtDate = (iso?: string) => {
  if (!iso) return "—";
  const d = String(iso).slice(0, 10).split("-");
  return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : String(iso);
};
export const todayISO = () => new Date().toISOString().slice(0, 10);
export const firstOfMonthISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
};
const pad = (n: number) => String(n).padStart(2, "0");

/* ————————————————— Modais e gavetas ————————————————— */
/** Gaveta lateral (padrão de forms: a lista continua visível ao fundo) ou, sem `gaveta`, cartão centrado (confirmações).
 *  Esc fecha só a camada de cima; o foco vai para a camada ao abrir e volta a quem a abriu ao fechar; Tab e Shift+Tab
 *  CICLAM dentro dela (armadilha de foco, fase 4: `proximoFoco`, lógica pura testada) — o foco nunca vaza para a grade
 *  de trás.
 *  Precisa estar sob <FinRaiz> (o visual é `.fin-gaveta`/`.fin-modal` de fin-raiz.css). */
export function ModalShell({
  title,
  onClose,
  children,
  wide,
  gaveta,
  corpoClassName,
  larga,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
  gaveta?: boolean;
  /** classe extra no corpo da GAVETA (ex.: `fin-gaveta__corpo--ficha`, a ficha de cadastro sem padding próprio) */
  corpoClassName?: string;
  /** modal CENTRADO largo (relatórios de Contas a Pagar/Receber): ocupa a janela, com rolagem só no corpo */
  larga?: boolean;
}) {
  const painel = React.useRef<HTMLDivElement>(null);
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;
  React.useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    painel.current?.focus();
    return () => anterior?.focus?.();
  }, []);
  return (
    <div
      className={`absolute inset-0 z-40 flex ${gaveta ? "" : "items-center justify-center p-4"}`}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCloseRef.current();
          return;
        }
        if (e.key === "Tab") prenderFoco(e, painel.current);
      }}
    >
      <div className="fin-scrim" onClick={onClose} aria-hidden />
      <div
        ref={painel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={
          gaveta
            ? `fin-gaveta ${wide ? "fin-gaveta--larga" : ""}`
            : `fin-modal flex max-h-full flex-col${larga ? " fin-modal--larga" : ""}`
        }
      >
        <div className={gaveta ? "fin-gaveta__cab" : "flex items-center justify-between px-5 py-3"}>
          <FinTitulo as="h2" texto={tituloEmNegrito(title)} className="text-[15px]" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="grid h-8 w-8 place-items-center rounded-full border border-[color:var(--fin-borda)] text-[color:var(--fin-texto-2)] hover:bg-[color:var(--fin-card-2)]"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div
          className={
            gaveta
              ? `fin-gaveta__corpo${corpoClassName ? ` ${corpoClassName}` : ""}`
              : "min-h-0 flex-1 overflow-auto px-5 pb-5"
          }
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** Armadilha de foco: só age nas bordas da camada (último → primeiro, primeiro → último, ou foco no próprio painel);
 *  no meio da lista o Tab é do navegador. Ignora Tab vindo de uma camada EMPILHADA por cima (ela trata o seu). */
function prenderFoco(e: React.KeyboardEvent, painel: HTMLElement | null) {
  if (!painel) return;
  const alvo = e.target as HTMLElement;
  if (alvo.closest('[role="dialog"]') !== painel) return;
  const itens = [...painel.querySelectorAll<HTMLElement>(SELETOR_FOCAVEL)].filter((el) => {
    if (el.closest("[hidden],[inert]")) return false;
    const cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden";
  });
  if (itens.length === 0) {
    e.preventDefault(); // nada focável: o foco fica no painel
    return;
  }
  const destino = proximoFoco(
    itens.length,
    itens.indexOf(document.activeElement as HTMLElement),
    e.shiftKey,
  );
  if (destino == null) return;
  e.preventDefault();
  itens[destino].focus();
}

/** Título de gaveta/modal em caixa alta com a ÚLTIMA palavra em negrito (padrão do FinTitulo). */
export function tituloEmNegrito(t: string): string {
  const i = t.trimEnd().lastIndexOf(" ");
  if (i < 0) return `*${t}*`;
  return `${t.slice(0, i)} *${t.slice(i + 1)}*`;
}

/** Header de seção de formulário (destacado; regra de campo 3 do CLAUDE.md). */
export function Secao({
  children,
  icon,
  className = "",
}: {
  children: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`fin-secao ${className}`}>
      {icon}
      {children}
    </div>
  );
}

export function ConfirmModal({
  title,
  desc,
  confirmLabel = "Excluir",
  danger = true,
  onCancel,
  onConfirm,
}: {
  title: string;
  desc: string;
  confirmLabel?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <ModalShell title={title} onClose={onCancel}>
      <p className="fin-t2 text-[13.5px] leading-relaxed">{desc}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="fin-btn">
          Cancelar
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`fin-btn ${danger ? "fin-btn--risco" : "fin-btn--cheio"}`}
        >
          {confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
}

/* ————————————————— ParcelasEditor ————————————————— */
export type Parcela = { numero_parcela: number; data_vencimento: string; valor: number };

function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/* i-ésima parcela no modo dia-fixo: 1ª = dataBase exata; demais = mês+i, dia fixo
   ajustado ao último dia do mês (fiel ao V1). */
function diaFixoDate(baseIso: string, i: number, diaFixo: number): string {
  if (i === 0) return baseIso;
  const b = new Date(baseIso + "T00:00:00");
  const y = b.getFullYear();
  const m = b.getMonth() + i;
  const lastDay = new Date(y, m + 1, 0).getDate();
  const d = new Date(y, m, Math.min(diaFixo, lastDay));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/* divide total em n parcelas; as primeiras iguais, a ÚLTIMA absorve o resto (sem
   perder/ganhar centavo). */
function distribuirValor(total: number, n: number): number[] {
  if (n <= 0) return [];
  const base = round2(total / n);
  const arr = Array(n).fill(base);
  arr[n - 1] = round2(total - base * (n - 1));
  return arr;
}

export function ParcelasEditor({
  total,
  value,
  onChange,
}: {
  total: number;
  value: Parcela[];
  onChange: (p: Parcela[]) => void;
}) {
  const [n, setN] = React.useState("1");
  const [modo, setModo] = React.useState<"intervalo" | "dia-fixo">("intervalo");
  const [intervalo, setIntervalo] = React.useState("30");
  const [diaFixo, setDiaFixo] = React.useState("10");
  const [dataBase, setDataBase] = React.useState(todayISO());

  function gerar() {
    const nn = Math.max(1, Math.min(120, Number(n) || 1));
    const valores = distribuirValor(total, nn);
    const parcelas: Parcela[] = [];
    for (let i = 0; i < nn; i++) {
      const venc =
        modo === "intervalo"
          ? addDays(dataBase, i * (Number(intervalo) || 30))
          : diaFixoDate(dataBase, i, Number(diaFixo) || 10);
      parcelas.push({ numero_parcela: i + 1, data_vencimento: venc, valor: valores[i] });
    }
    onChange(parcelas);
  }

  function setLinha(i: number, patch: Partial<Parcela>) {
    onChange(value.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));
  }

  const soma = round2(value.reduce((a, p) => a + Number(p.valor), 0));
  const diff = round2(soma - total);
  const ok = Math.abs(diff) < 0.02;

  return (
    <div className="fin-subcard">
      <Secao icon={<Calculator className="h-3.5 w-3.5" aria-hidden />} className="mb-2">
        Parcelas
      </Secao>
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <span className={labelCls}>Nº parcelas</span>
          <input
            value={n}
            onChange={(e) => setN(e.target.value.replace(/\D/g, ""))}
            inputMode="numeric"
            className={`${inputCls} w-20 text-center`}
          />
        </div>
        <div>
          <span className={labelCls}>Modo</span>
          <select
            value={modo}
            onChange={(e) => setModo(e.target.value as typeof modo)}
            className={inputCls}
          >
            <option value="intervalo">Intervalo (dias)</option>
            <option value="dia-fixo">Dia fixo do mês</option>
          </select>
        </div>
        {modo === "intervalo" ? (
          <div>
            <span className={labelCls}>Intervalo</span>
            <input
              value={intervalo}
              onChange={(e) => setIntervalo(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              className={`${inputCls} w-20 text-center`}
            />
          </div>
        ) : (
          <div>
            <span className={labelCls}>Dia fixo</span>
            <input
              value={diaFixo}
              onChange={(e) => setDiaFixo(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              className={`${inputCls} w-20 text-center`}
            />
          </div>
        )}
        <div>
          <span className={labelCls}>1º vencimento</span>
          <input
            type="date"
            value={dataBase}
            onChange={(e) => setDataBase(e.target.value)}
            className={inputCls}
          />
        </div>
        <button type="button" onClick={gerar} className="fin-btn">
          Calcular parcelas
        </button>
      </div>

      {value.length > 0 && (
        <>
          <div className="fin-subtab-caixa mt-3 max-h-52 overflow-auto">
            <table className="fin-subtab">
              <thead className="sticky top-0">
                <tr>
                  <th className="text-left">#</th>
                  <th className="text-left">Vencimento</th>
                  <th className="text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {value.map((p, i) => (
                  <tr key={i}>
                    <td className="fin-num fin-t2">{p.numero_parcela}</td>
                    <td>
                      <input
                        type="date"
                        value={p.data_vencimento}
                        onChange={(e) => setLinha(i, { data_vencimento: e.target.value })}
                        className="fin-num h-7 rounded border border-[color:var(--fin-in-borda)] bg-[color:var(--fin-in-bg)] px-2 text-[12px] text-foreground focus:border-[color:var(--fin-in-foco)] focus:outline-none"
                      />
                    </td>
                    <td className="text-right">
                      <input
                        value={p.valor ? brl(p.valor).replace("R$", "").trim() : ""}
                        onChange={(e) => setLinha(i, { valor: numBR(maskMoneyBR(e.target.value)) })}
                        inputMode="numeric"
                        className="fin-num h-7 w-24 rounded border border-[color:var(--fin-in-borda)] bg-[color:var(--fin-in-bg)] px-2 text-right text-[12px] text-foreground focus:border-[color:var(--fin-in-foco)] focus:outline-none"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div
            className={`mt-1.5 flex items-center justify-between text-[12px] ${ok ? "fin-muted" : "fin-aviso"}`}
          >
            <span>
              Soma das parcelas: <b className="fin-num">{brl(soma)}</b> · total{" "}
              <b className="fin-num">{brl(total)}</b>
            </span>
            {!ok && (
              <span className="flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> difere {brl(diff)}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
