/**
 * PARÂMETROS — a janela, em modo GESTÃO.
 *
 * ── A decisão (Hamilton, 2026-08-30) ──────────────────────────────────────
 * *"Gestão, como no V1"*: lista de usuários à esquerda, ficha à direita. As
 * preferências são de cada pessoa (ordenação do pedido, frete padrão, casas
 * decimais), mas quem as configura é o gestor — foi assim que a equipe
 * aprendeu, e trocar o fluxo custaria retreinamento sem ganho.
 *
 * ── O que a lista mostra além do nome ─────────────────────────────────────
 * Um marcador de "configurado". Sem ele, a tela não distingue quem escolheu
 * os padrões de quem nunca abriu a tela — e a diferença importa: o segundo
 * está rodando com o que o sistema chutou.
 */
import * as React from "react";
import { SlidersHorizontal, Save, AlertTriangle, Check } from "lucide-react";
import { useCadastro, FormRenderer, FichaHeader } from "@/components/form/FormKit";
import { parametrosForm, type ParametrosForm } from "@/lib/forms/ParametrosForm";
import { normalizarErro, testarEmailDoUsuario } from "@/lib/pedido/api";
import { emailLigado, useAuthStore } from "@/stores/useAuthStore";
import { PDF_SERVIDOR_LIGADO } from "@/lib/pedido/documento";

type UsuarioLinha = { id: number; nome: string; configurado: boolean };

export function ParametrosWindow() {
  const cad = useCadastro(parametrosForm as ParametrosForm);
  const [usuarios, setUsuarios] = React.useState<UsuarioLinha[]>([]);
  const [alvo, setAlvo] = React.useState<number | null>(null);
  const [carregando, setCarregando] = React.useState(true);
  const [erro, setErro] = React.useState<string | null>(null);
  const [ok, setOk] = React.useState(false);
  const meuId = useAuthStore((st) => st.user?.id);
  const comEmail = useAuthStore((st) => emailLigado(st.user));
  /* F10e-4: «Testar» a conexão do e-mail de envio (usa a configuração GRAVADA do usuário logado; não envia mensagem) */
  const [testando, setTestando] = React.useState(false);
  const [teste, setTeste] = React.useState<{ ok: boolean; texto: string } | null>(null);
  const testar = async () => {
    setTestando(true);
    setTeste(null);
    try {
      const r = await testarEmailDoUsuario();
      setTeste(
        r.ok
          ? {
              ok: r.autenticou === true,
              texto: r.simulado
                ? "Ambiente de teste: a conexão foi apenas simulada."
                : r.autenticou === true
                  ? "A conexão com o servidor de e-mail funcionou: o endereço e a senha foram aceitos."
                  : (r.texto ??
                    "A conexão funcionou, mas a senha NÃO foi conferida (o servidor não pediu autenticação)."),
            }
          : {
              ok: false,
              texto: r.texto ?? "Não foi possível conectar ao servidor de e-mail.",
            },
      );
    } catch (e) {
      setTeste({ ok: false, texto: normalizarErro(e).mensagem });
    } finally {
      setTestando(false);
    }
  };
  const firstFieldRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const lista = await parametrosForm.listarUsuarios();
        if (!vivo) return;
        setUsuarios(lista);
      } catch {
        if (vivo) {
          setErro("Só a gerência vê os parâmetros da equipe. Se você é vendedor, peça ao gestor.");
        }
      } finally {
        if (vivo) setCarregando(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  const escolher = async (u: UsuarioLinha) => {
    setErro(null);
    setOk(false);
    setAlvo(u.id);
    try {
      cad.open(await parametrosForm.carregarDe(u.id));
    } catch {
      setErro("Não foi possível carregar os parâmetros deste usuário.");
    }
  };

  const salvar = async () => {
    setErro(null);
    setOk(false);
    try {
      await cad.salvar();
      setOk(true);
      window.setTimeout(() => setOk(false), 2600);
      /* O marcador de "configurado" muda depois do primeiro save — sem isto,
         a lista continuaria dizendo que a pessoa nunca configurou. */
      setUsuarios((us) => us.map((u) => (u.id === alvo ? { ...u, configurado: true } : u)));
    } catch {
      setErro("Não foi possível salvar.");
    }
  };

  const escolhido = usuarios.find((u) => u.id === alvo);
  const temSenha = cad.draft.temSenha === "true";

  return (
    <div className="flex h-full">
      {/* A lista — nomes e quem já configurou. */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-hair">
        <div className="border-b border-hair px-4 py-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
            <h3 className="text-[13px] font-semibold">Usuários</h3>
          </div>
          <p className="mt-0.5 text-[12px] text-muted-foreground">Escolha quem configurar.</p>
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
                key={u.id}
                type="button"
                onClick={() => escolher(u)}
                className={`flex w-full items-center gap-2 px-4 py-1.5 text-left text-[12.5px] transition ${
                  u.id === alvo
                    ? "bg-iris/10 font-medium text-iris"
                    : "text-foreground/80 hover:bg-white/[0.05]"
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{u.nome}</span>
                {u.configurado && (
                  <Check className="h-3 w-3 shrink-0 text-iris/70" aria-label="configurado" />
                )}
              </button>
            ))
          )}
        </div>
      </aside>

      {/* A ficha do escolhido. */}
      <div className="flex min-w-0 flex-1 flex-col">
        {alvo === null ? (
          <div className="flex flex-1 items-center justify-center p-8 text-center text-[13px] text-muted-foreground">
            {erro ? (
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-attention" aria-hidden />
                {erro}
              </span>
            ) : (
              "Escolha um usuário na lista para ver e ajustar os parâmetros dele."
            )}
          </div>
        ) : (
          <>
            <FichaHeader
              icon={SlidersHorizontal}
              eyebrow="Utilitários · Parâmetros"
              title={escolhido?.nome ?? "Usuário"}
              subtitle={
                escolhido?.configurado
                  ? "Preferências configuradas"
                  : "Ainda usando os padrões do sistema"
              }
              dirty={cad.dirty}
            />

            <div className="min-h-0 flex-1 overflow-auto">
              <FormRenderer
                form={parametrosForm}
                cad={cad}
                onSubmit={salvar}
                firstFieldRef={firstFieldRef}
              />
            </div>

            <div className="flex items-center gap-3 border-t border-white/10 bg-[oklch(0.16_0.02_220)] px-5 py-3">
              {/* O estado da senha, dito em palavras: o campo está sempre
                  vazio porque o valor não trafega, e sem esta linha alguém
                  concluiria que a senha foi perdida. */}
              <span className="text-[12px] text-muted-foreground">
                {temSenha
                  ? "Senha de e-mail configurada — em branco mantém a atual."
                  : "Nenhuma senha de e-mail configurada."}
              </span>
              {PDF_SERVIDOR_LIGADO && (
                <button
                  type="button"
                  onClick={() => void testar()}
                  disabled={testando || cad.dirty || String(alvo) !== String(meuId)}
                  title={
                    String(alvo) !== String(meuId)
                      ? "O teste usa o e-mail de envio do usuário logado."
                      : cad.dirty
                        ? "Salve antes de testar: o teste usa a configuração gravada."
                        : "Conecta ao servidor de e-mail e confere a senha; não envia mensagem."
                  }
                  className="inline-flex min-h-9 items-center rounded-md border border-white/20 px-3 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-40"
                  data-testid="par-testar-email"
                  hidden={!comEmail}
                >
                  {testando ? "Testando…" : "Testar"}
                </button>
              )}
              {PDF_SERVIDOR_LIGADO && teste && (
                <span
                  role="status"
                  data-testid="par-testar-resultado"
                  className={`text-[12.5px] ${teste.ok ? "text-iris" : "text-risk"}`}
                >
                  {teste.texto}
                </span>
              )}
              {erro && (
                <span className="flex items-center gap-1.5 text-[12.5px] text-risk">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> {erro}
                </span>
              )}
              {ok && <span className="text-[12.5px] text-iris">Parâmetros salvos.</span>}
              <button
                type="button"
                onClick={salvar}
                disabled={cad.saving || !cad.dirty}
                className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-md bg-iris px-5 text-[14px] font-semibold text-background transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Save className="h-4 w-4" aria-hidden />
                {cad.saving ? "Salvando…" : "Salvar"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
