import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Sparkles,
  Settings,
  User,
  Mail,
  Lock,
  Sliders,
  Check,
  RefreshCw,
  MousePointer,
  ArrowLeft,
} from "lucide-react";
import { GlassGlowCard } from "@/components/ui/glass-glow-card";

export const Route = createFileRoute("/particles-demo")({
  head: () => ({
    meta: [
      { title: "Glass Glow Card Sandbox — RepOne" },
      {
        name: "description",
        content: "Protótipo interativo para testar Glassmorphism Hover Glow Cards.",
      },
    ],
  }),
  component: ParticlesDemoPage,
});

const hexToRgba = (hex: string, alpha: number) => {
  const cleanHex = hex.replace("#", "");
  let r = 0,
    g = 210,
    b = 255;
  if (cleanHex.length === 6) {
    r = parseInt(cleanHex.substring(0, 2), 16);
    g = parseInt(cleanHex.substring(2, 4), 16);
    b = parseInt(cleanHex.substring(4, 6), 16);
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

// Color Themes presets
const THEME_PRESETS = [
  {
    name: "Cyber Neon Blue",
    color: "#00d2ff",
    lineColor: "#0b2545",
    bg: "radial-gradient(circle at 50% 50%, #0d1e36 0%, #050b14 100%)",
  },
  {
    name: "Emerald Forest",
    color: "#10b981",
    lineColor: "#042f2e",
    bg: "radial-gradient(circle at 50% 50%, #062016 0%, #020a07 100%)",
  },
  {
    name: "Hot Lava",
    color: "#f43f5e",
    lineColor: "#4c0519",
    bg: "radial-gradient(circle at 50% 50%, #29080d 0%, #0a0203 100%)",
  },
  {
    name: "Deep Space Purple",
    color: "#a855f7",
    lineColor: "#2e1065",
    bg: "radial-gradient(circle at 50% 50%, #1e1135 0%, #090312 100%)",
  },
];

// Moving organic light blob in the background (similar to the reference screenshots)
function AuroraBackground({ color }: { color: string }) {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let tx = window.innerWidth / 2;
    let ty = window.innerHeight / 2;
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

      // Smooth lerped tracking
      mx += (tx - mx) * 0.04;
      my += (ty - my) * 0.04;
      const px = mx - w * 0.5;
      const py = my - h * 0.5;

      // Organic autonomous drift + mouse tilt influence
      const ax = w * 0.5 + Math.sin(t * 0.18) * w * 0.18 + px * 0.22;
      const ay = h * 0.45 + Math.cos(t * 0.13) * h * 0.12 + py * 0.15;

      el.style.setProperty("--ax", `${ax}px`);
      el.style.setProperty("--ay", `${ay}px`);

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
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      style={{
        background: `radial-gradient(55vw 45vh at var(--ax, 50%) var(--ay, 45%), ${color}45, transparent 70%)`,
        filter: "blur(60px) saturate(120%)",
      }}
    />
  );
}

function ParticlesDemoPage() {
  // Glass Glow Config State
  const [config, setConfig] = React.useState({
    color: "#00d2ff",
    lineColor: "#0b2545",
    glowRadius: 350,
    borderGlowRadius: 130,
    glowOpacity: 0.12,
  });

  // Active theme preset index
  const [activeTheme, setActiveTheme] = React.useState<number>(0);

  // Form State
  const [formData, setFormData] = React.useState({
    name: "",
    email: "",
    password: "",
    acceptTerms: false,
  });
  const [formErrors, setFormErrors] = React.useState<Record<string, string>>({});
  const [isSubmitted, setIsSubmitted] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  // Apply theme preset helper
  const applyTheme = (index: number) => {
    setActiveTheme(index);
    setConfig((prev) => ({
      ...prev,
      color: THEME_PRESETS[index].color,
      lineColor: THEME_PRESETS[index].lineColor,
    }));
  };

  // Form handling
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
    if (formErrors[name]) {
      setFormErrors((prev) => ({ ...prev, [name]: "" }));
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!formData.name.trim()) errors.name = "Nome é obrigatório";
    if (!formData.email.trim()) {
      errors.email = "E-mail é obrigatório";
    } else if (!/\S+@\S+\.\S+/.test(formData.email)) {
      errors.email = "E-mail inválido";
    }
    if (!formData.password) {
      errors.password = "Senha é obrigatória";
    } else if (formData.password.length < 6) {
      errors.password = "A senha deve ter no mínimo 6 caracteres";
    }
    if (!formData.acceptTerms) {
      errors.acceptTerms = "Você deve aceitar os termos";
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setIsSubmitting(true);
    setTimeout(() => {
      setIsSubmitting(false);
      setIsSubmitted(true);
      // Reset form after success
      setFormData({ name: "", email: "", password: "", acceptTerms: false });
      setTimeout(() => setIsSubmitted(false), 4000);
    }, 1500);
  };

  return (
    <main
      className="relative min-h-screen text-slate-100 flex flex-col transition-all duration-700 select-none overflow-x-hidden"
      style={{ background: "#030712" }} // Dark space theme background
    >
      {/* Background Aurora light blob */}
      <AuroraBackground color={config.color} />

      {/* Header / Navbar */}
      <header className="relative z-10 w-full px-6 py-4 flex items-center justify-between border-b border-white/5 backdrop-blur-sm bg-black/10">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 transition-colors"
            title="Voltar ao início"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5" style={{ color: config.color }} />
            <h1 className="font-mono text-xs md:text-sm uppercase tracking-widest text-white font-semibold">
              Glass Glow Cards <span className="opacity-50">Sandbox</span>
            </h1>
          </div>
        </div>
        <div className="font-mono text-[10px] md:text-xs text-white/50 bg-white/5 border border-white/10 px-3 py-1.5 rounded-full">
          STATUS: ACTIVE · HOVER GLOW CARD SYSTEM
        </div>
      </header>

      {/* Workspace Grid */}
      <section className="relative z-10 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-8 max-w-7xl mx-auto w-full p-4 md:p-8 items-start">
        {/* Left Side: Test Interactive Form */}
        <div className="lg:col-span-6 space-y-6">
          <GlassGlowCard
            className="p-6 md:p-8 relative"
            glowColor={hexToRgba(config.color, config.glowOpacity)}
            borderColor={hexToRgba(config.color, 0.25)}
            glowRadius={config.glowRadius}
            borderGlowRadius={config.borderGlowRadius}
          >
            {/* Top Glow Bar */}
            <div
              className="absolute top-0 left-0 right-0 h-[2px] transition-all duration-500 z-10"
              style={{ backgroundColor: config.color, boxShadow: `0 0 10px ${config.color}` }}
            />

            <h2 className="text-xl font-bold mb-2 flex items-center gap-2">
              <span className="bg-white/5 p-1.5 rounded-lg border border-white/10 inline-block">
                <User className="h-5 w-5" style={{ color: config.color }} />
              </span>
              Formulário de Cadastro
            </h2>
            <p className="text-xs text-white/60 mb-6">
              Teste o efeito visual das bolinhas flutuando por trás deste painel translúcido
              (Glassmorphism).
            </p>

            {isSubmitted ? (
              <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-6 text-center space-y-3 animate-fade-in">
                <div className="mx-auto w-12 h-12 bg-emerald-500/20 border border-emerald-500/40 rounded-full flex items-center justify-center">
                  <Check className="h-6 w-6 text-emerald-400" />
                </div>
                <h3 className="font-bold text-emerald-400">Sucesso!</h3>
                <p className="text-xs text-white/70">
                  Os dados foram processados com sucesso. O efeito de fundo permaneceu estável e
                  reativo durante o processo.
                </p>
              </div>
            ) : (
              <form onSubmit={handleFormSubmit} className="space-y-4">
                {/* Name */}
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-white/50 block">
                    Nome Completo
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/40">
                      <User className="h-4 w-4" />
                    </span>
                    <input
                      type="text"
                      name="name"
                      value={formData.name}
                      onChange={handleInputChange}
                      placeholder="Nome do Usuário"
                      className={`w-full bg-white/5 border rounded-xl h-12 pl-10 pr-4 text-sm font-medium transition focus:outline-none focus:ring-2 placeholder:text-white/20 ${
                        formErrors.name
                          ? "border-red-500/50 focus:border-red-500 focus:ring-red-500/20"
                          : "border-white/10 focus:border-white/30 focus:ring-white/10"
                      }`}
                    />
                  </div>
                  {formErrors.name && (
                    <span className="text-[11px] text-red-400 font-medium block mt-0.5">
                      {formErrors.name}
                    </span>
                  )}
                </div>

                {/* Email */}
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-white/50 block">
                    Endereço de E-mail
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/40">
                      <Mail className="h-4 w-4" />
                    </span>
                    <input
                      type="email"
                      name="email"
                      value={formData.email}
                      onChange={handleInputChange}
                      placeholder="email@exemplo.com"
                      className={`w-full bg-white/5 border rounded-xl h-12 pl-10 pr-4 text-sm font-medium transition focus:outline-none focus:ring-2 placeholder:text-white/20 ${
                        formErrors.email
                          ? "border-red-500/50 focus:border-red-500 focus:ring-red-500/20"
                          : "border-white/10 focus:border-white/30 focus:ring-white/10"
                      }`}
                    />
                  </div>
                  {formErrors.email && (
                    <span className="text-[11px] text-red-400 font-medium block mt-0.5">
                      {formErrors.email}
                    </span>
                  )}
                </div>

                {/* Password */}
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-white/50 block">
                    Senha Secreta
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/40">
                      <Lock className="h-4 w-4" />
                    </span>
                    <input
                      type="password"
                      name="password"
                      value={formData.password}
                      onChange={handleInputChange}
                      placeholder="••••••••"
                      className={`w-full bg-white/5 border rounded-xl h-12 pl-10 pr-4 text-sm font-medium transition focus:outline-none focus:ring-2 placeholder:text-white/20 ${
                        formErrors.password
                          ? "border-red-500/50 focus:border-red-500 focus:ring-red-500/20"
                          : "border-white/10 focus:border-white/30 focus:ring-white/10"
                      }`}
                    />
                  </div>
                  {formErrors.password && (
                    <span className="text-[11px] text-red-400 font-medium block mt-0.5">
                      {formErrors.password}
                    </span>
                  )}
                </div>

                {/* Terms checkbox */}
                <div className="pt-2">
                  <label className="flex items-start gap-3 cursor-pointer text-xs text-white/70 select-none">
                    <input
                      type="checkbox"
                      name="acceptTerms"
                      checked={formData.acceptTerms}
                      onChange={handleInputChange}
                      className="mt-0.5 h-4 w-4 cursor-pointer accent-white rounded border-white/20"
                    />
                    <span>
                      Eu concordo com os Termos de Uso e entendo que este é um formulário de teste
                      de interface e partículas.
                    </span>
                  </label>
                  {formErrors.acceptTerms && (
                    <span className="text-[11px] text-red-400 font-medium block mt-1">
                      {formErrors.acceptTerms}
                    </span>
                  )}
                </div>

                {/* Submit button */}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full h-12 rounded-xl text-xs uppercase tracking-widest font-bold text-white transition-all flex items-center justify-center gap-2 mt-4 hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
                  style={{
                    backgroundColor: config.color,
                    boxShadow: `0 8px 24px -6px ${config.color}50`,
                  }}
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      Processando...
                    </>
                  ) : (
                    "Enviar Formulário"
                  )}
                </button>
              </form>
            )}
          </GlassGlowCard>

          <div className="backdrop-blur-md bg-white/5 border border-white/5 rounded-2xl p-4 flex gap-3 items-center text-xs text-white/50">
            <MousePointer className="h-4 w-4 shrink-0" style={{ color: config.color }} />
            <span>
              Mova o cursor pela tela ou toque no celular para interagir com o fundo. O efeito reage
              dinamicamente.
            </span>
          </div>
        </div>

        {/* Right Side: Configurator / SandBox Panel */}
        <div className="lg:col-span-6 space-y-6">
          <GlassGlowCard
            className="p-6 md:p-8"
            glowColor={hexToRgba(config.color, config.glowOpacity)}
            borderColor={hexToRgba(config.color, 0.25)}
            glowRadius={config.glowRadius}
            borderGlowRadius={config.borderGlowRadius}
          >
            <h2 className="text-xl font-bold mb-2 flex items-center gap-2">
              <span className="bg-white/5 p-1.5 rounded-lg border border-white/10 inline-block">
                <Settings className="h-5 w-5 animate-spin-slow" style={{ color: config.color }} />
              </span>
              Configurações do Efeito
            </h2>
            <p className="text-xs text-white/60 mb-6">
              Ajuste as propriedades físicas e estéticas das Canvas Particles em tempo real.
            </p>

            {/* Presets */}
            <div className="space-y-2 mb-6">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-white/50 block">
                Temas e Cores Predefinidos
              </label>
              <div className="grid grid-cols-2 gap-2">
                {THEME_PRESETS.map((preset, index) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => applyTheme(index)}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-medium text-left transition-all ${
                      activeTheme === index
                        ? "bg-white/10 border-white/30"
                        : "bg-white/5 border-white/5 hover:border-white/10 hover:bg-white/8"
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-white/20 shrink-0"
                      style={{ backgroundColor: preset.color }}
                    />
                    <span className="truncate">{preset.name}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Controls */}
            <div className="space-y-5">
              {/* Glow Radius */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-white/60">Raio do Foco Traseiro (Glow)</span>
                  <span style={{ color: config.color }}>{config.glowRadius}px</span>
                </div>
                <input
                  type="range"
                  min="150"
                  max="600"
                  step="10"
                  value={config.glowRadius}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, glowRadius: parseInt(e.target.value) }))
                  }
                  className="w-full accent-white h-1.5 rounded-lg appearance-none cursor-pointer bg-white/10"
                />
              </div>

              {/* Border Glow Radius */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-white/60">Raio do Foco da Borda</span>
                  <span style={{ color: config.color }}>{config.borderGlowRadius}px</span>
                </div>
                <input
                  type="range"
                  min="50"
                  max="300"
                  step="5"
                  value={config.borderGlowRadius}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, borderGlowRadius: parseInt(e.target.value) }))
                  }
                  className="w-full accent-white h-1.5 rounded-lg appearance-none cursor-pointer bg-white/10"
                />
              </div>

              {/* Glow Opacity */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-white/60">Opacidade do Foco Traseiro</span>
                  <span style={{ color: config.color }}>
                    {Math.round(config.glowOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min="0.02"
                  max="0.30"
                  step="0.01"
                  value={config.glowOpacity}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, glowOpacity: parseFloat(e.target.value) }))
                  }
                  className="w-full accent-white h-1.5 rounded-lg appearance-none cursor-pointer bg-white/10"
                />
              </div>
            </div>
          </GlassGlowCard>
        </div>
      </section>
    </main>
  );
}
