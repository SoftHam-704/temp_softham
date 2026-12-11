/**
 * USUÁRIOS — a base de quem entra, e as políticas de grupo.
 *
 * ── As duas abas (Hamilton, 2026-08-30) ───────────────────────────────────
 * Como no V1. A segunda é a matriz de permissões por grupo (Ver · Incluir ·
 * Alterar · Excluir, por tela) e ela BLOQUEIA DE VERDADE: o backend aplica a
 * matriz. Quem não está em nenhum grupo vê tudo; o master nunca é limitado;
 * telas ainda não portadas não aparecem na matriz e não são controladas.
 * O vínculo do usuário é o CÓDIGO do grupo (string) — nunca número.
 *
 * ── A senha ───────────────────────────────────────────────────────────────
 * Nunca chega aqui — o backend devolve `tem_senha` e `senha_com_hash`. O
 * campo abre vazio; em branco preserva a atual. E a lista marca quem ainda
 * usa a senha padrão migrada em 2026-08-30 (bcrypt de "123"): o hash protege
 * o banco, não impede quem adivinha.
 */
import * as React from "react";
import {
  UserCog,
  Plus,
  Save,
  Trash2,
  UserX,
  AlertTriangle,
  ShieldCheck,
  Info,
  X,
  RefreshCw,
  Pencil,
} from "lucide-react";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";

/** Mensagem do backend (`message`) quando há; senão o texto de reserva. */
const msgErro = (e: unknown, reserva: string): string =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message ?? reserva;

type Usuario = {
  codigo: number;
  nome: string;
  sobrenome: string | null;
  usuario: string | null;
  grupo: string | null;
  master: boolean;
  gerencia: boolean;
  ativo: boolean;
  telefone: string | null;
  iniciais: string | null;
  tem_senha: boolean;
  senha_com_hash: boolean;
  /** Última mudança de acesso (quem e quando). Ausente em quem nunca foi inativado. */
  acesso_acao?: "inativou" | "reativou" | null;
  acesso_autor?: string | null;
  acesso_em?: string | null;
};

/** Sem senha não é «senha sem criptografia»: são três estados, não dois. */
const textoDaSenha = (u?: Usuario) => {
  if (!u?.tem_senha) return "Este usuário não tem senha e não consegue entrar. Defina uma e salve.";
  return u.senha_com_hash
    ? "Senha guardada com criptografia. Em branco mantém a atual."
    : "Esta senha ainda não está criptografada — salve uma nova para corrigir.";
};

const textoDoRegistro = (u: Usuario) => {
  const quando = new Date(u.acesso_em ?? "").toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
  const acao = u.acesso_acao === "reativou" ? "Reativado" : "Inativado";
  return `${acao} por ${u.acesso_autor} em ${quando}.`;
};

type Grupo = { grupo: string; descricao: string; usuarios: number };

type Coluna = "ver" | "incluir" | "modificar" | "excluir";
const COLUNAS: ReadonlyArray<readonly [Coluna, string]> = [
  ["ver", "Ver"],
  ["incluir", "Incluir"],
  ["modificar", "Alterar"],
  ["excluir", "Excluir"],
];

type Tela = {
  chave: string;
  label: string;
  secao: string;
  ver: boolean;
  incluir: boolean;
  modificar: boolean;
  excluir: boolean;
};
type Secao = { id: string; label: string };

const VAZIO: Partial<Usuario> & { senha: string } = {
  nome: "",
  sobrenome: "",
  usuario: "",
  grupo: null,
  master: false,
  gerencia: false,
  ativo: true,
  telefone: "",
  iniciais: "",
  senha: "",
};

export function UsuariosWindow() {
  const [aba, setAba] = React.useState<"base" | "politicas">("base");
  const [usuarios, setUsuarios] = React.useState<Usuario[]>([]);
  const [grupos, setGrupos] = React.useState<Grupo[]>([]);
  const [sel, setSel] = React.useState<number | "novo" | null>(null);
  const [draft, setDraft] = React.useState({ ...VAZIO });
  const [carregando, setCarregando] = React.useState(true);
  const [erro, setErro] = React.useState<string | null>(null);
  const [erroGrupos, setErroGrupos] = React.useState<string | null>(null);
  const [ok, setOk] = React.useState<string | null>(null);
  const [salvando, setSalvando] = React.useState(false);
  /* Inativar pede um segundo clique: derruba a pessoa do sistema. */
  const [confirmando, setConfirmando] = React.useState(false);
  const meuCodigo = useAuthStore((s) => s.user?.id);

  /* Falha de grupos NUNCA vira lista vazia: fica em `erroGrupos` e a aba de
     políticas mostra a mensagem com "Tentar de novo". */
  const recarregarGrupos = React.useCallback(async () => {
    try {
      const g = await api.get("/users/groups");
      setGrupos((g.data?.data ?? []) as Grupo[]);
      setErroGrupos(null);
    } catch (e) {
      setErroGrupos(msgErro(e, "Não foi possível carregar os grupos."));
    }
  }, []);

  const recarregar = React.useCallback(async () => {
    const [u] = await Promise.all([api.get("/users"), recarregarGrupos()]);
    setUsuarios((u.data?.data ?? []) as Usuario[]);
  }, [recarregarGrupos]);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        await recarregar();
      } catch (e) {
        if (vivo) setErro(msgErro(e, "Não foi possível carregar agora."));
      } finally {
        if (vivo) setCarregando(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [recarregar]);

  const aviso = (msg: string) => {
    setOk(msg);
    window.setTimeout(() => setOk(null), 2600);
  };

  const escolher = (u: Usuario) => {
    setErro(null);
    setConfirmando(false);
    setSel(u.codigo);
    /* Acesso em branco no legado vale como LIGADO, igual ao login. */
    setDraft({ ...u, ativo: u.ativo !== false, senha: "" });
  };

  const novo = () => {
    setErro(null);
    setConfirmando(false);
    setSel("novo");
    setDraft({ ...VAZIO });
  };

  const salvar = async () => {
    setErro(null);
    setSalvando(true);
    try {
      /* `grupo` vai como string; "" remove o vínculo. */
      const body: Record<string, unknown> = { ...draft, grupo: draft.grupo ?? "" };
      /* Senha vazia nem entra no payload — é o backend que preserva, e
         mandar "" seria pedir para apagar. */
      if (!draft.senha?.trim()) delete body.senha;

      if (sel === "novo") {
        const { data } = await api.post("/users", body);
        await recarregar();
        setSel(data?.data?.codigo ?? null);
        aviso("Usuário criado.");
      } else {
        await api.put(`/users/${sel}`, body);
        await recarregar();
        aviso("Usuário salvo.");
      }
      setDraft((d) => ({ ...d, senha: "" }));
    } catch (e) {
      const msg =
        (e as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        "Não foi possível salvar.";
      setErro(msg);
    } finally {
      setSalvando(false);
    }
  };

  const inativar = async () => {
    if (typeof sel !== "number") return;
    if (!confirmando) {
      setConfirmando(true);
      return;
    }
    setConfirmando(false);
    setErro(null);
    try {
      await api.delete(`/users/${sel}`);
      await recarregar();
      /* A ficha continua aberta: o usuário não sumiu, só ficou sem acesso. */
      setDraft((d) => ({ ...d, ativo: false }));
      aviso("Usuário inativado.");
    } catch (e) {
      const msg =
        (e as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        "Não foi possível inativar.";
      setErro(msg);
    }
  };

  const escolhido = usuarios.find((u) => u.codigo === sel);
  const podeInativar =
    typeof sel === "number" &&
    escolhido?.ativo !== false &&
    String(sel) !== String(meuCodigo ?? "");

  const campo = (
    rotulo: string,
    chave: keyof typeof draft,
    extra?: { tipo?: string; dica?: string; largura?: string },
  ) => (
    <div className={extra?.largura ?? "w-full"}>
      <label className="mb-1 block text-[12px] font-medium text-foreground/80">{rotulo}</label>
      <input
        type={extra?.tipo ?? "text"}
        value={String(draft[chave] ?? "")}
        onChange={(e) => setDraft((d) => ({ ...d, [chave]: e.target.value }))}
        className="h-9 w-full rounded-md border border-white/12 bg-white/[0.03] px-3 text-[13px] outline-none transition focus:border-iris/60"
      />
      {extra?.dica && <p className="mt-1 text-[11px] text-muted-foreground">{extra.dica}</p>}
    </div>
  );

  const toggle = (rotulo: string, chave: "master" | "gerencia" | "ativo", dica?: string) => (
    <label className="flex cursor-pointer items-start gap-2">
      <input
        type="checkbox"
        checked={Boolean(draft[chave])}
        onChange={(e) => setDraft((d) => ({ ...d, [chave]: e.target.checked }))}
        className="mt-0.5 h-4 w-4 accent-[oklch(0.8_0.12_155)]"
      />
      <span>
        <span className="text-[13px]">{rotulo}</span>
        {dica && <span className="block text-[11px] text-muted-foreground">{dica}</span>}
      </span>
    </label>
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b border-hair px-4">
        {(
          [
            ["base", "Base de usuários"],
            ["politicas", "Políticas de grupo"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setAba(k)}
            className={`border-b-2 px-3 py-2.5 text-[12.5px] transition ${
              aba === k
                ? "border-iris font-semibold text-iris"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {aba === "base" ? (
        <div className="flex min-h-0 flex-1">
          {/* A lista */}
          <aside className="flex w-60 shrink-0 flex-col border-r border-hair">
            <div className="flex items-center justify-between border-b border-hair px-4 py-2.5">
              <span className="text-[12px] text-muted-foreground">
                {usuarios.length} usuário{usuarios.length === 1 ? "" : "s"}
              </span>
              <button
                type="button"
                onClick={novo}
                className="inline-flex items-center gap-1 rounded-md border border-white/15 px-2 py-1 text-[12px] transition hover:bg-white/[0.06]"
              >
                <Plus className="h-3 w-3" aria-hidden /> Novo
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto py-1">
              {carregando ? (
                <div className="space-y-1.5 p-3">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-7 animate-pulse rounded bg-white/[0.04]" />
                  ))}
                </div>
              ) : (
                usuarios.map((u) => (
                  <button
                    key={u.codigo}
                    type="button"
                    onClick={() => escolher(u)}
                    className={`flex w-full items-center gap-2 px-4 py-1.5 text-left text-[12.5px] transition ${
                      u.codigo === sel
                        ? "bg-iris/10 font-medium text-iris"
                        : "text-foreground/80 hover:bg-white/[0.05]"
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {u.nome} {u.sobrenome ?? ""}
                    </span>
                    {u.master && (
                      <ShieldCheck
                        className="h-3 w-3 shrink-0 text-attention"
                        aria-label="master"
                      />
                    )}
                    {u.ativo === false && (
                      <span className="shrink-0 text-[12px] text-muted-foreground">inativo</span>
                    )}
                  </button>
                ))
              )}
            </div>
          </aside>

          {/* A ficha */}
          <div className="flex min-w-0 flex-1 flex-col">
            {sel === null ? (
              <div className="flex flex-1 items-center justify-center p-8 text-center text-[13px] text-muted-foreground">
                {erro ?? "Escolha um usuário à esquerda, ou crie um novo."}
              </div>
            ) : (
              <>
                <div className="min-h-0 flex-1 space-y-5 overflow-auto p-5">
                  <div className="grid grid-cols-2 gap-3">
                    {campo("Nome", "nome")}
                    {campo("Sobrenome", "sobrenome")}
                    {campo("Login", "usuario")}
                    {campo("Telefone / WhatsApp", "telefone")}
                    {campo("Senha", "senha", {
                      tipo: "password",
                      dica:
                        sel === "novo"
                          ? "Obrigatória para criar o usuário."
                          : "Em branco mantém a senha atual.",
                    })}
                    {campo("Iniciais", "iniciais", {
                      dica: "Até 4 letras, usadas nos avatares.",
                    })}
                  </div>

                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-foreground/80">
                      Grupo
                    </label>
                    <select
                      value={draft.grupo == null ? "" : String(draft.grupo)}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          grupo: e.target.value === "" ? null : e.target.value,
                        }))
                      }
                      className="h-9 w-full rounded-md border border-white/12 bg-white/[0.03] px-3 text-[13px] outline-none focus:border-iris/60"
                    >
                      <option value="">Sem grupo</option>
                      {grupos.map((g) => (
                        <option key={g.grupo} value={g.grupo}>
                          {g.descricao}
                        </option>
                      ))}
                    </select>
                    {erroGrupos && (
                      <p className="mt-1 text-[11px] text-risk">
                        Grupos indisponíveis: {erroGrupos}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2.5 rounded-lg border border-hair bg-white/[0.02] p-4">
                    {toggle("Acesso ativo", "ativo", "Desligado, a pessoa não entra no sistema.")}
                    {escolhido?.acesso_em && (
                      <p className="text-[12px] text-muted-foreground">
                        {textoDoRegistro(escolhido)}
                      </p>
                    )}
                    {toggle("Gerência", "gerencia", "Vê a carteira da equipe, não só a própria.")}
                    {toggle(
                      "Administrador master",
                      "master",
                      "Configura empresa, usuários e parâmetros de todos.",
                    )}
                  </div>

                  {/* O estado da senha, dito em palavras — o campo está sempre
                      vazio porque o valor não trafega. */}
                  {sel !== "novo" && (
                    <div className="flex items-start gap-2 rounded-md border border-white/10 bg-white/[0.02] px-3 py-2 text-[12px] text-muted-foreground">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-iris/80" aria-hidden />
                      <span>{textoDaSenha(escolhido)}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-3 border-t border-white/10 bg-[oklch(0.16_0.02_220)] px-5 py-3">
                  {podeInativar && (
                    <button
                      type="button"
                      onClick={inativar}
                      onBlur={() => setConfirmando(false)}
                      className="inline-flex min-h-9 items-center gap-2 rounded-md border border-risk/40 px-3 text-[13px] text-risk transition hover:bg-risk/10"
                    >
                      <UserX className="h-3.5 w-3.5" aria-hidden />
                      {confirmando ? "Confirmar inativação" : "Inativar"}
                    </button>
                  )}
                  {erro && (
                    <span className="flex items-center gap-1.5 text-[12px] text-risk">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> {erro}
                    </span>
                  )}
                  {ok && <span className="text-[12px] text-iris">{ok}</span>}
                  <button
                    type="button"
                    onClick={salvar}
                    disabled={salvando}
                    className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-md bg-iris px-5 text-[14px] font-semibold text-background transition hover:brightness-110 disabled:opacity-40"
                  >
                    <Save className="h-4 w-4" aria-hidden />
                    {salvando ? "Salvando…" : "Salvar"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        <PoliticasDeGrupo grupos={grupos} erroGrupos={erroGrupos} onMudou={recarregar} />
      )}
    </div>
  );
}

/**
 * As POLÍTICAS DE GRUPO — lista de grupos à esquerda, matriz à direita.
 *
 * A matriz bloqueia de verdade (o backend a aplica). O que não aparece nela
 * — telas ainda não portadas — não é controlado.
 */
function PoliticasDeGrupo({
  grupos,
  erroGrupos,
  onMudou,
}: {
  grupos: Grupo[];
  erroGrupos: string | null;
  onMudou: () => Promise<void>;
}) {
  const [codigo, setCodigo] = React.useState("");
  const [nome, setNome] = React.useState("");
  const [sel, setSel] = React.useState<string | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [ok, setOk] = React.useState<string | null>(null);

  const aviso = (msg: string) => {
    setOk(msg);
    window.setTimeout(() => setOk(null), 2600);
  };

  const criar = async () => {
    const cod = codigo.trim().toUpperCase();
    const desc = nome.trim();
    if (!cod || !desc) return;
    setErro(null);
    try {
      await api.post("/users/groups", { grupo: cod, descricao: desc });
      setCodigo("");
      setNome("");
      await onMudou();
      setSel(cod);
      aviso("Grupo criado.");
    } catch (e) {
      setErro(msgErro(e, "Não foi possível criar o grupo."));
    }
  };

  const excluir = async (g: Grupo) => {
    setErro(null);
    try {
      await api.delete(`/users/groups/${encodeURIComponent(g.grupo)}`);
      if (sel === g.grupo) setSel(null);
      await onMudou();
      aviso("Grupo excluído.");
    } catch (e) {
      setErro(msgErro(e, "Não foi possível excluir."));
    }
  };

  const entrada =
    "h-9 w-full rounded-md border border-white/12 bg-white/[0.03] px-3 text-[13px] outline-none focus:border-iris/60";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-start gap-2 border-b border-hair px-5 py-2.5 text-[12px] leading-relaxed">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-iris/80" aria-hidden />
        <span>
          <strong className="font-semibold">
            O grupo restringe as telas de verdade. Quem não está em nenhum grupo vê tudo; o usuário
            master nunca é limitado.
          </strong>{" "}
          Telas sem marca de restrição ficam liberadas. O que não aparece na matriz (telas ainda não
          portadas) não é controlado.
        </span>
      </div>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-72 shrink-0 flex-col border-r border-hair">
          <div className="space-y-2 border-b border-hair p-3">
            <div className="flex gap-2">
              <div className="w-24">
                <label className="mb-1 block text-[12px] font-medium text-foreground/80">
                  Código
                </label>
                <input
                  value={codigo}
                  maxLength={20}
                  onChange={(e) => setCodigo(e.target.value.toUpperCase())}
                  onKeyDown={(e) => e.key === "Enter" && criar()}
                  placeholder="VEND"
                  className={entrada}
                />
              </div>
              <div className="min-w-0 flex-1">
                <label className="mb-1 block text-[12px] font-medium text-foreground/80">
                  Nome (até 20)
                </label>
                <input
                  value={nome}
                  maxLength={20}
                  onChange={(e) => setNome(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && criar()}
                  placeholder="Vendedores"
                  className={entrada}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={criar}
              disabled={!codigo.trim() || !nome.trim()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/15 px-3 text-[12.5px] transition hover:bg-white/[0.06] disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden /> Criar grupo
            </button>
            {erro && (
              <p className="flex items-start gap-1.5 text-[12px] text-risk">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {erro}
              </p>
            )}
            {ok && <p className="text-[12px] text-iris">{ok}</p>}
          </div>

          <div className="min-h-0 flex-1 overflow-auto py-1">
            {erroGrupos ? (
              <div className="space-y-2 p-4 text-[12.5px]">
                <p className="flex items-start gap-1.5 text-risk">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  {erroGrupos}
                </p>
                <button
                  type="button"
                  onClick={() => void onMudou().catch(() => undefined)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/15 px-3 transition hover:bg-white/[0.06]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Tentar de novo
                </button>
              </div>
            ) : grupos.length === 0 ? (
              <p className="p-4 text-center text-[12.5px] text-muted-foreground">
                Nenhum grupo criado. Os usuários funcionam sem grupo e veem tudo.
              </p>
            ) : (
              grupos.map((g) => (
                <div
                  key={g.grupo}
                  className={`flex items-center gap-1 pr-2 transition ${
                    g.grupo === sel ? "bg-iris/10" : "hover:bg-white/[0.05]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSel(g.grupo)}
                    className={`flex min-w-0 flex-1 items-center gap-2 px-4 py-2 text-left text-[12.5px] ${
                      g.grupo === sel ? "font-medium text-iris" : "text-foreground/80"
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {g.descricao}
                      <span className="ml-1.5 font-mono text-[10.5px] text-muted-foreground">
                        {g.grupo}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                      {g.usuarios}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => excluir(g)}
                    aria-label={`Excluir ${g.descricao}`}
                    className="rounded p-1 text-muted-foreground transition hover:bg-risk/10 hover:text-risk"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
              ))
            )}
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {sel === null ? (
            <div className="flex flex-1 items-center justify-center p-8 text-center text-[13px] text-muted-foreground">
              Escolha um grupo à esquerda para ver e editar as permissões.
            </div>
          ) : (
            <MatrizPermissoes
              key={sel}
              grupo={sel}
              onRenomeado={async () => {
                await onMudou();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** Checkbox com estado indeterminado (marca mista da seção). */
function Check({
  checked,
  indeterminate,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  const ref = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (ref.current) ref.current.indeterminate = Boolean(indeterminate) && !checked;
  }, [indeterminate, checked]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="h-4 w-4 accent-[oklch(0.8_0.12_155)] disabled:opacity-30"
    />
  );
}

/** A matriz de um grupo: telas por seção × Ver/Incluir/Alterar/Excluir. */
function MatrizPermissoes({
  grupo,
  onRenomeado,
}: {
  grupo: string;
  onRenomeado: () => Promise<void>;
}) {
  const [descricao, setDescricao] = React.useState("");
  const [secoes, setSecoes] = React.useState<Secao[]>([]);
  const [telas, setTelas] = React.useState<Tela[]>([]);
  const [original, setOriginal] = React.useState("");
  const [carregando, setCarregando] = React.useState(true);
  const [erro, setErro] = React.useState<string | null>(null);
  const [ok, setOk] = React.useState<string | null>(null);
  const [salvando, setSalvando] = React.useState(false);
  const [renomeando, setRenomeando] = React.useState(false);
  const [novoNome, setNovoNome] = React.useState("");
  const [tentativa, setTentativa] = React.useState(0);

  const url = `/users/groups/${encodeURIComponent(grupo)}/permissions`;

  React.useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErro(null);
    (async () => {
      try {
        const { data } = await api.get(url);
        if (!vivo) return;
        const d = data?.data as { descricao: string; secoes: Secao[]; telas: Tela[] };
        setDescricao(d.descricao);
        setSecoes(d.secoes ?? []);
        setTelas(d.telas ?? []);
        setOriginal(JSON.stringify(d.telas ?? []));
      } catch (e) {
        if (vivo) setErro(msgErro(e, "Não foi possível carregar as permissões."));
      } finally {
        if (vivo) setCarregando(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [url, tentativa]);

  const sujo = !carregando && !erro && JSON.stringify(telas) !== original;

  const mexer = (alvo: (t: Tela) => boolean, col: Coluna, valor: boolean) =>
    setTelas((ts) =>
      ts.map((t) => {
        if (!alvo(t)) return t;
        if (col === "ver") {
          /* Tela escondida nega tudo. */
          return valor
            ? { ...t, ver: true }
            : { ...t, ver: false, incluir: false, modificar: false, excluir: false };
        }
        return t.ver ? { ...t, [col]: valor } : t;
      }),
    );

  const salvar = async () => {
    setErro(null);
    setSalvando(true);
    try {
      await api.put(url, {
        telas: telas.map(({ chave, ver, incluir, modificar, excluir }) => ({
          chave,
          ver,
          incluir,
          modificar,
          excluir,
        })),
      });
      setOriginal(JSON.stringify(telas));
      setOk("Permissões salvas.");
      window.setTimeout(() => setOk(null), 2600);
    } catch (e) {
      setErro(msgErro(e, "Não foi possível salvar as permissões."));
    } finally {
      setSalvando(false);
    }
  };

  const renomear = async () => {
    const d = novoNome.trim();
    if (!d) return;
    setErro(null);
    try {
      await api.put(`/users/groups/${encodeURIComponent(grupo)}`, { descricao: d });
      setDescricao(d);
      setRenomeando(false);
      await onRenomeado();
    } catch (e) {
      setErro(msgErro(e, "Não foi possível renomear."));
    }
  };

  if (carregando) {
    return (
      <div className="space-y-1.5 p-5">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-7 animate-pulse rounded bg-white/[0.04]" />
        ))}
      </div>
    );
  }

  if (erro && telas.length === 0) {
    return (
      <div className="space-y-2 p-5 text-[12.5px]">
        <p className="flex items-start gap-1.5 text-risk">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {erro}
        </p>
        <button
          type="button"
          onClick={() => setTentativa((n) => n + 1)}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/15 px-3 transition hover:bg-white/[0.06]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Tentar de novo
        </button>
      </div>
    );
  }

  const gruposDeTelas = secoes
    .map((s) => ({ secao: s, itens: telas.filter((t) => t.secao === s.id) }))
    .filter((x) => x.itens.length > 0);

  return (
    <>
      <div className="flex items-center gap-2 border-b border-hair px-5 py-2.5">
        {renomeando ? (
          <>
            <input
              value={novoNome}
              maxLength={20}
              autoFocus
              onChange={(e) => setNovoNome(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && renomear()}
              className="h-8 w-52 rounded-md border border-white/12 bg-white/[0.03] px-3 text-[13px] outline-none focus:border-iris/60"
            />
            <button
              type="button"
              onClick={renomear}
              disabled={!novoNome.trim()}
              className="h-8 rounded-md border border-white/15 px-3 text-[12.5px] transition hover:bg-white/[0.06] disabled:opacity-40"
            >
              Renomear
            </button>
            <button
              type="button"
              onClick={() => setRenomeando(false)}
              className="h-8 rounded-md px-2 text-[12.5px] text-muted-foreground transition hover:text-foreground"
            >
              Cancelar
            </button>
          </>
        ) : (
          <>
            <span className="text-[14px] font-semibold">{descricao}</span>
            <span className="font-mono text-[11px] text-muted-foreground">{grupo}</span>
            <button
              type="button"
              onClick={() => {
                setNovoNome(descricao);
                setRenomeando(true);
              }}
              aria-label="Renomear grupo"
              className="rounded p-1 text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden />
            </button>
          </>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-[12.5px]">
          <thead className="sticky top-0 z-10 bg-[oklch(0.16_0.02_220)]">
            <tr className="text-[10px] uppercase tracking-wider text-muted-foreground/70">
              <th className="px-5 py-1.5 text-left font-medium">Tela</th>
              {COLUNAS.map(([c, rotulo]) => (
                <th key={c} className="w-16 py-1.5 text-center font-medium">
                  {rotulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {gruposDeTelas.map(({ secao, itens }) => (
              <React.Fragment key={secao.id}>
                <tr className="bg-white/[0.07]">
                  <td className="px-5 py-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-foreground">
                    {secao.label}
                  </td>
                  {COLUNAS.map(([c, rotulo]) => {
                    const base = c === "ver" ? itens : itens.filter((t) => t.ver);
                    const todas = base.length > 0 && base.every((t) => t[c]);
                    const algumas = base.some((t) => t[c]);
                    return (
                      <td key={c} className="text-center">
                        <Check
                          label={`${rotulo} — toda a seção ${secao.label}`}
                          checked={todas}
                          indeterminate={algumas && !todas}
                          disabled={base.length === 0}
                          onChange={(v) => mexer((t) => t.secao === secao.id, c, v)}
                        />
                      </td>
                    );
                  })}
                </tr>
                {secao.id === "financeiro" && (
                  <tr className="border-t border-hair/50">
                    <td
                      colSpan={COLUNAS.length + 1}
                      className="py-1.5 pl-9 pr-3 text-[12px] text-amber-300"
                    >
                      O Financeiro abre só para o administrador, que não é limitado por grupo: estas
                      marcações não mudam o acesso.
                    </td>
                  </tr>
                )}
                {itens.map((t) => (
                  <tr key={t.chave} className="border-t border-hair/50">
                    <td className="py-1.5 pl-9 pr-3">{t.label}</td>
                    {COLUNAS.map(([c, rotulo]) => (
                      <td key={c} className="text-center">
                        <Check
                          label={`${rotulo} — ${t.label}`}
                          checked={t[c]}
                          disabled={c !== "ver" && !t.ver}
                          onChange={(v) => mexer((x) => x.chave === t.chave, c, v)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center gap-3 border-t border-white/10 bg-[oklch(0.16_0.02_220)] px-5 py-3">
        {erro && (
          <span className="flex items-center gap-1.5 text-[12px] text-risk">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> {erro}
          </span>
        )}
        {ok && <span className="text-[12px] text-iris">{ok}</span>}
        {sujo && !ok && <span className="text-[12px] text-attention">Alterações não salvas.</span>}
        <button
          type="button"
          onClick={salvar}
          disabled={salvando || !sujo}
          className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-md bg-iris px-5 text-[14px] font-semibold text-background transition hover:brightness-110 disabled:opacity-40"
        >
          <Save className="h-4 w-4" aria-hidden />
          {salvando ? "Salvando…" : "Salvar permissões"}
        </button>
      </div>
    </>
  );
}

/* O ícone da janela vive no MdiHost; aqui só o que a tela usa. */
export const iconeUsuarios = UserCog;
