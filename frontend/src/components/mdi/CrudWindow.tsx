import * as React from "react";
import {
  Search,
  Plus,
  Save,
  X,
  Trash2,
  Pencil,
  CheckCircle2,
  Loader2,
  FileSpreadsheet,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { casaBusca } from "@/lib/buscaLocal";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { visiveis, type CadastroForm } from "@/lib/forms/BaseForm";
import { useCadastro, FormRenderer, FichaHeader } from "@/components/form/FormKit";
import { IlustracaoForm } from "@/components/form/IlustracaoForm";
import { FinRaiz, FinHero, FinTitulo, FinCruz, FinPill, FinCard, FinRotulo } from "./fin/FinKit";
import { ConfirmModal, ModalShell, inputCls, tituloEmNegrito } from "./finUi";
import { camposDoExcel, linhasDoExcel } from "./crudExcel";

/* ============================================================
   CrudWindow — janela GENÉRICA de cadastro (HERANÇA DE FORMS).
   Qualquer CadastroForm vira uma janela MDI completa (lista com
   busca + ficha em seções) com UMA declaração:

     <CrudWindow form={transportadoraForm} icon={Truck}
                 listColumns={[...]} hero={{ image, description }} />

   Lista = hero com imagem temática + DbGrid ajustável (ordenar
   por clique no cabeçalho, redimensionar colunas por arraste —
   larguras lembradas por cadastro, espírito Delphi). Ficha =
   FichaHeader aurora + FormRenderer em seções.
   Busca é client-side sobre as colunas listadas (CRUDs simples).
   Cadastros com lista própria/pesada (ex.: Clientes) mantêm janela
   especializada — a ficha continua vindo da mesma hierarquia.
   ============================================================ */

export type ListColumn<T> = {
  key: keyof T & string;
  label: string;
  mono?: boolean;
  align?: "left" | "center" | "right";
  /** Largura inicial em px (o usuário pode redimensionar; fica lembrada). */
  width?: number;
  /** Coluna recebe o quadradinho de iniciais colorido (identidade do registro). */
  avatar?: boolean;
  sortable?: boolean; // default true
  /** formata o valor cru pra exibição (ex.: "true"→"Sim"). Não afeta busca/ordenação. */
  format?: (value: string, row: T) => string;
  /** SIGILO (comissão): coluna só para o master (ver lib/sigiloComissao.ts). */
  soMaster?: boolean;
  /** ADITIVO: valor de ordenação próprio (ex.: dinheiro "1.234,56" ordena como número). Sem ele, texto sem acento. */
  sortVal?: (value: string) => string | number;
};

export type CrudHero = {
  /** Imagem temática do módulo (caminho público). Sem ela, entra a aurora da marca. */
  image?: string;
  /** Linha de contexto sob o título — o que este cadastro governa. */
  description?: string;
};

type ConfirmState =
  | { open: false }
  | { open: true; kind: "delete" | "discard-back" }
  | { open: true; kind: "delete-row"; row: { id: string } };

const ACTIONS_W = 92;

/* DbGrid exige Record<string, unknown>; as linhas dos cadastros (T extends { id: string }) cabem aqui. */
type GridRow<T> = T & Record<string, unknown>;

/* Iniciais + cor estável por registro — hues fora do verde-IRIS
   (155 é voz dela, não decoração). */
const AVATAR_HUES = [200, 250, 290, 320, 70, 27];
function avatarHue(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997;
  return AVATAR_HUES[h % AVATAR_HUES.length];
}
function initialsOf(name: string) {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 1);
  if (words.length === 0) return name.slice(0, 2).toUpperCase() || "—";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function CrudWindow<T extends { id: string }>({
  form,
  icon: Icon,
  listColumns: listColumnsDeclaradas,
  searchPlaceholder,
  hero,
  hasStatus,
  tema,
  abrirCodigo,
  abrirChave,
  exportarExcel,
  faixa,
  rotuloSecao,
}: {
  form: CadastroForm<T>;
  icon: React.ComponentType<{ className?: string }>;
  listColumns: ListColumn<T>[];
  searchPlaceholder?: string;
  hero?: CrudHero;
  /** cadastro com soft-delete (ativo/inativo) → mostra seletor Todos/Ativos/Inativos */
  hasStatus?: boolean;
  /** ADITIVO e opcional: `"fin"` veste a janela na identidade do Financeiro (FinRaiz, cabeçalho compacto, grade e
   *  ficha em gaveta com a pele fin). `"iris-escuro"` (PILOTO em Indústrias, 06/11/2026) mantém a janela padrão e veste
   *  nela as camadas escuras, os 3 níveis de branco, o acento único e a ilustração do form (cad-escuro.css).
   *  Sem a prop, a janela é a de sempre, byte a byte (crudWindow.retro.test.ts). */
  tema?: "fin" | "iris-escuro";
  /** ADITIVO e DESLIGADO por padrão (F10e-4, spec §7.4): abre a ficha do registro de `id` igual a este código assim que a
   *  lista carrega (ex.: o diálogo «Enviar à indústria» leva o REP à ficha da indústria sem e-mail). Só `industrias-crud` passa. */
  abrirCodigo?: string;
  /** muda a cada pedido de abertura (abre de novo a mesma ficha depois de fechada) */
  abrirChave?: number;
  /** ADITIVO e DESLIGADO por padrão: mostra «Exportar Excel» (cadastro COMPLETO — todos os campos da ficha visíveis ao
   *  usuário, não só as colunas da grade; respeita a busca e o filtro de situação). `nomeArquivo` sem extensão. */
  exportarExcel?: { nomeArquivo: string };
  /** ADITIVO e DESLIGADO por padrão (Onda 3, Despesas): uma faixa entre a barra de busca e a grade — ex.: os totais do
   *  período somados no servidor. Nos dois layouts (padrão e `fin`). Quem a usa invalida junto: a chave da sua consulta deve começar por
   *  `["crud", form.endpoint, "all"]` (sem `hasStatus`), a mesma que a janela invalida ao salvar/excluir. */
  faixa?: React.ReactNode;
  /** ADITIVO: a seção do menu no sobretítulo da lista (padrão "Cadastros"); ex.: "Movimentações". */
  rotuloSecao?: string;
}) {
  const queryClient = useQueryClient();
  /* Sigilo: coluna `soMaster` (comissão) some para quem não é master. */
  const listColumns = React.useMemo(() => visiveis(listColumnsDeclaradas), [listColumnsDeclaradas]);
  const [query, setQuery] = React.useState("");
  /* Abre em TODOS, não em "ativo" (Hamilton, 2026-08-28: "todos estao como
     ativos" — as inativas não apareciam e a grade parecia não ter status).

     O filtro existia e funcionava; o padrão é que escondia. Cadastro é a tela
     onde o REP vai JUSTAMENTE mexer no que está fora do ar — reativar uma
     indústria, conferir por que um cliente sumiu da lista. Abrir filtrado faz
     o registro inativo parecer inexistente, e ninguém procura o que acha que
     não existe.

     Isto é o oposto do filtro de ATIVOS nas ANÁLISES (memória
     `filtro-ativos-analises`): lá o dado é para AGIR agora, e sugerir ação
     sobre inativo é erro. Aqui é cadastro — a lista é o inventário completo. */
  const [status, setStatus] = React.useState<"ativo" | "inativo" | "todos">("todos");
  const [mode, setMode] = React.useState<"lista" | "cadastro">("lista");
  const [toast, setToast] = React.useState<string | null>(null);
  const [confirm, setConfirm] = React.useState<ConfirmState>({ open: false });
  const firstFieldRef = React.useRef<HTMLInputElement>(null);

  const cad = useCadastro(form);
  const queryKey = ["crud", form.endpoint, hasStatus ? status : "all"];

  /* ---------- DbGrid: larguras (persistidas) + ordenação ----------
     A chave `@RepOne:grid:<endpoint>` é a LEGADA (já há larguras salvas nos navegadores): mantida de propósito.
     Grades novas usam chaveGrade("<modulo>") = dbgrid:<modulo>:v1 (docs/DBGRID-PADRAO.md). */
  const gridKey = `@RepOne:grid:${form.endpoint}`;
  /* Ordem sem acento e sem caixa (era o "sensitivity: base" da grade própria desta janela). */
  const semAcento = (v: unknown) =>
    String(v ?? "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase();

  const { data, isLoading, isError } = useQuery({
    queryKey,
    /* "todos" precisa pedir `active=all` EXPLICITAMENTE: o backend, sem
       parâmetro, já filtra os ativos por conta própria (medido em
       /suppliers — 14 de 16 linhas). Mandar `undefined` deixava o padrão do
       servidor decidir, e ele escondia as inativas. */
    queryFn: () =>
      form.list(
        hasStatus
          ? status === "todos"
            ? { active: "all" }
            : { active: status === "ativo" }
          : undefined,
      ),
  });

  async function exportarCadastro() {
    if (!exportarExcel) return;
    try {
      /* sigilo (`visiveis`) primeiro; imagem fora e toggle pelo rótulo (crudExcel.ts) */
      const campos = camposDoExcel(visiveis(form.fields));
      const { baixarExcel } = await import("./fin/finExcel");
      await baixarExcel(
        `${exportarExcel.nomeArquivo}_${new Date().toISOString().slice(0, 10)}.xlsx`,
        {
          aba: form.entityNamePlural,
          topo: [form.entityNamePlural, `${rows.length} registros`],
          colunas: campos.map((f) => ({ titulo: f.label, tipo: "texto" as const, largura: 22 })),
          linhas: linhasDoExcel(campos, rows as Array<Record<string, unknown>>).map((celulas) => ({
            celulas,
          })),
        },
      );
    } catch (e) {
      setToast(
        `Não foi possível gerar o Excel: ${e instanceof Error ? e.message : "erro desconhecido"}`,
      );
    }
  }

  const rows = React.useMemo(() => {
    const all = data ?? [];
    /* Busca padrão da casa (`lib/buscaLocal.ts`): sem acento, multi-termo, CNPJ sem máscara — e a cada tecla. */
    const filtered = !query.trim()
      ? all
      : all.filter((r) =>
          casaBusca(
            query,
            listColumns.map((c) => String(r[c.key] ?? "")),
          ),
        );
    return filtered;
  }, [data, query, listColumns]);

  /* `abrirCodigo`: abre a ficha UMA vez por código pedido (reabrir a mesma janela com outro código abre outra ficha) */
  const codigoAberto = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!abrirCodigo) {
      codigoAberto.current = null;
      return;
    }
    const marca = `${abrirCodigo}#${abrirChave ?? 0}`;
    if (codigoAberto.current === marca) return;
    const linha = (data ?? []).find((r) => String(r.id) === String(abrirCodigo));
    if (!linha) return;
    codigoAberto.current = marca;
    // I-d: a janela é singleton e pode ter ficha com alteração NÃO gravada: não a descarta; avisa e não abre
    if (cad.dirty) {
      setToast(
        "Há alteração não gravada nesta janela. Grave ou cancele a ficha aberta e peça «Completar o cadastro» de novo.",
      );
      return;
    }
    abrirLinha(linha as GridRow<T>);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abrirCodigo, abrirChave, data]);

  /* `form.carregar` (opcional): a ficha abre NA HORA com a linha da lista e, quando o registro completo chega, troca por
     ele — só se a ficha aberta ainda é a mesma e ninguém mexeu nela (senão o que foi digitado seria perdido). Sem
     `carregar` declarado, é o comportamento de sempre. */
  const fichaRef = React.useRef({ id: "", dirty: false });
  fichaRef.current = { id: cad.draft.id, dirty: cad.dirty };
  function abrirLinha(r: GridRow<T>) {
    cad.open(r);
    setMode("cadastro");
    if (!form.carregar) return;
    const id = r.id;
    form
      .carregar(r)
      .then((completo) => {
        if (fichaRef.current.id === id && !fichaRef.current.dirty) cad.open(completo);
      })
      .catch(() => {
        /* sem o completo, a ficha segue com a linha da lista (o que ela não traz não é enviado: ver o form) */
      });
  }

  /* Colunas da DbGrid a partir das `listColumns` declaradas + a coluna de ações (editar/excluir no hover). */
  const cols = React.useMemo<DbGridCol<GridRow<T>>[]>(
    () => [
      ...listColumns.map((c): DbGridCol<GridRow<T>> => ({
        key: c.key,
        label: c.label,
        w: c.width ?? 160,
        align: c.align === "left" ? undefined : c.align,
        mono: c.mono,
        sortable: c.sortable !== false,
        sortVal: c.sortVal ? (r) => c.sortVal!(String(r[c.key] ?? "")) : (r) => semAcento(r[c.key]),
        render: (r) =>
          c.avatar ? (
            <span className="flex min-w-0 items-center gap-2.5" title={String(r[c.key] ?? "")}>
              <span
                aria-hidden
                className="grid h-7 w-7 shrink-0 place-items-center rounded-md font-mono text-[12px] font-semibold"
                style={{
                  background: `oklch(0.30 0.05 ${avatarHue(r.id)})`,
                  color: `oklch(0.86 0.09 ${avatarHue(r.id)})`,
                  boxShadow: "inset 0 0 0 1px oklch(1 0 0 / 0.08)",
                }}
              >
                {initialsOf(String(r[c.key] ?? ""))}
              </span>
              <span className="truncate">{String(r[c.key] ?? "") || "—"}</span>
            </span>
          ) : (
            <span className="block truncate" title={String(r[c.key] ?? "")}>
              {c.format ? c.format(String(r[c.key] ?? ""), r) : String(r[c.key] ?? "") || "—"}
            </span>
          ),
      })),
      {
        key: "__acoes",
        label: "Ações",
        w: ACTIONS_W,
        sortable: false,
        render: (r) => (
          <span className="flex items-center justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            <button
              type="button"
              aria-label={`Editar ${form.displayName(r) || r.id}`}
              onClick={(e) => {
                e.stopPropagation();
                abrirLinha(r);
              }}
              className="grid h-8 w-8 cursor-pointer place-items-center rounded-md border border-white/15 bg-white/[0.05] text-foreground/75 hover:bg-white/[0.10] hover:text-foreground"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden />
            </button>
            <button
              type="button"
              aria-label={`Excluir ${form.displayName(r) || r.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setConfirm({ open: true, kind: "delete-row", row: r });
              }}
              className="grid h-8 w-8 cursor-pointer place-items-center rounded-md border border-risk/30 bg-risk/10 text-risk hover:bg-risk/20"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
            </button>
          </span>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listColumns, form],
  );

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (mode !== "cadastro") return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        salvar();
      } else if (e.key === "Escape" && tema !== "fin") {
        /* no tema fin o Esc é da gaveta (ModalShell: fecha só a camada de cima) */
        e.preventDefault();
        requestVoltar();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, cad.draft, cad.dirty]);

  function requestVoltar() {
    if (cad.dirty) {
      setConfirm({ open: true, kind: "discard-back" });
      return;
    }
    setMode("lista");
  }

  async function salvar() {
    try {
      const result = await cad.salvar();
      if (!result.ok) {
        const k = result.firstError;
        const label = k ? (form.fields.find((f) => f.key === k)?.label ?? k) : null;
        setToast(label ? `Revise: ${label}.` : "Revise os campos obrigatórios.");
        if (k) {
          setTimeout(() => {
            const el = document.getElementById(`f-${form.entityName.toLowerCase()}-${k}`);
            if (el) {
              el.scrollIntoView({ behavior: "smooth", block: "center" });
              el.focus({ preventScroll: true });
            }
          }, 30);
        }
        return;
      }
      await queryClient.invalidateQueries({ queryKey });
      setToast(form.savedToast(result.wasNew));
      /* Salvou, volta pro grid (Hamilton, 2026-08-28: "quando salvei, o fluxo
         retornou para um tipo de insert, quando deveria voltar para o grid").

         Antes ficava na ficha — e o REP não tinha sinal de que a lista já
         estava atualizada. Voltar fecha o ciclo: ele vê o registro na grade
         com o status novo, que é a confirmação visual do que fez. O toast
         continua avisando o resultado. */
      setMode("lista");
    } catch (err) {
      const resp = (err as { response?: { data?: { error?: string } } })?.response;
      setToast(resp?.data?.error || "Não foi possível salvar. Tente novamente.");
    }
  }

  async function doExcluir() {
    try {
      await cad.excluir();
      await queryClient.invalidateQueries({ queryKey });
      setMode("lista");
      setToast(form.removedToast());
    } catch (err) {
      const resp = (err as { response?: { data?: { error?: string } } })?.response;
      setToast(resp?.data?.error || "Não foi possível excluir. Tente novamente.");
    }
  }

  async function doExcluirRow(id: string) {
    try {
      await form.remove(id);
      await queryClient.invalidateQueries({ queryKey });
      setToast(form.removedToast());
    } catch (err) {
      const resp = (err as { response?: { data?: { error?: string } } })?.response;
      setToast(resp?.data?.error || "Não foi possível excluir. Tente novamente.");
    }
  }

  function handleConfirm() {
    const c = confirm;
    setConfirm({ open: false });
    if (!c.open) return;
    if (c.kind === "delete") doExcluir();
    else if (c.kind === "delete-row") doExcluirRow(c.row.id);
    else {
      cad.setDirty(false);
      setMode("lista");
    }
  }

  const confirmCopy = React.useMemo(() => {
    if (!confirm.open) return { title: "", desc: "", action: "" };
    if (confirm.kind === "delete") return form.deleteConfirm(cad.draft);
    if (confirm.kind === "delete-row") return form.deleteConfirm(confirm.row as T);
    return {
      title: "Descartar alterações?",
      desc: "Você tem alterações não salvas neste cadastro. Se continuar, elas serão perdidas.",
      action: "Descartar",
    };
  }, [confirm, form, cad.draft]);

  /* ———————— tema "fin": identidade do Financeiro (lista + ficha em GAVETA). O comportamento é o mesmo; só a pele e o
     invólucro mudam. A gaveta e a confirmação usam o ModalShell do Financeiro (Esc só na camada de cima, Tab preso,
     foco devolvido a quem abriu). ———————— */
  if (tema === "fin") {
    return (
      <FinRaiz className="fin-janela text-foreground">
        <FinHero compacto>
          <div className="flex items-center justify-between gap-3 px-5 py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="fin-icone">
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <FinTitulo
                  as="h1"
                  teal
                  texto={tituloEmNegrito(form.entityNamePlural)}
                  className="text-[22px]"
                />
                {hero?.description && (
                  <p className="fin-t2 mt-0.5 flex items-center gap-2 text-[12px]">
                    <FinCruz tipo="traco" /> <span className="truncate">{hero.description}</span>
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                cad.novo();
                setMode("cadastro");
                setTimeout(() => firstFieldRef.current?.focus(), 30);
              }}
              className="fin-btn fin-btn--cheio"
            >
              <Plus className="h-4 w-4" aria-hidden /> Novo
            </button>
          </div>
        </FinHero>

        <div className="fin-barra flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1">
            <Search
              className="fin-muted pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
              aria-hidden
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder ?? "Buscar…"}
              aria-label={`Buscar ${form.entityNamePlural.toLowerCase()}`}
              className={`${inputCls} pl-9`}
            />
          </div>
          {hasStatus && (
            <div role="group" aria-label="Filtrar por situação" className="flex gap-1.5">
              {(["ativo", "inativo", "todos"] as const).map((s) => (
                <FinPill key={s} compacta ativa={status === s} onClick={() => setStatus(s)}>
                  {s === "ativo" ? "Ativas" : s === "inativo" ? "Inativas" : "Todas"}
                </FinPill>
              ))}
            </div>
          )}
          {exportarExcel && (
            <button
              type="button"
              onClick={exportarCadastro}
              disabled={isLoading || rows.length === 0}
              className="fin-btn"
              title="Gera um .xlsx com o cadastro completo (respeita a busca e a situação)"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden /> Exportar Excel
            </button>
          )}
          <FinCard className="fin-contador" aria-live="polite">
            <FinRotulo>Registros</FinRotulo>
            <b className="fin-num">{isLoading ? "…" : rows.length}</b>
          </FinCard>
        </div>

        {faixa}

        <div className="fin-grade fin-folga-dock relative flex min-h-0 flex-1 flex-col">
          {isError && (
            <p className="fin-risco p-8 text-center text-[13px]">
              Erro ao carregar. Confira se o backend está no ar.
            </p>
          )}
          {!isError && (
            <DbGrid<GridRow<T>>
              cols={cols}
              rows={rows as GridRow<T>[]}
              rowKey={(r) => r.id}
              storageKey={gridKey}
              isLoading={isLoading}
              emptyText="Nenhum registro encontrado."
              resetKey={`${query}|${status}`}
              rowHeight={44}
              onRowClick={abrirLinha}
              selectedKey={mode === "cadastro" && !cad.isNew ? cad.draft.id : null}
              keyboardNav
              ariaLabel={`Lista de ${form.entityName.toLowerCase()}`}
              resetWidthOnDoubleClick
              headerClassName="fin-grade__cab"
            />
          )}
        </div>

        {mode === "cadastro" && (
          <ModalShell
            gaveta
            wide
            title={cad.isNew ? form.tituloNovo() : form.displayName(cad.draft) || form.entityName}
            onClose={requestVoltar}
            corpoClassName="fin-gaveta__corpo--ficha"
          >
            <p className="fin-ficha-sub fin-t2">
              {cad.isNew ? "Preencha as seções abaixo" : `Código ${cad.draft.id}`}
              {cad.dirty && <span className="fin-aviso"> · alterações não salvas</span>}
            </p>
            <div className="fin-ficha flex min-h-0 flex-1 flex-col">
              <FormRenderer
                form={form}
                cad={cad}
                onSubmit={salvar}
                firstFieldRef={firstFieldRef}
                compacto
              />
            </div>
            <div className="fin-ficha-rodape">
              <button
                type="button"
                onClick={() => !cad.isNew && setConfirm({ open: true, kind: "delete" })}
                disabled={cad.isNew}
                className="fin-btn fin-btn--risco"
              >
                <Trash2 className="h-4 w-4" aria-hidden /> Excluir
              </button>
              <span className="fin-t2 ml-auto hidden text-[12px] sm:inline">
                <kbd className="fin-kbd">Ctrl+S</kbd> salvar · <kbd className="fin-kbd">Esc</kbd>{" "}
                voltar
              </span>
              <button type="button" onClick={requestVoltar} className="fin-btn">
                <X className="h-4 w-4" aria-hidden /> Cancelar
              </button>
              <button
                type="button"
                onClick={salvar}
                disabled={cad.saving}
                className="fin-btn fin-btn--cheio"
              >
                {cad.saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <Save className="h-4 w-4" aria-hidden />
                )}
                Salvar
              </button>
            </div>
          </ModalShell>
        )}

        {confirm.open && (
          <ConfirmModal
            title={confirmCopy.title}
            desc={confirmCopy.desc}
            confirmLabel={confirmCopy.action}
            danger={confirm.kind !== "discard-back"}
            onCancel={() => setConfirm({ open: false })}
            onConfirm={handleConfirm}
          />
        )}

        <div className="pointer-events-none absolute bottom-14 left-1/2 z-50 -translate-x-1/2">
          {toast && (
            <div className="fin-toast" role="status">
              <CheckCircle2 className="fin-ok h-4 w-4" aria-hidden />
              {toast}
            </div>
          )}
        </div>
      </FinRaiz>
    );
  }

  const escuro = tema === "iris-escuro";
  return (
    <div
      className={`relative flex h-full min-h-0 flex-col bg-[var(--mdi-janela)] text-foreground${escuro ? " cad-escuro" : ""}`}
    >
      {mode === "lista" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Hero — imagem temática do módulo + gradiente (mata o ar fosco) */}
          <div className="relative shrink-0 overflow-hidden border-b border-white/10">
            {hero?.image ? (
              <img
                src={hero.image}
                alt=""
                aria-hidden
                className="absolute inset-0 h-full w-full object-cover object-center"
              />
            ) : (
              <div
                aria-hidden
                className="absolute inset-0"
                style={{
                  backgroundColor: "var(--mdi-titulo)",
                  backgroundImage:
                    "radial-gradient(60% 160% at 10% -30%, oklch(0.32 0.07 220 / 0.6) 0%, transparent 60%)," +
                    "radial-gradient(50% 170% at 90% 140%, oklch(0.36 0.12 27 / 0.35) 0%, transparent 58%)",
                }}
              />
            )}
            <div
              aria-hidden
              className="absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(to top, oklch(0.15 0.005 260) 0%, oklch(0.14 0.02 220 / 0.62) 42%, oklch(0.14 0.02 220 / 0.18) 100%)",
              }}
            />
            <div className="relative flex items-end justify-between gap-3 px-4 pb-4 pt-7 sm:px-5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-foreground/60">
                  <span className="h-1 w-1 rounded-full bg-sh-red" aria-hidden />
                  {rotuloSecao ?? "Cadastros"}
                </div>
                <h1 className="mt-0.5 truncate text-[24px] font-semibold leading-tight tracking-tight text-foreground">
                  {form.entityNamePlural}
                </h1>
                {hero?.description && (
                  <p className="mt-0.5 truncate text-[12.5px] text-foreground/70">
                    {hero.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  cad.novo();
                  setMode("cadastro");
                  setTimeout(() => firstFieldRef.current?.focus(), 30);
                }}
                className={`inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-md bg-sh-red px-4 text-[13.5px] font-semibold text-white shadow-lg shadow-black/30 hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-sh-red/60${escuro ? " cad-acao" : ""}`}
              >
                <Plus className="h-4 w-4" aria-hidden />
                Novo
              </button>
            </div>
          </div>

          {/* Barra de busca */}
          <div
            className={`flex items-center gap-3 border-b border-white/10 bg-[oklch(0.15_0.02_220)] px-4 py-2.5 sm:px-5${escuro ? " cad-barra" : ""}`}
          >
            <div className="relative min-w-[180px] flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/60"
                aria-hidden
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder ?? "Buscar…"}
                aria-label={`Buscar ${form.entityNamePlural.toLowerCase()}`}
                className="h-9 w-full rounded-md border border-white/15 bg-white/[0.04] pl-9 pr-3 text-[13px] text-foreground placeholder:text-foreground/50 focus:border-white/35 focus:outline-none focus:ring-2 focus:ring-white/20"
              />
            </div>
            {hasStatus && (
              <div
                className="flex shrink-0 items-center gap-0.5 rounded-md border border-white/15 bg-white/[0.03] p-0.5"
                role="tablist"
                aria-label="Filtrar por situação"
              >
                {(["ativo", "inativo", "todos"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="tab"
                    aria-selected={status === s}
                    onClick={() => setStatus(s)}
                    className={`h-7 cursor-pointer rounded px-2.5 text-[12px] font-semibold capitalize transition ${
                      status === s
                        ? "bg-white/[0.14] text-foreground"
                        : "text-foreground/60 hover:bg-white/[0.06]"
                    }`}
                  >
                    {s === "ativo" ? "Ativas" : s === "inativo" ? "Inativas" : "Todas"}
                  </button>
                ))}
              </div>
            )}
            {/* Raspa R1 (30/11/2026): o «Exportar Excel» também na janela padrão (Indústrias e Grupos, como o V1).
                Só com a prop — sem ela a barra é a de sempre, byte a byte (crudWindow.retro.test.ts). */}
            {exportarExcel && (
              <button
                type="button"
                onClick={exportarCadastro}
                disabled={isLoading || rows.length === 0}
                title="Gera um .xlsx com o cadastro completo (respeita a busca e a situação)"
                className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[12.5px] font-semibold text-foreground hover:bg-white/[0.08] focus:outline-none focus:ring-2 focus:ring-white/30 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden /> Exportar Excel
              </button>
            )}
            <span className="shrink-0 rounded-md border border-white/15 bg-white/[0.05] px-2 py-0.5 font-mono text-[12px] text-foreground/75">
              {isLoading ? "carregando…" : `${rows.length} registros`}
            </span>
          </div>

          {faixa}

          {/* DbGrid padrão — ordena no clique, redimensiona no arraste (duplo clique na alça restaura),
              larguras lembradas por cadastro, setas + Enter abrem a ficha */}
          <div className="flex min-h-0 flex-1 flex-col">
            {isError && (
              <p className="p-8 text-center text-[13px] text-risk">
                Erro ao carregar. Confira se o backend está no ar.
              </p>
            )}
            {!isError && (
              <DbGrid<GridRow<T>>
                cols={cols}
                rows={rows as GridRow<T>[]}
                rowKey={(r) => r.id}
                storageKey={gridKey}
                isLoading={isLoading}
                emptyText={
                  escuro ? (
                    <span className="flex flex-col items-center gap-1 py-2">
                      <IlustracaoForm tamanho={120} />
                      <span>Nenhum registro encontrado.</span>
                    </span>
                  ) : (
                    "Nenhum registro encontrado."
                  )
                }
                resetKey={`${query}|${status}`}
                rowHeight={48}
                onRowClick={abrirLinha}
                keyboardNav
                ariaLabel={`Lista de ${form.entityName.toLowerCase()}`}
                resetWidthOnDoubleClick
                rowClassName={() =>
                  "shadow-[inset_2px_0_0_transparent] hover:shadow-[inset_2px_0_0_var(--sh-red)]"
                }
                headerClassName="bg-[oklch(0.16_0.02_220)] text-[12px] uppercase tracking-wider text-foreground/60"
              />
            )}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <FichaHeader
            icon={Icon}
            eyebrow={cad.isNew ? form.tituloNovo() : `Editando ${form.entityName}`}
            title={cad.isNew ? form.tituloNovo() : form.displayName(cad.draft) || "—"}
            subtitle={cad.isNew ? "Preencha as seções abaixo" : `Código ${cad.draft.id}`}
            dirty={cad.dirty}
            onBack={requestVoltar}
          >
            {escuro && <IlustracaoForm tamanho={84} margem={-12} />}
          </FichaHeader>

          <FormRenderer form={form} cad={cad} onSubmit={salvar} firstFieldRef={firstFieldRef} />

          {/* Footer */}
          <div
            className={`flex items-center gap-3 border-t border-white/10 bg-[oklch(0.16_0.02_220)] px-5 py-3${escuro ? " cad-rodape" : ""}`}
          >
            <button
              type="button"
              onClick={() => !cad.isNew && setConfirm({ open: true, kind: "delete" })}
              disabled={cad.isNew}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-risk/40 bg-risk/10 px-4 text-[14px] font-semibold text-risk hover:bg-risk/20 focus:outline-none focus:ring-2 focus:ring-risk/50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" aria-hidden /> Excluir
            </button>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden text-[12px] text-foreground/60 lg:inline">
                <kbd className="rounded border border-white/20 bg-white/[0.05] px-1.5 py-0.5 font-mono text-[12px]">
                  Ctrl+S
                </kbd>{" "}
                salvar ·
                <kbd className="ml-1 rounded border border-white/20 bg-white/[0.05] px-1.5 py-0.5 font-mono text-[12px]">
                  Esc
                </kbd>{" "}
                voltar
              </span>
              <button
                type="button"
                onClick={requestVoltar}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-white/15 bg-white/[0.04] px-4 text-[14px] font-semibold text-foreground hover:bg-white/[0.08] focus:outline-none focus:ring-2 focus:ring-white/30"
              >
                <X className="h-4 w-4" aria-hidden /> Cancelar
              </button>
              <button
                type="button"
                onClick={salvar}
                disabled={cad.saving}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-sh-red px-5 text-[14px] font-semibold text-white hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-sh-red/60 disabled:cursor-not-allowed disabled:opacity-60${escuro ? " cad-acao" : ""}`}
              >
                {cad.saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <Save className="h-4 w-4" aria-hidden />
                )}
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      <div
        className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2"
        aria-live="polite"
        aria-atomic="true"
      >
        {toast && (
          <div className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[oklch(0.20_0.02_220)] px-4 py-2.5 text-[14px] font-medium text-foreground shadow-2xl">
            <CheckCircle2 className="h-4 w-4 text-iris" aria-hidden />
            {toast}
          </div>
        )}
      </div>

      {/* Confirmação */}
      <AlertDialog
        open={confirm.open}
        onOpenChange={(o) => {
          if (!o) setConfirm({ open: false });
        }}
      >
        <AlertDialogContent className="border-white/15 bg-[oklch(0.16_0.02_220)] text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[17px]">{confirmCopy.title}</AlertDialogTitle>
            <AlertDialogDescription className="text-[14px] text-foreground/80">
              {confirmCopy.desc}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 border-white/15 bg-white/[0.04] text-[14px] font-semibold text-foreground hover:bg-white/[0.08]">
              Voltar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirm}
              className={`min-h-11 text-[14px] font-semibold text-white ${
                confirm.open && (confirm.kind === "delete" || confirm.kind === "delete-row")
                  ? "bg-risk hover:bg-risk/90"
                  : "bg-sh-red hover:brightness-110"
              }`}
            >
              {confirmCopy.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
