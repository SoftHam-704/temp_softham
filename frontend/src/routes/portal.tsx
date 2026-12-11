import { createFileRoute } from "@tanstack/react-router";
import { PortalPagina } from "../components/portal/PortalPagina";

/* PORTAL DO LOJISTA (F5 do war game portal-lojista): rota PÚBLICA, sem login do REP. A raiz não monta a IRIS aqui
   (`rotaPublicaDoPortal`); a página só importa de `components/portal` (teste de arquitetura trava). O link é
   `/portal#<token>`: o token fica no fragmento. `noindex` e `no-referrer` na própria página; os mesmos cabeçalhos em HTTP
   (X-Frame-Options: DENY, Referrer-Policy) são do servidor web, não daqui. */
export const Route = createFileRoute("/portal")({
  head: () => ({
    meta: [
      { title: "Portal do lojista" },
      { name: "description", content: "Seus pedidos e cotações com o seu representante." },
      { property: "og:title", content: "Portal do lojista" },
      { property: "og:description", content: "Seus pedidos e cotações com o seu representante." },
      { name: "robots", content: "noindex,nofollow,noarchive" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: PortalPagina,
});
