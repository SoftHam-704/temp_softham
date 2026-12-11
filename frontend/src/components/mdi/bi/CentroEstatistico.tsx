import * as React from "react";
import { ArrowUpRight } from "lucide-react";
import { useMdi, type WindowKey } from "@/lib/mdi";
import { useAuthStore, biLigado } from "@/stores/useAuthStore";
import { telaQueBloqueiaJanela } from "@/lib/permissoes";
import { MENU_CATEGORIES } from "@/components/nav/menuData";

/* ============================================================
   Centro estatístico — a PORTA dos mapas. Os mapas (menu Estatísticos) respondem perguntas; este portal as põe em
   palavras do dia a dia ("Quem está parando de comprar?") e leva cada uma à janela certa. Pensado para o REP que não
   quer procurar no menu: ele lê a pergunta, clica, e a janela abre. Nada é calculado aqui — só se aponta.

   A lista vem do MESMO menu (`MENU_CATEGORIES`, grupo "Estatísticos"): mapa novo no menu aparece aqui sozinho, e o que o
   grupo de usuário não pode ver some (mesma regra do mega menu). A pergunta de cada mapa é texto daqui.
   ============================================================ */

const PERGUNTA: Partial<Record<WindowKey, string>> = {
  "estatisticas-vendas": "Quanto eu vendi?",
  "mapa-metas": "Como cada indústria está contra a meta?",
  "ponte-trimestral": "De onde veio o dinheiro este trimestre?",
  "portfolio-cliente": "O que este cliente compra da indústria?",
  "mapa-pedidos": "Quais pedidos estão parados?",
  "mapa-oportunidades": "O que os clientes parecidos compram e ele não?",
  "comparativo-clientes": "Como um cliente se compara com o outro?",
  carteira: "Quem está parando de comprar?",
  sellout: "O que o cliente já revendeu?",
};

export function CentroEstatistico() {
  const { openWindow } = useMdi();
  const user = useAuthStore((s) => s.user);
  const itens = (MENU_CATEGORIES.find((c) => c.label === "Estatísticos")?.items ?? []).filter(
    (i) =>
      i.window && (i.requires !== "bi" || biLigado(user)) && !telaQueBloqueiaJanela(user, i.window),
  );

  return (
    <section aria-label="Centro estatístico" className="space-y-3">
      <div className="border-b border-hair pb-3">
        <h1 className="mt-1 text-[30px] leading-none tracking-tight">
          <span className="text-display italic text-muted-foreground">Centro</span>{" "}
          <span className="font-semibold">estatístico.</span>
        </h1>
        <p className="mt-2 max-w-3xl text-[12.5px] leading-snug text-muted-foreground">
          Comece pela pergunta que você quer responder. Cada uma abre o mapa certo, já pronto para
          ler.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {itens.map((i, n) => {
          const Icon = i.icon;
          const janela = i.window as WindowKey;
          return (
            <button
              key={janela}
              type="button"
              onClick={() => openWindow(janela)}
              className="anim-lg-rise glass group flex min-h-[148px] flex-col rounded-xl p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-white/15 hover:shadow-[0_18px_44px_-18px_rgba(0,0,0,0.65)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
              style={{ animationDelay: `${n * 50}ms` }}
            >
              <div className="flex items-center justify-between">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-iris/12 text-iris">
                  <Icon className="h-3.5 w-3.5" aria-hidden />
                </span>
                <ArrowUpRight
                  className="h-3.5 w-3.5 text-muted-foreground/50 transition group-hover:text-iris"
                  aria-hidden
                />
              </div>
              <div className="mt-3 text-[16px] font-semibold leading-snug tracking-tight">
                {PERGUNTA[janela] ?? i.label}
              </div>
              <div className="mt-auto pt-3">
                <div className="text-[12px] font-semibold uppercase tracking-wider text-iris">
                  {i.label}
                </div>
                {i.desc ? (
                  <div className="mt-0.5 text-[12px] leading-snug text-muted-foreground">
                    {i.desc}
                  </div>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>

      <p className="text-[12px] text-muted-foreground/70">
        Todos os números são de venda (pedido e faturado), somando os itens — os mesmos em todos os
        mapas.
      </p>
    </section>
  );
}
