import * as React from "react";
import {
  AlertTriangle,
  Loader2,
  Search,
  Clock,
  Plus,
  Pencil,
  Trash2,
  X,
  Check,
  Upload,
  ImageOff,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ErroImagem, reduzirImagem } from "@/lib/imagemReduzida";
import type {
  BaseForm,
  CadastroForm,
  FieldDef,
  FormErrors,
  RelationDef,
  RelRow,
  SectionDef,
} from "@/lib/forms/BaseForm";
import { visiveis } from "@/lib/forms/BaseForm";
import { ROLE_LEVEL, roleLevel, useAuthStore } from "@/stores/useAuthStore";

/* ============================================================
   FormKit — renderizador ÚNICO da hierarquia de forms (POO).
   Qualquer classe CadastroForm é desenhada aqui: nav lateral sticky
   numerada + seções roláveis com scroll-spy (padrão SalesSpot,
   adaptado ao tema dark e à janela MDI do V2).
   ============================================================ */

/* Campo VAZADO — `--mdi-input` é preto a 20%, não branco a 4% (2026-08-28).
   Com a janela clareada para L 0.26, branco a 4% deixa de ler como campo: o
   input somia no card. Escurecer é o que faz o campo parecer um buraco onde
   se escreve. A borda continua clara — é ela que desenha a caixa. */
export const formInputCls = (invalid: boolean) =>
  `block h-11 w-full rounded-md border bg-[var(--mdi-input)] px-3 text-[14px] text-foreground placeholder:text-foreground/50 focus:outline-none focus:ring-2 ${
    invalid
      ? "border-risk/60 focus:border-risk focus:ring-risk/40"
      : "border-[var(--mdi-borda)] focus:border-iris focus:ring-iris/40"
  }`;

/* Grid fino de 60 colunas (divisível por 2, 3, 4, 5, 6 e 10) — regra nº 4:
   máximo de campos por linha, sem truncar. xs cabe 10 por linha (cascata
   D1–D10 inteira), sm cabe 4, third cabe 3, md (padrão) cabe 2. */
export const fieldGridCls = "grid-cols-[repeat(60,minmax(0,1fr))]";

/* GAVETA ESTREITA (ficha de Clientes, ~560px): o grid de 60 colunas só funciona
   com a janela larga — as 59 calhas de 10px somam ~600px sozinhas e estouram uma
   gaveta. Em `compacto` o MESMO vocabulário de tamanhos (xs/sm/third/md/lg/full)
   cai num grid de 12 colunas: sm = 1/4, third = 1/3, md = 1/2, lg = 3/4, xs = 1/6
   (a cascata D1–D10 vira duas linhas em vez de uma). Largura da TELA não serve de
   gatilho aqui (os `sm:` do Tailwind miram o viewport, não a gaveta): por isso é
   contexto, ligado por `FormRenderer compacto`. */
const CompactoCtx = React.createContext(false);
const useCompacto = () => React.useContext(CompactoCtx);
/** colunas + calha do grid de campos, conforme o contexto */
const useGradeCls = () => (useCompacto() ? "grid-cols-12 gap-x-3" : `${fieldGridCls} gap-x-3`);

export function fieldSizeCls(
  def: { size?: string; span?: number; newRow?: boolean },
  compacto = false,
): string {
  const s = def.size ?? (def.span === 2 ? "full" : "md");
  const start = def.newRow ? " col-start-1" : "";
  if (compacto) {
    /* classes LITERAIS (o Tailwind só gera o que enxerga escrito no código) */
    const c =
      {
        xs: "col-span-2",
        sm: "col-span-3",
        third: "col-span-4",
        lg: "col-span-9",
        full: "col-span-12",
      }[s as "xs"] ?? "col-span-6";
    return c + start;
  }
  switch (s) {
    case "xs":
      return "col-span-12 sm:col-span-6" + start;
    case "sm":
      return "col-span-30 sm:col-span-15" + start;
    case "third":
      return "col-span-60 sm:col-span-20" + start;
    case "lg":
      return "col-span-60 sm:col-span-45" + start;
    case "full":
      return "col-span-60" + start;
    default:
      return "col-span-60 sm:col-span-30" + start;
  }
}

/** Adornos R$/% dentro do campo (regras 1 e 2) — o valor nunca os contém. */
export function FieldAdorned({
  prefix,
  suffix,
  children,
}: {
  prefix?: string;
  suffix?: string;
  children: React.ReactNode;
}) {
  if (!prefix && !suffix) return <>{children}</>;
  return (
    <div className="relative">
      {prefix && (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-medium text-foreground/50">
          {prefix}
        </span>
      )}
      {children}
      {suffix && (
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] font-semibold text-foreground/50">
          {suffix}
        </span>
      )}
    </div>
  );
}

export const adornPad = (def: { prefix?: string; suffix?: string }) =>
  `${def.prefix ? " pl-10" : ""}${def.suffix ? " pr-8" : ""}`;

/* ============================================================
   useCadastro — ciclo de vida herdado por todo CRUD
   (draft/dirty/erros/salvar/excluir — o motor, sem UI)
   ============================================================ */

export function useCadastro<T extends { id: string }>(form: CadastroForm<T>) {
  const [draft, setDraft] = React.useState<T>(() => form.emptyRecord());
  const [dirty, setDirty] = React.useState(false);
  const [errors, setErrors] = React.useState<FormErrors<T>>({});
  const [saving, setSaving] = React.useState(false);
  const [busy, setBusy] = React.useState<Record<string, boolean>>({});
  const isNew = draft.id === "";

  const open = React.useCallback(
    (row: T) => {
      setDraft(form.afterLoad(row));
      setDirty(false);
      setErrors({});
    },
    [form],
  );

  const novo = React.useCallback(() => {
    setDraft(form.emptyRecord());
    setDirty(true);
    setErrors({});
  }, [form]);

  const upd = React.useCallback(<K extends keyof T & string>(k: K, v: T[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setDirty(true);
    setErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));
  }, []);

  const patch = React.useCallback((p: Partial<T>) => {
    setDraft((d) => ({ ...d, ...p }));
    setDirty(true);
  }, []);

  /** Valida e salva. Retorna o registro salvo, ou a primeira chave inválida. */
  const salvar = React.useCallback(async (): Promise<
    { ok: true; saved: T; wasNew: boolean } | { ok: false; firstError?: keyof T & string }
  > => {
    const errs = form.validate(draft);
    setErrors(errs);
    const firstError = visiveis(form.fields)
      .map((f) => f.key)
      .find((k) => errs[k]);
    if (firstError) return { ok: false, firstError };
    setSaving(true);
    try {
      const wasNew = isNew;
      const saved = await form.save(draft);
      setDraft(saved);
      setDirty(false);
      return { ok: true, saved, wasNew };
    } finally {
      setSaving(false);
    }
  }, [form, draft, isNew]);

  const excluir = React.useCallback(async () => {
    await form.remove(draft.id);
    setDirty(false);
    setErrors({});
  }, [form, draft.id]);

  const setFieldBusy = React.useCallback((key: string, b: boolean) => {
    setBusy((m) => ({ ...m, [key]: b }));
  }, []);

  const setFieldError = React.useCallback((key: keyof T & string, msg?: string) => {
    setErrors((e) => ({ ...e, [key]: msg }));
  }, []);

  return {
    draft,
    dirty,
    errors,
    saving,
    busy,
    isNew,
    open,
    novo,
    upd,
    patch,
    salvar,
    excluir,
    setFieldBusy,
    setFieldError,
    setDirty,
  };
}

/* ============================================================
   SectionNav — mapa numerado, sticky, com scroll-spy
   ============================================================ */

function SectionNav({
  sections,
  active,
  onGo,
  progresso,
}: {
  sections: SectionDef[];
  active: string;
  onGo: (id: string) => void;
  progresso?: Record<string, { preenchidos: number; total: number }>;
}) {
  return (
    <nav aria-label="Seções do cadastro" className="space-y-0.5">
      {sections.map((s, i) => {
        const isActive = active === s.id;
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => onGo(s.id)}
            disabled={s.soon}
            /* `items-start` (não `items-center`): com título de duas linhas, o
               número da seção precisa alinhar pelo TOPO, senão flutua no meio
               e a lista perde a régua vertical. */
            className={`flex w-full cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-2 text-left text-[12.5px] font-medium transition ${
              s.soon
                ? "cursor-default text-foreground/35"
                : isActive
                  ? "bg-white/[0.08] text-foreground"
                  : "text-foreground/65 hover:bg-white/[0.04] hover:text-foreground"
            }`}
          >
            <span
              className={`mt-px shrink-0 font-mono text-[12px] leading-5 tabular-nums ${
                isActive && !s.soon ? "text-sh-red" : "text-foreground/40"
              }`}
            >
              {String(i + 1).padStart(2, "0")}
            </span>
            {/* Sem `truncate`: título longo QUEBRA em duas linhas em vez de
                virar "Identificação ..." — nome de seção cortado obriga o REP
                a adivinhar o que tem lá dentro. `leading-tight` para as duas
                linhas não engordarem demais o item. */}
            <span className="min-w-0 flex-1 leading-tight">{s.title}</span>
            {/* `shrink-0` + `mt-0.5`: com o título em duas linhas, o badge e o
                ponto ficam presos no topo em vez de esticar o item. */}
            {s.soon && (
              <span className="mt-0.5 shrink-0 rounded border border-white/15 bg-white/[0.05] px-1 py-px font-mono text-[12px] font-semibold uppercase tracking-wider text-foreground/50">
                soon
              </span>
            )}
            {!s.soon && progresso?.[s.id] && (
              <span
                className={`mt-px shrink-0 font-mono text-[12px] leading-5 tabular-nums ${
                  progresso[s.id].preenchidos === progresso[s.id].total
                    ? "text-iris"
                    : "text-foreground/55"
                }`}
                title="campos preenchidos nesta seção (só uma dica)"
              >
                {progresso[s.id].preenchidos}/{progresso[s.id].total}
              </span>
            )}
            {isActive && !s.soon && (
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-sh-red" />
            )}
          </button>
        );
      })}
    </nav>
  );
}

/* ============================================================
   FormSection — card de seção com header numerado
   ============================================================ */

function FormSectionCard({
  section,
  index,
  action,
  custom,
  children,
}: {
  section: SectionDef;
  index: number;
  action?: { label: string; onClick: () => void };
  /** conteúdo customizado (ex.: RelationSection) no lugar do grid de campos */
  custom?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const Icon = section.icon;
  const grade = useGradeCls();
  return (
    <section
      id={`sec-${section.id}`}
      data-section={section.id}
      className="flex max-h-full min-h-full snap-start flex-col p-5"
    >
      <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-white/10 bg-[var(--mdi-card)]">
        {/* header DESTACADO (regra nº 3): banda sólida + acento vermelho */}
        <header
          className="flex shrink-0 items-center gap-2.5 rounded-t-lg border-b border-white/10 px-4 py-3 shadow-[inset_3px_0_0_var(--sh-red)]"
          style={{
            backgroundImage:
              "linear-gradient(to right, var(--mdi-banda-de) 0%, var(--mdi-banda-ate) 100%)",
          }}
        >
          <span className="rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[12px] font-semibold text-foreground/70">
            {String(index + 1).padStart(2, "0")}
          </span>
          {Icon && <Icon className="h-4 w-4 text-foreground/75" aria-hidden />}
          <h3 className="text-[13.5px] font-bold uppercase tracking-wider text-foreground">
            {section.title}
          </h3>
          {action && (
            <button
              type="button"
              onClick={action.onClick}
              className="ml-auto cursor-pointer rounded-md border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[12px] font-semibold text-foreground/80 transition hover:bg-white/[0.1] hover:text-foreground"
            >
              {action.label}
            </button>
          )}
          {!action && section.hint && (
            <span className="ml-auto hidden text-[12px] text-foreground/45 md:inline">
              {section.hint}
            </span>
          )}
        </header>
        {custom ? (
          custom
        ) : section.soon ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-8 text-center">
            <Clock className="h-4 w-4 text-foreground/40" aria-hidden />
            <p className="max-w-md text-[12.5px] text-foreground/55">
              {section.soonNote ??
                "Este relacionamento tem CRUD e regras próprias — entra numa rodada dedicada."}
            </p>
          </div>
        ) : (
          <div className={`grid min-h-0 flex-1 auto-rows-min ${grade} gap-y-4 overflow-y-auto p-4`}>
            {children}
          </div>
        )}
      </div>
    </section>
  );
}

/* ============================================================
   FieldSlot — desenha um FieldDef (text/select/textarea + máscara,
   blur assíncrono, erro, hint) — tudo declarativo
   ============================================================ */

function FieldSlot<T extends { id: string }>({
  form,
  field,
  draft,
  errors,
  busy,
  cad,
  firstFieldRef,
}: {
  form: BaseForm<T>;
  field: FieldDef<T>;
  draft: T;
  errors: FormErrors<T>;
  busy: Record<string, boolean>;
  cad: ReturnType<typeof useCadastro<T>>;
  firstFieldRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const htmlId = `f-${form.entityName.toLowerCase()}-${field.key}`;
  const error = errors[field.key];
  const value = String(draft[field.key as keyof T] ?? "");
  const isBusy = !!busy[field.key];

  const set = (v: string) =>
    cad.upd(field.key, (field.mask ? field.mask(v) : v) as T[keyof T & string]);

  const onBlur = field.onBlurAsync
    ? () =>
        field.onBlurAsync!(draft, {
          patch: cad.patch,
          setError: (msg) => cad.setFieldError(field.key, msg),
          setBusy: (b) => cad.setFieldBusy(field.key, b),
        })
    : undefined;

  return (
    <div className={fieldSizeCls(field, useCompacto())}>
      <label htmlFor={htmlId} className="mb-1.5 block text-[13px] font-semibold text-foreground/85">
        {field.label}
        {field.destaque && (
          <span className="ml-2 rounded border border-iris/40 bg-iris/10 px-1.5 py-px font-mono text-[12px] font-semibold uppercase tracking-wider text-iris">
            documento
          </span>
        )}
        {field.required && (
          <>
            <span className="ml-1 text-risk" aria-hidden>
              *
            </span>
            <span className="sr-only">obrigatório</span>
          </>
        )}
      </label>

      {field.type === "image" ? (
        <ImagemSlot
          htmlId={htmlId}
          field={field}
          value={value}
          onChange={(v) => cad.upd(field.key, v as T[keyof T & string])}
          onErro={(msg) => cad.setFieldError(field.key, msg)}
        />
      ) : field.type === "select" ? (
        <SelectSlot htmlId={htmlId} field={field} value={value} error={!!error} onChange={set} />
      ) : field.type === "toggle" ? (
        <ToggleSlot htmlId={htmlId} field={field} value={value} onChange={set} />
      ) : field.type === "date" ? (
        <input
          id={htmlId}
          type="date"
          value={value}
          onChange={(e) => set(e.target.value)}
          className={formInputCls(!!error)}
          aria-invalid={!!error}
        />
      ) : field.type === "textarea" ? (
        <textarea
          id={htmlId}
          value={value}
          onChange={(e) => set(e.target.value)}
          rows={field.rows ?? 4}
          placeholder={field.placeholder}
          className={`${formInputCls(!!error)} min-h-[110px] resize-y py-2.5 leading-relaxed`}
          aria-invalid={!!error}
        />
      ) : (
        <div
          className={`relative ${
            field.destaque
              ? `rounded-md ring-1 transition-shadow duration-300 ${
                  value.trim() && !error
                    ? "ring-iris/45 shadow-[0_0_0_4px_oklch(0.76_0.115_181/0.10)]"
                    : "ring-iris/20 shadow-[0_0_0_4px_oklch(0.76_0.115_181/0.05)]"
                }`
              : ""
          }`}
        >
          {field.prefix && (
            <span className="pointer-events-none absolute left-3 top-1/2 z-[1] -translate-y-1/2 text-[13px] font-medium text-foreground/50">
              {field.prefix}
            </span>
          )}
          <input
            ref={field.autoFocus ? firstFieldRef : undefined}
            id={htmlId}
            value={value}
            onChange={(e) => set(e.target.value)}
            onBlur={onBlur}
            placeholder={field.placeholder}
            inputMode={field.inputMode}
            className={formInputCls(!!error) + adornPad(field)}
            aria-invalid={!!error}
            autoComplete="off"
          />
          {field.suffix && (
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] font-semibold text-foreground/50">
              {field.suffix}
            </span>
          )}
          {/* BOTÃO DE BUSCA (Hamilton, 2026-08-28: "nao vi o botão de pesquisar
              pelo cnpj").

              A busca sempre existiu, mas só no `onBlur` — e blur é gesto
              invisível: quem não sabe que existe, não descobre. Pior no caso de
              EDIÇÃO, em que o CNPJ já está preenchido e sair do campo sem tocar
              nele não dispara nada; sem botão não havia como rebuscar.

              `onMouseDown` + `preventDefault` para o clique NÃO tirar o foco do
              input: senão o blur dispara a mesma busca e ela roda duas vezes —
              duas chamadas à Receita por um clique. */}
          {onBlur && !isBusy && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onBlur}
              title={`Buscar ${field.label.toLowerCase()}`}
              aria-label={`Buscar ${field.label.toLowerCase()}`}
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-iris focus-visible:outline focus-visible:outline-1 focus-visible:outline-iris"
            >
              <Search className="h-4 w-4" />
            </button>
          )}
          {isBusy && (
            <Loader2
              className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-iris"
              aria-label="Buscando…"
            />
          )}
        </div>
      )}

      {error ? (
        <p
          className="mt-1.5 flex items-center gap-1 text-[12.5px] font-medium text-risk"
          role="alert"
        >
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> {error}
        </p>
      ) : field.hint ? (
        <p className="mt-1.5 text-[12px] text-foreground/60">{field.hint}</p>
      ) : null}
    </div>
  );
}

/**
 * Campo de IMAGEM (Raspa R1, 30/11/2026 — logotipo da indústria; espelho do logotipo da Empresa). O valor é um data URL:
 * a imagem escolhida é reduzida no navegador (`lib/imagemReduzida.ts`) antes de entrar no rascunho. «Remover» é a ação
 * EXPLÍCITA de apagar (lei «em branco preserva»: campo não mexido nunca apaga nada).
 */
function ImagemSlot<T extends { id: string }>({
  htmlId,
  field,
  value,
  onChange,
  onErro,
}: {
  htmlId: string;
  field: FieldDef<T>;
  value: string;
  onChange: (v: string) => void;
  onErro: (msg?: string) => void;
}) {
  const ref = React.useRef<HTMLInputElement>(null);
  const [lendo, setLendo] = React.useState(false);
  const caixa = field.imagem ?? { largura: 300, altura: 200 };
  const escolher = async (arquivo?: File) => {
    if (!arquivo) return;
    setLendo(true);
    try {
      onChange(await reduzirImagem(arquivo, caixa.largura, caixa.altura));
      onErro(undefined);
    } catch (e) {
      onErro(e instanceof ErroImagem ? e.message : "Não foi possível ler esta imagem.");
    } finally {
      setLendo(false);
    }
  };
  const temImagem = value.startsWith("data:image/");
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div
        className="grid h-[92px] w-[138px] shrink-0 place-items-center overflow-hidden rounded-md bg-white ring-1 ring-white/15"
        data-imagem-campo
      >
        {temImagem ? (
          <img src={value} alt={field.label} className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="flex flex-col items-center gap-1 text-[12px] text-neutral-500">
            <ImageOff className="h-5 w-5" aria-hidden />
            sem imagem
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          id={htmlId}
          type="button"
          disabled={lendo}
          onClick={() => ref.current?.click()}
          className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border border-white/15 px-3 text-[13px] transition hover:bg-white/[0.06] disabled:opacity-60"
        >
          {lendo ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            <Upload className="h-3.5 w-3.5" aria-hidden />
          )}
          {temImagem ? "Trocar" : "Enviar"} imagem
        </button>
        {temImagem && (
          <button
            type="button"
            onClick={() => {
              onChange("");
              onErro(undefined);
            }}
            className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border border-risk/40 px-3 text-[13px] text-risk transition hover:bg-risk/10"
          >
            <X className="h-3.5 w-3.5" aria-hidden /> Remover
          </button>
        )}
      </div>
      <input
        ref={ref}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          void escolher(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/** Select com opções estáticas ou carregadas de API (loadOptions). */
function SelectSlot<T extends { id: string }>({
  htmlId,
  field,
  value,
  error,
  onChange,
}: {
  htmlId: string;
  field: FieldDef<T>;
  value: string;
  error: boolean;
  onChange: (v: string) => void;
}) {
  const [opts, setOpts] = React.useState<{ value: string; label: string }[]>(field.options ?? []);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (!field.loadOptions) return;
    let alive = true;
    setLoading(true);
    field
      .loadOptions()
      .then((o) => alive && setOpts(o))
      .catch(() => alive && setOpts([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="relative">
      <select
        id={htmlId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={formInputCls(error)}
        aria-invalid={error}
        disabled={loading}
      >
        <option value="">{loading ? "Carregando…" : (field.opcaoVazia ?? "— Selecione —")}</option>
        {value && field.rotuloForaDaLista && !opts.some((o) => o.value === value) && (
          <option value={value}>{loading ? "Carregando…" : field.rotuloForaDaLista(value)}</option>
        )}
        {opts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {loading && (
        <Loader2 className="pointer-events-none absolute right-8 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-foreground/50" />
      )}
    </div>
  );
}

/** Toggle: options[0] = ligado, options[1] = desligado. */
function ToggleSlot<T extends { id: string }>({
  htmlId,
  field,
  value,
  onChange,
}: {
  htmlId: string;
  field: FieldDef<T>;
  value: string;
  onChange: (v: string) => void;
}) {
  const on = field.options?.[0] ?? { value: "S", label: "Sim" };
  const off = field.options?.[1] ?? { value: "N", label: "Não" };
  const isOn = value === on.value;
  return (
    <button
      id={htmlId}
      type="button"
      role="switch"
      aria-checked={isOn}
      onClick={() => onChange(isOn ? off.value : on.value)}
      className={`flex h-11 w-full cursor-pointer items-center justify-between rounded-md border px-3 text-[13px] font-semibold transition ${
        isOn
          ? "border-iris/40 bg-iris/10 text-iris"
          : "border-white/15 bg-white/[0.04] text-foreground/60"
      }`}
    >
      <span>{isOn ? on.label : off.label}</span>
      <span
        className={`relative h-5 w-9 rounded-full transition-colors ${isOn ? "bg-iris/70" : "bg-white/15"}`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
            isOn ? "translate-x-4" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
}

/* ============================================================
   RelationSection — registro FILHO como grade CRUD (herdável).
   Mini-form inline, prévia de exclusão, tudo declarativo via RelationDef.
   ============================================================ */

function relRowsOf(data: unknown): Record<string, unknown>[] {
  const d = data as { data?: unknown };
  return (Array.isArray(d?.data) ? d.data : Array.isArray(data) ? data : []) as Record<
    string,
    unknown
  >[];
}

function toRelRow(raw: Record<string, unknown>): RelRow {
  const out: RelRow = {};
  for (const [k, v] of Object.entries(raw)) out[k] = v == null ? "" : String(v);
  return out;
}

/** Input standalone do mini-form (mesmos tipos do FieldSlot, sem acoplamento ao cad). */
function MiniField({
  def,
  value,
  row,
  isEdit,
  onChange,
}: {
  def: FieldDef<RelRow>;
  value: string;
  row: RelRow;
  isEdit: boolean;
  onChange: (v: string) => void;
}) {
  const [opts, setOpts] = React.useState(def.options ?? []);
  const [loading, setLoading] = React.useState(false);
  const depValue = def.loadOptionsDep ? (row[def.loadOptionsDep.dependsOn] ?? "") : "";
  const locked = !!def.lockOnEdit && isEdit;

  React.useEffect(() => {
    const loader = def.loadOptionsDep
      ? depValue
        ? () => def.loadOptionsDep!.load(depValue)
        : null
      : def.loadOptions
        ? def.loadOptions
        : null;
    if (!loader) {
      if (def.loadOptionsDep) setOpts([]);
      return;
    }
    let alive = true;
    setLoading(true);
    loader()
      .then((o) => alive && setOpts(o))
      .catch(() => alive && setOpts([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depValue]);

  const set = (v: string) => onChange(def.mask ? def.mask(v) : v);

  return (
    <div className={fieldSizeCls(def, useCompacto())}>
      <label className="mb-1 block text-[12px] font-semibold text-foreground/80">
        {def.label}
        {def.required && <span className="ml-1 text-risk">*</span>}
        {locked && (
          <span className="ml-1.5 text-[12px] font-normal text-foreground/45">(fixo)</span>
        )}
      </label>
      {def.type === "select" ? (
        <select
          value={value}
          onChange={(e) => set(e.target.value)}
          className={formInputCls(false)}
          disabled={loading || locked}
        >
          <option value="">
            {loading
              ? "Carregando…"
              : def.loadOptionsDep && !depValue
                ? "— Selecione a dependência —"
                : "— Selecione —"}
          </option>
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
          {/* mantém o valor atual visível mesmo se não estiver nas opções carregadas */}
          {value && !opts.some((o) => o.value === value) && <option value={value}>{value}</option>}
        </select>
      ) : def.type === "date" ? (
        <input
          type="date"
          value={value}
          onChange={(e) => set(e.target.value)}
          className={formInputCls(false)}
          disabled={locked}
        />
      ) : def.type === "textarea" ? (
        <textarea
          value={value}
          onChange={(e) => set(e.target.value)}
          rows={def.rows ?? 2}
          placeholder={def.placeholder}
          className={`${formInputCls(false)} min-h-[70px] resize-y py-2`}
          disabled={locked}
        />
      ) : (
        <FieldAdorned prefix={def.prefix} suffix={def.suffix}>
          <input
            value={value}
            onChange={(e) => set(e.target.value)}
            placeholder={def.placeholder}
            inputMode={def.inputMode}
            className={formInputCls(false) + adornPad(def)}
            autoComplete="off"
            disabled={locked}
          />
        </FieldAdorned>
      )}
    </div>
  );
}

/* ============================================================
   AggregateBlock — regra Contatos×Rede (Hamilton, 2026-07-04):
   registros das FILIAIS DA MESMA REDE, só leitura + importar sem
   redigitar. Nada de duplicação manual.
   ============================================================ */

function AggregateBlock({
  relation,
  parentId,
  parentDraft,
  onImported,
}: {
  relation: RelationDef;
  parentId: string;
  parentDraft: unknown;
  onImported: () => void;
}) {
  const agg = relation.aggregate!;
  const title = agg.title(parentDraft);
  const [rows, setRows] = React.useState<RelRow[] | null>(null);
  const [loadingAgg, setLoadingAgg] = React.useState(false);
  const [importedIdx, setImportedIdx] = React.useState<Set<number>>(new Set());
  const [importingIdx, setImportingIdx] = React.useState<number | null>(null);

  React.useEffect(() => {
    if (!title) return;
    let alive = true;
    setLoadingAgg(true);
    agg
      .fetchRows(parentDraft)
      .then((r) => alive && setRows(r))
      .catch(() => alive && setRows([]))
      .finally(() => alive && setLoadingAgg(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, parentId]);

  if (!title) return null;

  async function importar(row: RelRow, idx: number) {
    setImportingIdx(idx);
    try {
      await agg.importRow(parentId, row);
      setImportedIdx((s) => new Set(s).add(idx));
      onImported();
    } finally {
      setImportingIdx(null);
    }
  }

  return (
    <div className="mt-2 rounded-lg border border-white/10 bg-white/[0.02]">
      <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-foreground/70">
          {title}
        </span>
        {agg.note && (
          <span className="hidden text-[12px] text-foreground/45 md:inline">{agg.note}</span>
        )}
        {loadingAgg && <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin text-foreground/40" />}
      </div>
      {rows && rows.length === 0 && !loadingAgg ? (
        <p className="px-3 py-3 text-[12px] text-foreground/45">
          Nenhum registro nas outras filiais da rede.
        </p>
      ) : rows && rows.length > 0 ? (
        <table className="w-full text-[12px]">
          <tbody>
            {rows.map((r, idx) => (
              <tr key={idx} className="border-t border-hair first:border-t-0">
                {agg.columns.map((c) => (
                  <td
                    key={c.key}
                    className={`px-3 py-1.5 ${c.mono ? "font-mono text-[12px]" : ""}`}
                  >
                    {r[c.key] || "—"}
                  </td>
                ))}
                <td className="w-24 px-2 py-1 text-right">
                  {importedIdx.has(idx) ? (
                    <span className="inline-flex items-center gap-1 text-[12px] font-medium text-iris">
                      <Check className="h-3 w-3" /> Importado
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => importar(r, idx)}
                      disabled={importingIdx === idx}
                      className="cursor-pointer rounded border border-white/20 bg-white/[0.05] px-2 py-1 text-[12px] font-semibold text-foreground/80 transition hover:bg-white/[0.12] hover:text-foreground disabled:opacity-50"
                    >
                      {importingIdx === idx ? "…" : "Importar"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

/* ============================================================
   SingleRecordSection — UM registro por pai (GET + POST upsert).
   Ex.: conhecimento da IA por indústria (ia_conhecimento).
   ============================================================ */

function SingleRecordSection({ relation, parentId }: { relation: RelationDef; parentId: string }) {
  const grade = useGradeCls();
  const queryClient = useQueryClient();
  const queryKey = ["rel", relation.id, parentId];
  const { data, isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      const { data } = await api.get(relation.endpoint(parentId));
      const rec = (data?.data ?? data ?? {}) as Record<string, unknown>;
      const raw = Array.isArray(rec) ? ((rec[0] ?? {}) as Record<string, unknown>) : rec;
      return relation.fromApi ? relation.fromApi(raw) : toRelRow(raw);
    },
  });

  const [row, setRow] = React.useState<RelRow>(relation.emptyRow());
  const [dirtyRec, setDirtyRec] = React.useState(false);
  const [savingRec, setSavingRec] = React.useState(false);
  const [savedFlash, setSavedFlash] = React.useState(false);
  const [recError, setRecError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (data) {
      setRow({ ...relation.emptyRow(), ...data });
      setDirtyRec(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  async function salvarRec() {
    setSavingRec(true);
    setRecError(null);
    try {
      const body = relation.toApi ? relation.toApi(row) : row;
      await api.post(relation.endpoint(parentId), body);
      await queryClient.invalidateQueries({ queryKey });
      setDirtyRec(false);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } catch (err) {
      const resp = (err as { response?: { data?: { error?: string } } })?.response;
      setRecError(resp?.data?.error || "Não foi possível salvar.");
    } finally {
      setSavingRec(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-[12.5px] text-foreground/55">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando…
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <div className={`grid ${grade} gap-y-3`}>
        {visiveis(relation.fields).map((f) => (
          <MiniField
            key={f.key}
            def={f}
            value={row[f.key] ?? ""}
            row={row}
            isEdit={false}
            onChange={(v) => {
              setRow((r) => ({ ...r, [f.key]: v }));
              setDirtyRec(true);
            }}
          />
        ))}
      </div>
      <div className="flex items-center justify-end gap-2">
        {recError && (
          <span className="flex items-center gap-1 text-[12px] font-medium text-risk" role="alert">
            <AlertTriangle className="h-3.5 w-3.5" /> {recError}
          </span>
        )}
        {savedFlash && (
          <span className="flex items-center gap-1 text-[12px] font-medium text-iris">
            <Check className="h-3.5 w-3.5" /> Salvo
          </span>
        )}
        <button
          type="button"
          onClick={salvarRec}
          disabled={!dirtyRec || savingRec}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-sh-red px-3 text-[12.5px] font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {savingRec ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          Salvar
        </button>
      </div>
    </div>
  );
}

/* ============================================================
   YearlySection — UM registro por pai POR ANO (ex.: metas anuais).
   Seletor de ano + GET/PUT {endpoint(parentId)}/{ano} (upsert).
   ============================================================ */

function YearlySection({ relation, parentId }: { relation: RelationDef; parentId: string }) {
  const queryClient = useQueryClient();
  const anoAtual = new Date().getFullYear();
  const [ano, setAno] = React.useState(anoAtual);
  const anos = Array.from({ length: 7 }, (_, i) => anoAtual + 1 - i); // próximo ano até 5 atrás

  const queryKey = ["rel", relation.id, parentId, ano];
  const user = useAuthStore((s) => s.user);
  const podeGravar = !relation.soGerenciaGrava || roleLevel(user) >= ROLE_LEVEL.manager;
  const {
    data,
    isLoading,
    error: erroDeLeitura,
  } = useQuery({
    queryKey,
    retry: false,
    queryFn: async () => {
      const { data } = await api.get(`${relation.endpoint(parentId)}/${ano}`);
      const rec = (data?.data ?? data ?? {}) as Record<string, unknown>;
      const raw = Array.isArray(rec) ? ((rec[0] ?? {}) as Record<string, unknown>) : rec;
      return relation.fromApi ? relation.fromApi(raw) : toRelRow(raw);
    },
  });

  const [row, setRow] = React.useState<RelRow>(relation.emptyRow());
  const [dirtyRec, setDirtyRec] = React.useState(false);
  const [savingRec, setSavingRec] = React.useState(false);
  const [savedFlash, setSavedFlash] = React.useState(false);
  const [recError, setRecError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (data) {
      setRow({ ...relation.emptyRow(), ...data });
      setDirtyRec(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  async function salvarAno() {
    setSavingRec(true);
    setRecError(null);
    try {
      const body = relation.toApi ? relation.toApi(row) : row;
      const url = `${relation.endpoint(parentId)}/${ano}`;
      if ((relation.saveVerb ?? "put") === "put") await api.put(url, body);
      else await api.post(url, body);
      await queryClient.invalidateQueries({ queryKey });
      setDirtyRec(false);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } catch (err) {
      const resp = (err as { response?: { data?: { error?: string; message?: string } } })
        ?.response;
      setRecError(resp?.data?.error || resp?.data?.message || "Não foi possível salvar.");
    } finally {
      setSavingRec(false);
    }
  }

  /* Leitura recusada ou falha: sem campos — grade vazia e editável pareceria «não há meta». O ano fica, para voltar. */
  const falhaDeLeitura = erroDeLeitura
    ? (erroDeLeitura as { response?: { data?: { message?: string } } }).response?.data?.message ||
      "Não foi possível ler este registro."
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <div className="flex items-center gap-2">
        <select
          value={ano}
          onChange={(e) => setAno(Number(e.target.value))}
          className={`${formInputCls(false)} h-9 w-28`}
          aria-label="Ano da meta"
        >
          {anos.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        {isLoading && <Loader2 className="h-4 w-4 animate-spin text-foreground/50" />}
        {falhaDeLeitura && (
          <span className="flex items-center gap-1 text-[12px] text-foreground/75" role="alert">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {falhaDeLeitura}
          </span>
        )}
        {recError && (
          <span className="flex items-center gap-1 text-[12px] font-medium text-risk" role="alert">
            <AlertTriangle className="h-3.5 w-3.5" /> {recError}
          </span>
        )}
        {savedFlash && (
          <span className="flex items-center gap-1 text-[12px] font-medium text-iris">
            <Check className="h-3.5 w-3.5" /> Salvo
          </span>
        )}
        {!falhaDeLeitura && !podeGravar && (
          <span className="ml-auto text-[12px] text-foreground/65">
            Só a gerência altera a meta.
          </span>
        )}
        {!falhaDeLeitura && podeGravar && (
          <button
            type="button"
            onClick={salvarAno}
            disabled={!dirtyRec || savingRec || isLoading}
            className="ml-auto inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-sh-red px-3 text-[12.5px] font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {savingRec ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            Salvar {ano}
          </button>
        )}
      </div>

      {!falhaDeLeitura && podeGravar && relation.nota && (
        <p className="text-[12px] text-foreground/65">{relation.nota}</p>
      )}

      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6" hidden={!!falhaDeLeitura}>
        {relation.fields.map((f) => (
          <div key={f.key}>
            <label className="mb-1 block text-[12px] font-semibold uppercase tracking-wider text-foreground/70">
              {f.label}
            </label>
            <FieldAdorned prefix={f.prefix} suffix={f.suffix}>
              <input
                value={row[f.key] ?? ""}
                onChange={(e) => {
                  const v = f.mask ? f.mask(e.target.value) : e.target.value;
                  setRow((r) => ({ ...r, [f.key]: v }));
                  setDirtyRec(true);
                }}
                readOnly={!podeGravar || isLoading}
                placeholder={f.placeholder ?? "0,00"}
                inputMode="numeric"
                className={`${formInputCls(false)} font-mono` + adornPad(f)}
              />
            </FieldAdorned>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ============================================================
   ToggleListSection — Prospecção/Áreas: marca/desmarca + PUT replace
   ============================================================ */

function ToggleListSection({ relation, parentId }: { relation: RelationDef; parentId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ["rel", relation.id, parentId];
  const { data, isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      const { data } = await api.get(relation.endpoint(parentId));
      return relRowsOf(data).map(toRelRow);
    },
  });
  const [sel, setSel] = React.useState<Set<string> | null>(null);
  const [savingSel, setSavingSel] = React.useState(false);
  const [savedFlash, setSavedFlash] = React.useState(false);

  const rows = React.useMemo(() => data ?? [], [data]);
  React.useEffect(() => {
    if (data) setSel(new Set(data.filter((r) => r.selected === "true").map((r) => r.id)));
  }, [data]);

  const selected = rows.filter((r) => sel?.has(r.id));
  const available = rows.filter((r) => !sel?.has(r.id));
  const dirty =
    sel != null &&
    (selected.length !== rows.filter((r) => r.selected === "true").length ||
      rows.some((r) => (r.selected === "true") !== sel.has(r.id)));

  function toggle(id: string) {
    setSel((s) => {
      const n = new Set(s ?? []);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function salvarSelecao() {
    if (!sel) return;
    setSavingSel(true);
    try {
      await api.put(relation.endpoint(parentId), {
        [relation.togglePayloadKey ?? "ids"]: Array.from(sel).map(Number),
      });
      await queryClient.invalidateQueries({ queryKey });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } finally {
      setSavingSel(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-[12.5px] text-foreground/55">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando…
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <div className="flex items-center gap-2">
        <span className="rounded-md border border-white/15 bg-white/[0.05] px-2 py-0.5 text-[12px] text-foreground/70">
          {selected.length} selecionada{selected.length === 1 ? "" : "s"}
        </span>
        {savedFlash && (
          <span className="flex items-center gap-1 text-[12px] font-medium text-iris">
            <Check className="h-3.5 w-3.5" /> Salvo
          </span>
        )}
        <button
          type="button"
          onClick={salvarSelecao}
          disabled={!dirty || savingSel}
          className="ml-auto inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-sh-red px-3 text-[12.5px] font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {savingSel ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          Salvar seleção
        </button>
      </div>

      {selected.length > 0 && (
        <div>
          <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-foreground/55">
            Selecionadas ({selected.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {selected.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => toggle(r.id)}
                title="Clique para remover"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-iris/40 bg-iris/15 px-2.5 py-1 text-[12px] font-medium text-iris transition hover:bg-iris/25"
              >
                <Check className="h-3 w-3" /> {r.nome}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-foreground/55">
          Disponíveis ({available.length})
        </div>
        {rows.length === 0 ? (
          <p className="py-4 text-[12.5px] text-foreground/50">
            Nenhum item disponível no momento. Solicite ao suporte SoftHam.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {available.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => toggle(r.id)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[12px] font-medium text-foreground/70 transition hover:bg-white/[0.08] hover:text-foreground"
              >
                <Plus className="h-3 w-3" /> {r.nome}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function RelationSection({
  relation,
  parentId,
  parentIsNew,
  parentDraft,
}: {
  relation: RelationDef;
  parentId: string;
  parentIsNew: boolean;
  parentDraft: unknown;
}) {
  const grade = useGradeCls();
  const queryClient = useQueryClient();
  const [editing, setEditing] = React.useState<RelRow | null>(null);
  const [savingRel, setSavingRel] = React.useState(false);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [relError, setRelError] = React.useState<string | null>(null);

  /* Modos com componente PRÓPRIO (toggle/single/yearly) são despachados mais
     abaixo — mas o `return` deles vem DEPOIS deste hook, e hook não pode ser
     condicional. Sem o `enabled`, esta query disparava mesmo para eles.

     Foi o que gerava os 404 no console do Hamilton (2026-08-28): a seção
     "Meta Anual" é `yearly` e busca `/goals/2026`, mas esta query genérica
     buscava `/goals` puro — rota que não existe (o backend expõe
     `/goals/:year`). Três 404 por ficha aberta, e a `YearlySection` carregava
     certo logo em seguida, o que fazia o erro parecer inofensivo. Não é:
     404 no console esconde o 404 que importa. */
  const temComponenteProprio =
    relation.mode === "toggle" || relation.mode === "single" || relation.mode === "yearly";

  const queryKey = ["rel", relation.id, parentId];
  const { data, isLoading } = useQuery({
    queryKey,
    enabled: !parentIsNew && !temComponenteProprio,
    queryFn: async () => {
      const { data } = await api.get(relation.endpoint(parentId));
      return relRowsOf(data).map((r) => (relation.fromApi ? relation.fromApi(r) : toRelRow(r)));
    },
  });
  const rows = data ?? [];

  if (parentIsNew) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-8 text-center">
        <Clock className="h-4 w-4 text-foreground/40" aria-hidden />
        <p className="max-w-md text-[12.5px] text-foreground/55">
          Salve o cadastro primeiro — {relation.title.toLowerCase()} só existem depois que o
          registro tem código.
        </p>
      </div>
    );
  }

  if (relation.mode === "toggle") {
    return <ToggleListSection relation={relation} parentId={parentId} />;
  }

  if (relation.mode === "single") {
    return <SingleRecordSection relation={relation} parentId={parentId} />;
  }

  if (relation.mode === "yearly") {
    return <YearlySection relation={relation} parentId={parentId} />;
  }

  const invalidate = () => queryClient.invalidateQueries({ queryKey });
  /* Sem campo editável (ex.: o único editável era o % sob sigilo, e o usuário não é master):
     a linha só se inclui/remove — não há o que editar. */
  const soChave = visiveis(relation.fields).every((f) => f.lockOnEdit);

  async function salvarLinha() {
    if (!editing) return;
    const faltando = visiveis(relation.fields).find(
      (f) => f.required && !(editing[f.key] ?? "").trim(),
    );
    if (faltando) {
      setRelError(`Preencha: ${faltando.label}.`);
      return;
    }
    setRelError(null);
    setSavingRel(true);
    try {
      const body = relation.toApi ? relation.toApi(editing) : editing;
      const rowId = editing[relation.idKey];
      if (relation.saveMode === "upsert" || !rowId) {
        // chave composta no backend: POST faz INSERT ... ON CONFLICT DO UPDATE
        await api.post(relation.endpoint(parentId), body);
      } else {
        await api.put(`${relation.endpoint(parentId)}/${rowId}`, body);
      }
      setEditing(null);
      await invalidate();
    } catch (err) {
      const resp = (err as { response?: { data?: { error?: string } } })?.response;
      setRelError(resp?.data?.error || "Não foi possível salvar.");
    } finally {
      setSavingRel(false);
    }
  }

  async function excluirLinha(row: RelRow) {
    setDeletingId(null);
    try {
      const url = relation.deletePath
        ? relation.deletePath(parentId, row)
        : `${relation.endpoint(parentId)}/${row[relation.idKey]}`;
      await api.delete(url);
      await invalidate();
    } catch (err) {
      const resp = (err as { response?: { data?: { error?: string } } })?.response;
      setRelError(resp?.data?.error || "Não foi possível excluir.");
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      {/* barra da grade */}
      <div className="flex items-center gap-2">
        <span className="rounded-md border border-white/15 bg-white/[0.05] px-2 py-0.5 text-[12px] text-foreground/70">
          {isLoading ? "carregando…" : `${rows.length} registro${rows.length === 1 ? "" : "s"}`}
        </span>
        {relError && (
          <span className="flex items-center gap-1 text-[12px] font-medium text-risk" role="alert">
            <AlertTriangle className="h-3.5 w-3.5" /> {relError}
          </span>
        )}
        {!relation.readOnly && (
          <button
            type="button"
            onClick={() => {
              setRelError(null);
              setEditing(relation.emptyRow());
            }}
            className="ml-auto inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-sh-red px-3 text-[12.5px] font-semibold text-white hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" /> {relation.addLabel ?? "Adicionar"}
          </button>
        )}
      </div>

      {/* mini-form inline */}
      {editing && (
        <div className="rounded-lg border border-white/15 bg-white/[0.04] p-3">
          <div className={`grid ${grade} gap-y-3`}>
            {visiveis(relation.fields).map((f) => (
              <MiniField
                key={f.key}
                def={f}
                value={editing[f.key] ?? ""}
                row={editing}
                isEdit={!!editing[relation.idKey]}
                onChange={(v) => setEditing((e) => (e ? { ...e, [f.key]: v } : e))}
              />
            ))}
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[12.5px] font-semibold text-foreground hover:bg-white/[0.08]"
            >
              <X className="h-3.5 w-3.5" /> Cancelar
            </button>
            <button
              type="button"
              onClick={salvarLinha}
              disabled={savingRel}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-sh-red px-3 text-[12.5px] font-semibold text-white hover:brightness-110 disabled:opacity-60"
            >
              {savingRel ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              Salvar
            </button>
          </div>
        </div>
      )}

      {/* grade */}
      {rows.length === 0 && !isLoading ? (
        <p className="py-6 text-center text-[12.5px] text-foreground/50">Nenhum registro ainda.</p>
      ) : (
        <table className="w-full text-[12.5px]">
          <thead className="text-[12px] uppercase tracking-wider text-foreground/55">
            <tr>
              {visiveis(relation.columns).map((c) => (
                <th
                  key={c.key}
                  className={`px-2.5 py-2 font-semibold ${
                    c.align === "right"
                      ? "text-right"
                      : c.align === "center"
                        ? "text-center"
                        : "text-left"
                  }`}
                >
                  {c.label}
                </th>
              ))}
              {!relation.readOnly && <th className="w-20" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const rowId = r[relation.idKey];
              return (
                <tr key={rowId} className="border-t border-hair transition hover:bg-white/[0.03]">
                  {visiveis(relation.columns).map((c) => (
                    <td
                      key={c.key}
                      className={`px-2.5 py-2 ${c.mono ? "font-mono text-[12px]" : ""} ${
                        c.align === "right"
                          ? "text-right"
                          : c.align === "center"
                            ? "text-center"
                            : ""
                      }`}
                    >
                      {r[c.key] || "—"}
                    </td>
                  ))}
                  {relation.readOnly ? null : (
                    <td className="px-2 py-1.5 text-right">
                      {deletingId === rowId ? (
                        <span className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => excluirLinha(r)}
                            className="cursor-pointer rounded bg-risk px-2 py-1 text-[12px] font-bold text-white"
                          >
                            Excluir
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingId(null)}
                            className="cursor-pointer rounded border border-white/20 px-2 py-1 text-[12px] font-semibold text-foreground/80"
                          >
                            Não
                          </button>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5">
                          {!relation.noEdit && !soChave && (
                            <button
                              type="button"
                              title="Editar"
                              onClick={() => {
                                setRelError(null);
                                setEditing(r);
                              }}
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded text-foreground/60 transition hover:bg-white/[0.08] hover:text-foreground"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Excluir"
                            onClick={() => setDeletingId(rowId)}
                            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded text-foreground/60 transition hover:bg-risk/20 hover:text-risk"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {/* bloco agregado (ex.: contatos da rede) */}
      {relation.aggregate && (
        <AggregateBlock
          relation={relation}
          parentId={parentId}
          parentDraft={parentDraft}
          onImported={invalidate}
        />
      )}
    </div>
  );
}

/* ============================================================
   FormRenderer — a ficha completa: nav sticky + seções + scroll-spy
   ============================================================ */

export function FormRenderer<T extends { id: string }>({
  form,
  cad,
  onSubmit,
  firstFieldRef,
  compacto,
  progresso,
}: {
  form: CadastroForm<T>;
  cad: ReturnType<typeof useCadastro<T>>;
  onSubmit: () => void;
  firstFieldRef?: React.RefObject<HTMLInputElement | null>;
  /** ficha em gaveta estreita: sempre chips no topo, nunca a nav lateral (que depende da largura da TELA, não da gaveta) */
  compacto?: boolean;
  /** dica de preenchimento por seção (ver lib/forms/progressoFicha.ts) — só visual */
  progresso?: Record<string, { preenchidos: number; total: number }>;
}) {
  const scrollRef = React.useRef<HTMLFormElement>(null);
  const [active, setActive] = React.useState(form.visibleSections()[0]?.id ?? "");

  // Scroll-spy: a seção mais visível acende na nav (melhoria sobre o SalesSpot,
  // que só destacava no clique).
  React.useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const els = Array.from(root.querySelectorAll<HTMLElement>("[data-section]"));
    if (els.length === 0) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible) setActive((visible.target as HTMLElement).dataset.section!);
      },
      { root, threshold: [0.25, 0.5, 0.75] },
    );
    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [form]);

  const goTo = (id: string) => {
    setActive(id);
    /* Rola SÓ o container da ficha. `scrollIntoView` também rolava os ancestrais (a janela
       MDI inteira deslizava para cima quando a ficha vive numa gaveta dentro da janela). */
    const form = scrollRef.current;
    const alvo = form?.querySelector<HTMLElement>(`#sec-${id}`);
    if (!form || !alvo) return;
    const pad = parseFloat(getComputedStyle(form).scrollPaddingTop) || 0;
    const top =
      alvo.getBoundingClientRect().top - form.getBoundingClientRect().top + form.scrollTop;
    form.scrollTo({ top: top - pad, behavior: "smooth" });
  };

  return (
    <CompactoCtx.Provider value={!!compacto}>
      <div className="flex min-h-0 min-w-0 flex-1">
        {/* nav lateral — vira chips no topo quando a janela é estreita */}
        {/* w-56 e não w-48 (Hamilton, 2026-08-28: "nao gosto que trunque").
          Medido nos títulos reais: "Identificação e Status", "Comunicação
          Digital", "Descontos Padrão", "Clientes que já compraram" — em 192px
          quase todos viravam "Identificação ...". 32px a mais resolvem a
          maioria, e o que ainda não couber quebra em duas linhas em vez de
          cortar (ver `SectionNav`). O custo é 32px de largura do form, que
          sobra na janela MDI mesmo no piso de 1366×768. */}
        <aside
          className={`hidden w-56 shrink-0 border-r border-[var(--mdi-hair)] bg-[var(--mdi-nav)] p-3 ${
            compacto ? "" : "md:block"
          }`}
        >
          <div className="sticky top-3">
            <SectionNav
              sections={form.visibleSections()}
              active={active}
              onGo={goTo}
              progresso={progresso}
            />
          </div>
        </aside>

        <form
          ref={scrollRef}
          className={`min-h-0 min-w-0 flex-1 snap-y snap-mandatory overflow-y-auto ${
            compacto ? "scroll-pt-11" : ""
          }`}
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          noValidate
        >
          {/* chips horizontais (janela estreita) */}
          <div
            className={`no-scrollbar sticky top-0 z-10 flex gap-1 overflow-x-auto border-b border-white/10 bg-[oklch(0.15_0.02_220/0.95)] px-3 py-2 backdrop-blur ${
              compacto ? "" : "md:hidden"
            }`}
          >
            {form.visibleSections().map((s, i) => (
              <button
                key={s.id}
                type="button"
                disabled={s.soon}
                onClick={() => goTo(s.id)}
                className={`shrink-0 rounded-full px-2.5 py-1 font-mono text-[12px] font-semibold ${
                  s.soon
                    ? "text-foreground/35"
                    : active === s.id
                      ? "bg-white/[0.12] text-foreground"
                      : "text-foreground/60"
                }`}
              >
                {String(i + 1).padStart(2, "0")} {s.title}
                {!s.soon && progresso?.[s.id] && (
                  <span className="ml-1.5 tabular-nums text-foreground/50">
                    {progresso[s.id].preenchidos}/{progresso[s.id].total}
                  </span>
                )}
              </button>
            ))}
          </div>

          {form.visibleSections().map((s, i) => {
            const act = form.sectionAction(s.id);
            const rel = form.relationOf(s.id);
            const Painel = rel ? undefined : form.sectionPanel(s.id);
            return (
              <FormSectionCard
                key={s.id}
                section={s}
                index={i}
                action={
                  act
                    ? { label: act.label, onClick: () => act.run(cad.draft, cad.patch) }
                    : undefined
                }
                custom={
                  rel ? (
                    <RelationSection
                      relation={rel}
                      parentId={cad.draft.id}
                      parentIsNew={cad.isNew}
                      parentDraft={cad.draft}
                    />
                  ) : Painel ? (
                    <Painel draft={cad.draft} patch={cad.patch} isNew={cad.isNew} />
                  ) : undefined
                }
              >
                {form.fieldsOf(s.id).map((f) => (
                  <FieldSlot
                    key={f.key}
                    form={form}
                    field={f}
                    draft={cad.draft}
                    errors={cad.errors}
                    busy={cad.busy}
                    cad={cad}
                    firstFieldRef={firstFieldRef}
                  />
                ))}
              </FormSectionCard>
            );
          })}
          <button type="submit" className="sr-only" tabIndex={-1}>
            Salvar
          </button>
        </form>
      </div>
    </CompactoCtx.Provider>
  );
}

/* ============================================================
   FichaHeader — banda aurora padrão de TODA ficha de cadastro.
   Evolução do padrão que Hamilton prototipou no V1 (eyebrow
   "EDITANDO INDÚSTRIA" + nome grande), agora sobre gradiente
   vivo da marca (petróleo + brasa) com o ícone do módulo em
   marca d'água. Sem foto: a ficha é território de digitação —
   a imagem mora no hero da LISTA.
   ============================================================ */

export function FichaHeader({
  icon: Icon,
  eyebrow,
  title,
  subtitle,
  dirty,
  onBack,
  backLabel = "Lista",
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  eyebrow: string;
  title: string;
  subtitle?: string;
  dirty?: boolean;
  onBack?: () => void;
  /** texto do botão de voltar (padrão "Lista"; na gaveta, "Fechar") */
  backLabel?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className="relative shrink-0 overflow-hidden border-b border-white/10"
      style={{
        backgroundColor: "var(--mdi-titulo)",
        backgroundImage:
          "radial-gradient(56% 130% at 8% -20%, oklch(0.30 0.06 220 / 0.55) 0%, transparent 62%)," +
          "radial-gradient(44% 150% at 88% 130%, oklch(0.34 0.11 27 / 0.30) 0%, transparent 60%)",
      }}
    >
      <Icon
        aria-hidden
        className="pointer-events-none absolute -bottom-5 right-4 h-24 w-24 -rotate-6 text-foreground opacity-[0.05]"
      />
      <div className="relative flex items-center gap-3 px-4 py-3.5 sm:px-5">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.06] px-3 text-[12.5px] font-medium text-foreground/85 backdrop-blur-sm hover:bg-white/[0.10]"
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
            {backLabel}
          </button>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-foreground/55">
            <span className="h-1 w-1 rounded-full bg-sh-red" aria-hidden />
            {eyebrow}
          </div>
          {/* Instrument Serif SÓ aqui (Hamilton escolheu "Plex + serifada",
              2026-08-28). A família do form continua IBM Plex Sans; a serifada
              entra apenas no NOME da ficha, que é o único ponto onde a tela
              precisa de uma pausa. `--font-display` já existia no tema e a
              casa já carrega a fonte — nenhuma família nova entra.
              `font-normal` porque a Instrument Serif só tem o peso 400: pedir
              600 faria o navegador engordá-la artificialmente. */}
          <div className="mt-0.5 truncate font-display text-[26px] font-normal leading-none text-foreground">
            {title}
          </div>
          {subtitle && (
            <div className="truncate font-mono text-[12px] text-foreground/60">{subtitle}</div>
          )}
        </div>
        {dirty && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-attention/50 bg-attention/20 px-2.5 py-1.5 text-[12px] font-semibold text-attention">
            <AlertTriangle className="h-4 w-4" aria-hidden />
            <span className="hidden sm:inline">Alterações não salvas</span>
            <span className="sm:hidden">Não salvo</span>
          </span>
        )}
        {children}
      </div>
    </div>
  );
}
