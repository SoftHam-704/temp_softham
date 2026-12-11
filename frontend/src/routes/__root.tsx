import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { Suspense, lazy, useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { LimiteSilencioso } from "../components/LimiteSilencioso";
import { rotaPublicaDoPortal } from "../lib/rotaPublica";
import { reportLovableError } from "../lib/lovable-error-reporting";

/* A casca da IRIS é do app do REP: entra por import PREGUIÇOSO e só fora das rotas públicas (hoje, só `/portal`, do lojista —
   R-PL-09 do war game portal-lojista). O lojista nunca baixa a IRIS, o auth store do REP nem nada do MDI. Para as demais
   rotas o comportamento é o de sempre: a casca monta no chrome, depois do chunk chegar. */
const IrisChrome = lazy(() =>
  import("../components/IrisChrome").then((m) => ({ default: m.IrisChrome })),
);

function IrisNaRaiz() {
  const caminho = useRouterState({ select: (s) => s.location.pathname });
  if (rotaPublicaDoPortal(caminho)) return null;
  /* F6 (achado 11): o chunk da IRIS que falha some sozinho (limite próprio); nunca derruba o app do REP */
  return (
    <LimiteSilencioso nome="iris">
      <Suspense fallback={null}>
        <IrisChrome />
      </Suspense>
    </LimiteSilencioso>
  );
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "RepOne — Portal Executivo do Representante" },
      {
        name: "description",
        content:
          "Cockpit executivo com IRIS: prioridades, oportunidades e vendas do dia para representantes comerciais de autopeças.",
      },
      { name: "author", content: "SoftHam" },
      { name: "theme-color", content: "#0e1216" },
      { property: "og:title", content: "RepOne — Portal Executivo" },
      {
        property: "og:description",
        content: "A IA IRIS organiza seu dia e mostra onde ganhar mais em segundos.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      // Fontes (Inter, Instrument Serif, JetBrains Mono) vêm do pacote via fontsource,
      // importadas em styles.css — nada de Google Fonts a cada abertura (tema base IRIS).
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "icon", href: "/favicon-32.png", type: "image/png", sizes: "32x32" },
      // App instalável (PWA): sem service worker de propósito — o app é SSR e sempre vem do servidor, então não há
      // cache velho para esconder uma versão nova. O manifesto + os ícones bastam para o "Instalar" do navegador.
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      {/* Casca da IRIS (SDK da frota). Fica AQUI, no chrome — fora das telas e
          das abas — porque ela é modal exclusivo e sobrepõe todas as janelas.
          Abre com Ctrl+K, o atalho universal da frota. */}
      <IrisNaRaiz />
    </QueryClientProvider>
  );
}
