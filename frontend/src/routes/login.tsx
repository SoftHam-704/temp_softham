import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Lock, Eye, EyeOff, ShieldCheck, AlertTriangle, Loader2 } from "lucide-react";
import gsap from "gsap";
import { maskCNPJ, isValidCNPJ, onlyDigits } from "@/lib/br-format";
import { api, LOGOUT_REASON_KEY } from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";
import markUrl from "@/assets/softham-mark.webp";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Acesso restrito — RepOne" },
      {
        name: "description",
        content:
          "Autenticação de representantes RepOne · by SoftHam. Conexão criptografada SSL ativa.",
      },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: LoginPage,
});

type Errors = Partial<Record<"cnpj" | "nome" | "sobrenome" | "senha", string>>;

const INTRO_SEEN_KEY = "repone.login.introSeen";
const CRED_KEY = "repone.login.credenciais";
const TAGLINE = "Tecnologia que une pessoas";

/** Logo hero — tratamento da página Sobre: glow de brasa contido, float e anéis orbitais. */
function LogoMark() {
  return (
    <div className="relative mx-auto mb-7 grid h-36 w-36 place-items-center">
      <span
        aria-hidden
        className="anim-lg-spin-slow absolute inset-0 rounded-full border border-dashed border-white/15"
      />
      <span
        aria-hidden
        className="anim-lg-spin-rev absolute inset-[12%] rounded-full border border-sh-red/40"
      />
      <img
        src={markUrl}
        alt="SoftHam"
        width={104}
        height={104}
        className="anim-lg-float relative z-[1] h-[72%] w-[72%] rounded-full"
        style={{
          filter:
            "drop-shadow(0 0 34px oklch(0.55 0.12 27 / 0.3)) drop-shadow(0 0 80px oklch(0.5 0.02 260 / 0.22))",
        }}
      />
    </div>
  );
}

/**
 * Aurora do palco: nuvens que DERIVAM SOZINHAS (curvas de Lissajous em
 * frequências distintas) e reagem à passagem do mouse (atração com lerp).
 * Sem WebGL — 3 radial-gradients dirigidos por CSS vars num único rAF.
 *
 * GRAFITE VIVO (2026-08-04): as nuvens eram VERMELHO saturado em área
 * cheia — liam ALARME/perigo, não marca (reprovado em teste com usuários).
 * Nova composição: whisper IRIS (a IA que recebe) + brasa da marca bem
 * contida + luz grafite. Vermelho volta a ser assinatura, nunca ambiente.
 */
function Aurora() {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const setVars = (vals: Record<string, string>) => {
      for (const [k, v] of Object.entries(vals)) el.style.setProperty(k, v);
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setVars({
        "--ax": "62%",
        "--ay": "22%",
        "--bx": "28%",
        "--by": "40%",
        "--cx": "50%",
        "--cy": "80%",
      });
      return;
    }

    let tx = window.innerWidth / 2;
    let ty = window.innerHeight * 0.35;
    let mx = tx,
      my = ty;
    let raf = 0;
    const t0 = performance.now();

    const onMove = (e: PointerEvent) => {
      tx = e.clientX;
      ty = e.clientY;
    };

    const tick = (now: number) => {
      const t = (now - t0) / 1000;
      const w = window.innerWidth;
      const h = window.innerHeight;
      mx += (tx - mx) * 0.06;
      my += (ty - my) * 0.06;
      const px = mx - w * 0.5; // desvio do cursor em relação ao centro
      const py = my - h * 0.5;

      // deriva autônoma + atração ao cursor (pesos diferentes = paralaxe)
      const ax = w * 0.62 + Math.sin(t * 0.21) * w * 0.18 + px * 0.22;
      const ay = h * 0.24 + Math.cos(t * 0.17) * h * 0.14 + py * 0.16;
      const bx = w * 0.28 + Math.cos(t * 0.13 + 2) * w * 0.2 + px * 0.12;
      const by = h * 0.42 + Math.sin(t * 0.19 + 1) * h * 0.16 + py * 0.1;
      const cx = w * 0.5 + Math.sin(t * 0.09 + 4) * w * 0.24 + px * 0.06;
      const cy = h * 0.78 + Math.cos(t * 0.11 + 3) * h * 0.1 + py * 0.05;

      setVars({
        "--ax": `${ax}px`,
        "--ay": `${ay}px`,
        "--bx": `${bx}px`,
        "--by": `${by}px`,
        "--cx": `${cx}px`,
        "--cy": `${cy}px`,
      });
      raf = requestAnimationFrame(tick);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none fixed inset-0 z-0"
      style={{
        background: [
          "radial-gradient(60vw 46vh at var(--ax, 62%) var(--ay, 22%), oklch(0.42 0.07 155 / 0.3), transparent 66%)",
          "radial-gradient(48vw 40vh at var(--bx, 28%) var(--by, 40%), oklch(0.35 0.09 27 / 0.24), transparent 66%)",
          "radial-gradient(44vw 32vh at var(--cx, 50%) var(--cy, 80%), oklch(0.3 0.015 260 / 0.42), transparent 62%)",
        ].join(", "),
        filter: "blur(28px)",
      }}
    />
  );
}

function LoginPage() {
  const authLogin = useAuthStore((s) => s.login);
  const [cnpj, setCnpj] = React.useState("");
  const [nome, setNome] = React.useState("");
  const [sobrenome, setSobrenome] = React.useState("");
  const [senha, setSenha] = React.useState(""); // senha NUNCA é lembrada — sempre exigida
  const [remember, setRemember] = React.useState(false);
  const [showPwd, setShowPwd] = React.useState(false);
  const [errors, setErrors] = React.useState<Errors>({});
  const [submitting, setSubmitting] = React.useState(false);
  const [banner, setBanner] = React.useState<string | null>(null);
  // 409 SESSION_LIMIT_REACHED → a DECISÃO é do REP (paridade V1), nunca automática.
  const [sessionLimit, setSessionLimit] = React.useState<{ open: boolean; limit?: number }>({
    open: false,
  });

  // Motivo de queda da sessão anterior (kick remoto / expiração) — gravado pelo interceptor.
  React.useEffect(() => {
    const reason = sessionStorage.getItem(LOGOUT_REASON_KEY);
    if (reason) {
      sessionStorage.removeItem(LOGOUT_REASON_KEY);
      setBanner(reason);
    }
  }, []);

  // null = ainda não decidido (SSR/1º frame); true = cerimônia completa; false = direto ao card.
  const [intro, setIntro] = React.useState<boolean | null>(null);

  const stageRef = React.useRef<HTMLDivElement>(null);
  const revealRef = React.useRef<HTMLDivElement>(null);
  const leftRef = React.useRef<HTMLSpanElement>(null);
  const rightRef = React.useRef<HTMLSpanElement>(null);
  const skipRef = React.useRef<HTMLButtonElement>(null);
  const tlRef = React.useRef<gsap.core.Timeline | null>(null);

  React.useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const seen = window.localStorage.getItem(INTRO_SEEN_KEY) === "1";
    const forced = new URLSearchParams(window.location.search).has("intro");
    setIntro(forced || (!reduced && !seen));

    // Credenciais lembradas (CNPJ e nome — a senha fica de fora, sempre).
    try {
      const saved = window.localStorage.getItem(CRED_KEY);
      if (saved) {
        const c = JSON.parse(saved) as { cnpj?: string; nome?: string; sobrenome?: string };
        if (c.cnpj) setCnpj(maskCNPJ(c.cnpj));
        if (c.nome) setNome(c.nome);
        if (c.sobrenome) setSobrenome(c.sobrenome);
        setRemember(true);
      }
    } catch {
      window.localStorage.removeItem(CRED_KEY);
    }
  }, []);

  // Cerimônia AUTOMÁTICA: o nome respira no escuro, espera, e se abre sozinho.
  React.useEffect(() => {
    if (!intro || !stageRef.current) return;

    const chars = stageRef.current.querySelectorAll<HTMLElement>(".lg-tag-ch");
    const corners = stageRef.current.querySelectorAll<HTMLElement>(".lg-corner");

    const tl = gsap.timeline({
      onComplete: () => {
        window.localStorage.setItem(INTRO_SEEN_KEY, "1");
        document.getElementById("lg-cnpj")?.focus({ preventScroll: true });
      },
    });
    tlRef.current = tl;

    tl.fromTo(
      [leftRef.current, rightRef.current],
      { opacity: 0, y: 24, filter: "blur(8px)" },
      { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.9, ease: "power3.out", stagger: 0.12 },
      0.35,
    )
      // o nome reina soberano por ~1.7s antes da transição começar (pedido: 1.5–2s)
      // as palavras NÃO saem da tela: param espiando nas bordas, apagadas (como a referência)
      .to(leftRef.current, { x: "-39vw", opacity: 0.4, duration: 1.4, ease: "power3.inOut" }, 2.9)
      .to(rightRef.current, { x: "39vw", opacity: 0.4, duration: 1.4, ease: "power3.inOut" }, 2.9)
      .fromTo(
        revealRef.current,
        { scale: 0.88, opacity: 0, filter: "blur(14px)" },
        {
          scale: 1,
          opacity: 1,
          filter: "blur(0px)",
          duration: 1.05,
          ease: "power3.out",
          onStart: () => {
            if (revealRef.current) revealRef.current.style.pointerEvents = "auto";
          },
        },
        3.3,
      )
      .fromTo(
        corners,
        { opacity: 0, scale: 0.6 },
        { opacity: 1, scale: 1, duration: 0.4, ease: "back.out(2)", stagger: 0.05 },
        3.95,
      )
      .fromTo(
        chars,
        { opacity: 0, filter: "blur(8px)" },
        { opacity: 1, filter: "blur(0px)", duration: 0.35, ease: "power2.out", stagger: 0.015 },
        4.1,
      )
      .to(skipRef.current, { opacity: 0, duration: 0.3, ease: "power1.out" }, 3.95);

    // Enter/Esc/clique no "pular" saltam direto pro estado final.
    const skip = () => {
      if (tl.progress() < 1) tl.progress(1);
    };
    const onKey = (e: KeyboardEvent) => {
      if (tl.progress() >= 1) return;
      if (e.key === "Enter" || e.key === "Escape") {
        e.preventDefault();
        skip();
      }
    };
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("keydown", onKey);
      tl.kill();
      tlRef.current = null;
    };
  }, [intro]);

  function skipIntro() {
    const tl = tlRef.current;
    if (tl && tl.progress() < 1) tl.progress(1);
  }

  function replayIntro() {
    window.localStorage.removeItem(INTRO_SEEN_KEY);
    window.location.href = "/login?intro";
  }

  function validate(): Errors {
    const e: Errors = {};
    if (!cnpj.trim()) e.cnpj = "Informe o CNPJ da empresa.";
    // Em DEV/laboratório NÃO exigimos o dígito verificador do CNPJ — Hamilton testa
    // com VARIAÇÕES do CNPJ original (o porteiro dev roteia por lookup, não por
    // validação de formato). Produção segue rígida (só valida quando NÃO é dev).
    else if (!import.meta.env.DEV && !isValidCNPJ(cnpj))
      e.cnpj = "CNPJ inválido — confira os dígitos.";
    if (!nome.trim()) e.nome = "Informe o primeiro nome.";
    if (!sobrenome.trim()) e.sobrenome = "Informe o sobrenome.";
    if (!senha) e.senha = "Informe a senha.";
    return e;
  }

  function focusFirst(errs: Errors) {
    const order: (keyof Errors)[] = ["cnpj", "nome", "sobrenome", "senha"];
    const map = { cnpj: "lg-cnpj", nome: "lg-nome", sobrenome: "lg-sob", senha: "lg-pwd" };
    const first = order.find((k) => errs[k]);
    if (!first) return;
    setTimeout(() => {
      const el = document.getElementById(map[first]);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        (el as HTMLElement).focus({ preventScroll: true });
      }
    }, 30);
  }

  async function doLogin(forceLogin: boolean) {
    const { data } = await api.post("/auth/login", {
      cnpj: onlyDigits(cnpj),
      nome,
      sobrenome,
      password: senha,
      forceLogin,
    });
    if (remember) {
      window.localStorage.setItem(
        CRED_KEY,
        JSON.stringify({ cnpj: onlyDigits(cnpj), nome, sobrenome }),
      );
    } else {
      window.localStorage.removeItem(CRED_KEY);
    }
    authLogin({ user: data.user, token: data.token, tenantConfig: data.tenantConfig });
    /* Navegação COMPLETA, não a do roteador: nada que ficou na memória da sessão anterior (cache de consultas,
       catálogos, preferências, a casca da IRIS) pode aparecer para a empresa que acabou de entrar. */
    window.location.assign("/");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      setBanner("Revise os campos destacados antes de continuar.");
      focusFirst(errs);
      return;
    }
    setBanner(null);
    setSubmitting(true);
    try {
      await doLogin(false);
    } catch (err) {
      const resp = (
        err as {
          response?: {
            status?: number;
            /* `message` é o campo que a API realmente manda (o `error` ficou
               por compatibilidade com respostas antigas do V1). */
            data?: {
              code?: string;
              message?: string;
              error?: string;
              limit?: number;
            };
          };
        }
      )?.response;
      const status = resp?.status;
      const code = resp?.data?.code;
      if (status === 409 && code === "SESSION_LIMIT_REACHED") {
        // Limite de sessões — pergunta ao REP antes de derrubar as outras (V1-parity).
        setSessionLimit({ open: true, limit: resp?.data?.limit as number | undefined });
      } else {
        /* 🔴 A TELA ACUSAVA A SENHA QUANDO O PROBLEMA ERA OUTRO (14/09/2026).
           Lia `resp.data.error`; a API devolve `message` (auth.controller.ts
           manda `{code, message}` em TODOS os casos). O campo nunca existia,
           o `||` caía no texto genérico, e QUALQUER falha virava "senha
           incorreta" — inclusive empresa bloqueada, sessão revogada e erro
           interno.

           Medido na pele: o limite de sessões estourou (409 com corpo
           `legacyCode`, que não casa com o `if` acima) e Hamilton leu que
           tinha errado a senha — com a senha certa. Ele passou a duvidar da
           credencial em vez de ver a causa, que a resposta declarava.

           É a forma do dia inteiro: a informação certa existia e a tela
           mostrou outra. Aqui o remédio é ler o campo que a API manda e
           nomear cada caso que tem nome próprio. */
        const data = resp?.data;
        const daApi = data?.message || data?.error;
        const porCodigo: Record<string, string> = {
          COMPANY_BLOCKED:
            "O acesso desta empresa está temporariamente bloqueado. Fale com o suporte.",
          INVALID_BODY: "Preencha CNPJ, nome, sobrenome e senha.",
          INTERNAL_ERROR:
            "O sistema não respondeu. Tente de novo em instantes — não é a sua senha.",
        };
        setBanner(
          (code && porCodigo[code]) ||
            daApi ||
            (status === 401
              ? "CNPJ, nome, sobrenome ou senha incorretos."
              : "Não foi possível entrar agora. Tente de novo em instantes."),
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  const card = (
    <section
      aria-labelledby="lg-title"
      className="relative overflow-hidden rounded-lg border border-white/10 bg-[oklch(0.175_0.006_260)] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.7)]"
    >
      {/* faixa da marca no topo — assinatura hairline, nunca área */}
      <div className="h-[3px] w-full bg-sh-red" aria-hidden />

      <header className="flex items-center justify-between border-b border-white/10 px-6 py-4">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-foreground/60" aria-hidden />
          <h1
            id="lg-title"
            className="text-[13px] font-semibold uppercase tracking-[0.14em] text-foreground"
          >
            Acesso restrito
          </h1>
        </div>
        <span className="font-mono text-[11px] uppercase tracking-widest text-foreground/50">
          RepOne · by SoftHam
        </span>
      </header>

      <form onSubmit={handleSubmit} noValidate className="space-y-5 px-6 py-6">
        {banner && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-risk/50 bg-risk/10 px-3 py-2.5 text-[13px] text-foreground"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-risk" aria-hidden />
            <span>{banner}</span>
          </div>
        )}

        <Field id="lg-cnpj" label="CNPJ da empresa" error={errors.cnpj}>
          <input
            id="lg-cnpj"
            value={cnpj}
            onChange={(e) => {
              setCnpj(maskCNPJ(e.target.value));
              if (errors.cnpj) setErrors((s) => ({ ...s, cnpj: undefined }));
            }}
            inputMode="numeric"
            autoComplete="organization"
            placeholder="00.000.000/0000-00"
            aria-invalid={!!errors.cnpj}
            className={inputCls(!!errors.cnpj)}
          />
        </Field>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field id="lg-nome" label="Nome" error={errors.nome}>
            <input
              id="lg-nome"
              value={nome}
              onChange={(e) => {
                setNome(e.target.value);
                if (errors.nome) setErrors((s) => ({ ...s, nome: undefined }));
              }}
              autoComplete="given-name"
              aria-invalid={!!errors.nome}
              className={inputCls(!!errors.nome)}
            />
          </Field>
          <Field id="lg-sob" label="Sobrenome" error={errors.sobrenome}>
            <input
              id="lg-sob"
              value={sobrenome}
              onChange={(e) => {
                setSobrenome(e.target.value);
                if (errors.sobrenome) setErrors((s) => ({ ...s, sobrenome: undefined }));
              }}
              autoComplete="family-name"
              aria-invalid={!!errors.sobrenome}
              className={inputCls(!!errors.sobrenome)}
            />
          </Field>
        </div>

        <Field id="lg-pwd" label="Senha" error={errors.senha}>
          <div className="relative">
            <input
              id="lg-pwd"
              type={showPwd ? "text" : "password"}
              value={senha}
              onChange={(e) => {
                setSenha(e.target.value);
                if (errors.senha) setErrors((s) => ({ ...s, senha: undefined }));
              }}
              autoComplete="current-password"
              aria-invalid={!!errors.senha}
              className={`${inputCls(!!errors.senha)} pr-14`}
            />
            <button
              type="button"
              onClick={() => setShowPwd((v) => !v)}
              aria-label={showPwd ? "Ocultar senha" : "Mostrar senha"}
              aria-pressed={showPwd}
              className="absolute right-2 top-1/2 inline-flex h-9 -translate-y-1/2 items-center gap-1 rounded px-2 text-[12px] font-semibold uppercase tracking-wider text-foreground/70 transition hover:bg-white/[0.06] hover:text-foreground focus:outline-none focus:ring-2 focus:ring-iris/60"
            >
              {showPwd ? (
                <EyeOff className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <Eye className="h-3.5 w-3.5" aria-hidden />
              )}
              {showPwd ? "esconder" : "ver"}
            </button>
          </div>
        </Field>

        <label className="flex cursor-pointer select-none items-center gap-2.5 text-[12.5px] font-medium text-foreground/70">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4 cursor-pointer accent-iris"
          />
          Lembrar CNPJ e nome neste computador
          <span className="ml-auto font-mono text-[10px] uppercase tracking-wider text-foreground/40">
            senha sempre exigida
          </span>
        </label>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-md bg-iris px-5 text-[14px] font-bold uppercase tracking-[0.18em] text-background transition hover:bg-iris-bright focus:outline-none focus:ring-2 focus:ring-iris/60 focus:ring-offset-2 focus:ring-offset-[oklch(0.175_0.006_260)] disabled:cursor-not-allowed disabled:opacity-70"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Autenticando…
            </>
          ) : (
            "Autenticar acesso"
          )}
        </button>
      </form>
    </section>
  );

  async function confirmarForceLogin() {
    setSessionLimit({ open: false });
    setSubmitting(true);
    try {
      await doLogin(true);
    } catch {
      setBanner("Não foi possível encerrar as sessões anteriores. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  }

  const sessionLimitModal = sessionLimit.open ? (
    <div className="fixed inset-0 z-[700] flex items-center justify-center bg-[oklch(0.08_0.005_260/0.66)] p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-lg border border-white/15 bg-[oklch(0.19_0.006_260)] p-5 shadow-2xl">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-attention" aria-hidden />
          <h3 className="text-[15px] font-semibold">Limite de sessões atingido</h3>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-foreground/70">
          Este usuário já está conectado em {sessionLimit.limit ?? 2} dispositivos. Para entrar
          aqui, as sessões anteriores serão encerradas.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setSessionLimit({ open: false })}
            className="inline-flex min-h-10 cursor-pointer items-center rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] font-semibold text-foreground hover:bg-white/[0.08]"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={confirmarForceLogin}
            className="inline-flex min-h-10 cursor-pointer items-center rounded-md bg-sh-red px-3 text-[13px] font-semibold text-white hover:brightness-110"
          >
            Deslogar todas e entrar aqui
          </button>
        </div>
      </div>
    </div>
  ) : null;

  const footer = (
    <footer className="mt-6 flex flex-col items-center gap-1.5 text-center">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-foreground/45">
        © SoftHam · RepOne — gestão comercial para representantes
      </p>
      <p className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-foreground/45">
        <ShieldCheck className="h-3 w-3 text-iris/80" aria-hidden />
        Conexão criptografada SSL ativa
      </p>
      {intro === false && (
        <button
          type="button"
          onClick={replayIntro}
          className="mt-1 cursor-pointer font-mono text-[10px] uppercase tracking-[0.14em] text-foreground/30 underline-offset-2 transition hover:text-foreground/60 hover:underline"
        >
          rever apresentação
        </button>
      )}
    </footer>
  );

  // 1º frame / SSR: só o fundo, sem flash de layout.
  if (intro === null) {
    return <main className="min-h-dvh bg-[oklch(0.13_0.005_260)]" />;
  }

  // Caminho rápido: reduced-motion ou usuário que já viu a cerimônia.
  if (!intro) {
    return (
      <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[oklch(0.13_0.005_260)] px-4 py-10 text-foreground">
        <Aurora />
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[2] cine-vignette" />
        <div aria-hidden className="pointer-events-none absolute -inset-[60px] z-[2] cine-grain" />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-6 z-[1] hidden border border-white/[0.04] md:block"
        />
        <div className="anim-lg-rise relative z-10 w-full max-w-md">
          <LogoMark />
          {card}
          {footer}
        </div>
        {sessionLimitModal}
      </main>
    );
  }

  // Cerimônia automática: o nome abre sozinho após o delay — sem scroll.
  return (
    <main className="relative bg-[oklch(0.13_0.005_260)] text-foreground">
      <Aurora />
      <div
        ref={stageRef}
        className="relative flex h-dvh items-center justify-center overflow-hidden px-4"
      >
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[2] cine-vignette" />
        <div aria-hidden className="pointer-events-none absolute -inset-[60px] z-[2] cine-grain" />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-6 z-[1] hidden border border-white/[0.04] md:block"
        />

        {/* Camada de revelação: logo + card + tagline (surge por trás do nome) */}
        <div
          ref={revealRef}
          className="pointer-events-none relative z-10 w-full max-w-md opacity-0 will-change-transform"
        >
          {/* cantoneiras da moldura — hairline neutra; a marca mora na faixa do card */}
          <span
            aria-hidden
            className="lg-corner absolute -left-4 -top-4 h-5 w-5 border-l-2 border-t-2 border-white/25"
          />
          <span
            aria-hidden
            className="lg-corner absolute -right-4 -top-4 h-5 w-5 border-r-2 border-t-2 border-white/25"
          />
          <span
            aria-hidden
            className="lg-corner absolute -bottom-4 -left-4 h-5 w-5 border-b-2 border-l-2 border-white/25"
          />
          <span
            aria-hidden
            className="lg-corner absolute -bottom-4 -right-4 h-5 w-5 border-b-2 border-r-2 border-white/25"
          />

          <LogoMark />
          {card}

          <p
            aria-label={TAGLINE}
            className="mt-5 text-center font-mono text-[11px] uppercase tracking-[0.22em] text-foreground/55"
          >
            {TAGLINE.split("").map((ch, i) => (
              <span key={i} aria-hidden className="lg-tag-ch inline-block opacity-0">
                {ch === " " ? " " : ch}
              </span>
            ))}
          </p>
          {footer}
        </div>

        {/* Nome gigante que se abre ao meio — sans + serif itálica, nas cores do logotipo
            (preto/branco/vermelho — sem azul) */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-20 flex select-none items-center justify-center"
        >
          <div className="flex items-baseline gap-[0.24em] text-[12.5vw]">
            <span
              ref={leftRef}
              className="font-sans leading-none tracking-[-0.04em] opacity-0 will-change-transform"
              style={{
                backgroundImage: "linear-gradient(115deg, #ffffff 40%, oklch(0.72 0 0))",
                WebkitBackgroundClip: "text",
                backgroundClip: "text",
                color: "transparent",
              }}
            >
              SoftHam
            </span>
            <span
              ref={rightRef}
              className="text-display italic leading-none opacity-0 will-change-transform"
              style={{
                backgroundImage: "linear-gradient(115deg, #ffffff 25%, oklch(0.72 0.14 27) 95%)",
                WebkitBackgroundClip: "text",
                backgroundClip: "text",
                color: "transparent",
              }}
            >
              Sistemas<span style={{ WebkitTextFillColor: "var(--sh-red)" }}>.</span>
            </span>
          </div>
        </div>

        {/* atalho de pulo */}
        <button
          ref={skipRef}
          type="button"
          onClick={skipIntro}
          className="absolute bottom-6 z-30 cursor-pointer rounded border border-white/15 bg-white/[0.04] px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-foreground/60 transition hover:bg-white/[0.1] hover:text-foreground"
        >
          pular{" "}
          <kbd className="ml-1 rounded border border-white/25 px-1 font-mono text-[9px]">Enter</kbd>
        </button>
      </div>
      {sessionLimitModal}
    </main>
  );
}

/* ============ subcomponents ============ */

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.16em] text-foreground/60"
      >
        {label}
      </label>
      {children}
      {error && (
        <p
          className="mt-1.5 flex items-center gap-1 text-[12.5px] font-medium text-risk"
          role="alert"
        >
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
          {error}
        </p>
      )}
    </div>
  );
}

const inputCls = (invalid: boolean) =>
  `block h-12 w-full rounded-md border bg-[oklch(0.13_0.005_260)] px-3.5 text-[15px] font-medium text-foreground placeholder:text-foreground/35 transition focus:outline-none focus:ring-2 ${
    invalid
      ? "border-risk/60 focus:border-risk focus:ring-risk/40"
      : "border-white/12 focus:border-iris focus:ring-iris/40"
  }`;
