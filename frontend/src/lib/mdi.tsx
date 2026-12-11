import * as React from "react";
import type { ReactNode, ComponentType } from "react";
import { toast } from "sonner";
import {
  chaveGeometria,
  geometriaJanela,
  geometriaLembrada,
  geometriaMaximizada,
  lerGeometria,
  HEADER_H,
  DOCK_H,
  MARGEM,
} from "./mdiGeometria";

/** Largura que o menu lateral reserva à esquerda (`--sb-w`, escrita pelo SidebarMenu). */
function larguraMenuLateral(): number {
  if (typeof document === "undefined") return 0;
  return parseInt(getComputedStyle(document.documentElement).getPropertyValue("--sb-w")) || 0;
}
import { useAuthStore } from "@/stores/useAuthStore";
import { MSG_SEM_ACESSO, telaQueBloqueiaJanela } from "./permissoes";

export type WindowKey =
  /* Utilitários (2026-08-30) — o cadastro do próprio tenant. */
  | "empresa"
  | "parametros"
  /** PDF do pedido gravado (gerado no servidor), numa janela MDI (F10e-4) */
  | "pedido-pdf"
  | "usuarios"
  | "aprendizado"
  /* Relatórios (2026-08-29) — o primeiro é o mapa das cotações. */
  | "rel-cotacoes-pendentes"
  /** Vendas em pivot — o menu Estatísticos redesenhado (cubo de vendas + Excel). */
  | "estatisticas-vendas"
  /** Metas por Indústria — como cada indústria está contra a meta (o Mapa por Indústria do V1, refeito). */
  | "mapa-metas"
  /** Ponte trimestral — de onde veio e para onde foi o dinheiro entre trimestres (Churn Trimestral do V1). */
  | "ponte-trimestral"
  /** Portfólio do cliente — o que ele compra, parou e nunca comprou do catálogo de uma indústria. */
  | "portfolio-cliente"
  /** Mapa de Pedidos — a lista de vendas do período e os pedidos em aberto há dias. */
  | "mapa-pedidos"
  /** Mapa de Oportunidades — o que os clientes parecidos com ele compram e ele não (o mapa do V1, refeito). */
  | "mapa-oportunidades"
  /** Comparativo de Clientes — dois clientes (ou redes) lado a lado, item a item, numa indústria. */
  | "comparativo-clientes"
  | "crm"
  | "carteira"
  /** Fechamento do mês — o retrato do mês, a manchete e a fila "de sempre que faltou" (war game plano-fechamento, F2). */
  | "fechamento"
  /** Giro do Cliente — sell-in x sell-out (Entrega 5 da Carteira). */
  | "sellout"
  | "comissao"
  | "agenda"
  | "agenda-crud"
  /* Onda 3 — Movimentações do V1 sem dono no V2 (30/11/2026). */
  | "campanhas"
  | "despesas"
  | "envio-emails"
  | "central-emails"
  /** Aniversariantes por período (Raspa R1, 30/11/2026 — o modal da home do V1, com Excel). */
  | "aniversariantes"
  /** Check-list dos cadastros (Utilitários, 04/12/2026): o que falta preencher para o sistema e a IRIS funcionarem inteiros. */
  | "checklist-cadastros"
  /** Novidades da SoftHam (Raspa R1 — as notícias do master, a «Central de Novidades» do V1). */
  | "noticias"
  | "pedidos"
  | "pedido-editor"
  | "pedido-rascunhos"
  | "pedido-fila"
  /** Painel IRIS do pedido (raspa R2, item 13): Recomprar · Expandir mix · IRIS Analisa · briefing de visita. */
  | "pedido-iris"
  | "pedido-visualizar"
  | "previa-pedido-pdf"
  /** «Importar para o pedido» (Onda R4 B2): colar colunas, TXT/CSV/XLSX, XML de NF-e → prévia do servidor → rascunho. */
  | "pedido-importar"
  | "clientes-crud"
  | "transportadoras-crud"
  | "setores-crud"
  | "regioes-crud"
  | "grupos-crud"
  | "grupo-desc-crud"
  | "promo-cliente-crud"
  | "vendedores-crud"
  | "industrias-crud"
  | "areas-crud"
  | "roteiros"
  | "tabela-precos"
  | "iris-chat"
  | "catalogo"
  | "fin-plano-contas"
  | "fin-centro-custo"
  | "fin-clientes"
  | "fin-fornecedores"
  | "livro-caixa"
  | "contas-pagar"
  | "contas-receber"
  | "fin-dashboard"
  | "fin-conta-corrente"
  | "dre"
  | "fluxo-caixa"
  | "pagamentos-consolidado"
  | "bi-radar-vendas"
  /** O painel do BI (espelho do repone-bi) nativo, carregado sob demanda: war game bi-janela-mdi, F3. */
  | "bi";

export type WindowDef = {
  key: WindowKey;
  title: string;
  subtitle?: string;
  icon: ComponentType<{ className?: string }>;
  /**
   * O corpo da janela.
   *
   * Recebe `ctx` (o estado durável guardado no provider) e `winId` — o id da
   * PRÓPRIA instância, que ela precisa pra poder chamar `updateCtx(winId, ...)`
   * e salvar o próprio rascunho. Sem o id a janela não tem como se identificar;
   * as duas props juntas fecham o ciclo ler↔escrever.
   *
   * `minimized` vem junto porque, desde 2026-08-05, a janela **continua
   * montada** ao ser minimizada — quem faz polling pode (e deve) pausar
   * enquanto está escondida, em vez de continuar buscando à toa.
   *
   * As três são opcionais: as 33 janelas que existiam antes ignoram e seguem
   * funcionando sem tocar em nada.
   */
  component: ComponentType<{
    ctx?: unknown;
    winId?: string;
    minimized?: boolean;
  }>;
  defaultSize?: { w: number; h: number };
  /** Opt-in (F10, 29/11/2026): o menor tamanho que a janela aceita ao ser redimensionada pela alça (padrão: o piso
   *  genérico do MdiWindow). Use um valor MEDIDO — o tamanho em que o conteúdo ainda se reorganiza sem cortar nada. */
  minSize?: { w: number; h: number };
  /** Opt-in (F10): guarda o tamanho, a posição e o «maximizada» que o usuário deixou (localStorage, chave
   *  `mdi:geom:<key>:v1`) e reabre assim, re-encaixada na tela de agora. Ausente = a geometria de sempre. */
  lembrarGeometria?: boolean;
  singleton?: boolean;
};

export type WindowInstance = {
  id: string;
  def: WindowDef;
  ctx?: unknown;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  minimized: boolean;
  maximized: boolean;
  prev?: { x: number; y: number; w: number; h: number };
};

type OpenOptions = { ctx?: unknown; size?: { w: number; h: number } };

type MdiState = {
  windows: WindowInstance[];
  registry: Record<string, WindowDef>;
  openWindow: (key: WindowKey, opts?: OpenOptions) => void;
  closeWindow: (id: string) => void;
  focusWindow: (id: string) => void;
  minimizeWindow: (id: string) => void;
  toggleMaximize: (id: string) => void;
  updateGeom: (id: string, geom: Partial<Pick<WindowInstance, "x" | "y" | "w" | "h">>) => void;
  /**
   * Guarda estado DURÁVEL de uma janela fora do componente dela.
   *
   * Existe porque o `ctx` já nascia na `WindowInstance` mas só podia ser
   * escrito na abertura (`openWindow(key, { ctx })`) — a janela não tinha como
   * salvar nada de volta. Com `updateCtx`, ela persiste o que importa no
   * provider, que sobrevive a minimizar, a perder foco e a FECHAR.
   *
   * Divisão de responsabilidade (Hamilton, 2026-08-05 — a fundação do form de
   * pedido): manter a janela montada já preserva o estado enquanto ela existe;
   * o `ctx` é pra quando ela **deixa de existir** — o REP fecha o pedido pela
   * metade e reabre depois com o rascunho no lugar. Um é continuidade de
   * sessão, o outro é continuidade de trabalho.
   *
   * Regra de uso: guardar o RASCUNHO (o que o usuário digitou e ainda não
   * salvou), nunca cache de dado do servidor — isso é do React Query.
   */
  updateCtx: (id: string, patch: unknown) => void;
  paletteOpen: boolean;
  setPaletteOpen: (v: boolean) => void;
};

const MdiContext = React.createContext<MdiState | null>(null);

export function useMdi() {
  const c = React.useContext(MdiContext);
  if (!c) throw new Error("useMdi must be used within MdiProvider");
  return c;
}

/** F10: a geometria que o usuário deixou numa janela que lembra (null = nada guardado ou sem storage). */
function geometriaGuardada(key: string) {
  try {
    return lerGeometria(localStorage.getItem(chaveGeometria(key)));
  } catch {
    return null;
  }
}

let idSeq = 0;
const nextId = () => `w${++idSeq}`;

export function MdiProvider({
  registry,
  children,
}: {
  registry: WindowDef[];
  children: ReactNode;
}) {
  const reg = React.useMemo(() => Object.fromEntries(registry.map((d) => [d.key, d])), [registry]);
  const [windows, setWindows] = React.useState<WindowInstance[]>([]);
  const [zTop, setZTop] = React.useState(10);
  const [paletteOpen, setPaletteOpen] = React.useState(false);

  const focusWindow = React.useCallback((id: string) => {
    setZTop((z) => {
      const nz = z + 1;
      setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, z: nz, minimized: false } : w)));
      return nz;
    });
  }, []);

  const openWindow = React.useCallback(
    (key: WindowKey, opts?: OpenOptions) => {
      const def = reg[key];
      if (!def) return;
      /* 🔒 O GARGALO ÚNICO por onde toda janela abre (menu, home, deep-link). Recusar aqui pega o que o
         esconder-menu não pega: um atalho da home ou `openWindow("comissao")` de outra janela. */
      if (telaQueBloqueiaJanela(useAuthStore.getState().user, key)) {
        toast.error(MSG_SEM_ACESSO, { id: "perm-denied" });
        return;
      }
      setWindows((ws) => {
        if (def.singleton) {
          const existing = ws.find((w) => w.def.key === key);
          if (existing) {
            setZTop((z) => z + 1);
            return ws.map((w) =>
              w.id === existing.id
                ? { ...w, minimized: false, z: zTop + 1, ctx: opts?.ctx ?? w.ctx }
                : w,
            );
          }
        }
        const size = opts?.size ?? def.defaultSize ?? { w: 780, h: 520 };
        const vw = typeof window !== "undefined" ? window.innerWidth : 1600;
        const vh = typeof window !== "undefined" ? window.innerHeight : 900;
        const esquerda = larguraMenuLateral();
        const nz = zTop + 1;
        setZTop(nz);
        /* F10: a janela que lembra volta como o usuário a deixou (re-encaixada na tela de agora) */
        const salvo = def.lembrarGeometria && !opts?.size ? geometriaGuardada(def.key) : null;
        if (salvo) {
          const restaurada = geometriaLembrada(vw, vh, salvo, esquerda, def.minSize);
          return [
            ...ws,
            {
              id: nextId(),
              def,
              ctx: opts?.ctx,
              ...(salvo.max ? geometriaMaximizada(vw, vh, esquerda) : restaurada),
              z: nz,
              minimized: false,
              maximized: salvo.max,
              prev: salvo.max ? restaurada : undefined,
            },
          ];
        }
        const { w, h, x, y } = geometriaJanela(vw, vh, size, ws.length, esquerda);
        return [
          ...ws,
          {
            id: nextId(),
            def,
            ctx: opts?.ctx,
            x,
            y,
            w,
            h,
            z: nz,
            minimized: false,
            maximized: false,
          },
        ];
      });
    },
    [reg, zTop],
  );

  const closeWindow = React.useCallback((id: string) => {
    setWindows((ws) => ws.filter((w) => w.id !== id));
  }, []);

  const minimizeWindow = React.useCallback((id: string) => {
    setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, minimized: !w.minimized } : w)));
  }, []);

  const toggleMaximize = React.useCallback((id: string) => {
    setWindows((ws) =>
      ws.map((w) => {
        if (w.id !== id) return w;
        if (w.maximized && w.prev) {
          return { ...w, maximized: false, ...w.prev, prev: undefined };
        }
        const vw = typeof window !== "undefined" ? window.innerWidth : 1600;
        const vh = typeof window !== "undefined" ? window.innerHeight : 900;
        // Maximizar usa o MESMO chrome medido de `geometriaJanela` — antes eram
        // outros dois números chutados (`72` e `56`), que não batiam nem entre
        // si nem com o `160` do abrir. Um lugar só define o que é "a área".
        return {
          ...w,
          maximized: true,
          prev: { x: w.x, y: w.y, w: w.w, h: w.h },
          ...geometriaMaximizada(vw, vh, larguraMenuLateral()),
        };
      }),
    );
  }, []);

  const updateGeom = React.useCallback(
    (id: string, geom: Partial<Pick<WindowInstance, "x" | "y" | "w" | "h">>) => {
      setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, ...geom } : w)));
    },
    [],
  );

  /** Ver a doc do contrato em `MdiState.updateCtx`. Substitui o `ctx` inteiro —
   *  quem chama decide se mescla (`updateCtx(id, { ...ctxAtual, campo: v })`).
   *  Substituir e não mesclar é deliberado: `ctx` é `unknown`, e mesclar
   *  automaticamente exigiria supor que é objeto. */
  const updateCtx = React.useCallback((id: string, patch: unknown) => {
    setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, ctx: patch } : w)));
  }, []);

  /* F10: guarda a geometria das janelas que pedem (`lembrarGeometria`) a cada mudança — arrastar, redimensionar pela
     alça, maximizar/restaurar e o re-encaixe da tela. Minimizada não conta (o retângulo dela não muda). Fechar não
     apaga: a última geometria fica para a próxima abertura. */
  React.useEffect(() => {
    for (const w of windows) {
      if (!w.def.lembrarGeometria || w.minimized) continue;
      const r = w.maximized && w.prev ? w.prev : w;
      try {
        localStorage.setItem(
          chaveGeometria(w.def.key),
          JSON.stringify({ x: r.x, y: r.y, w: r.w, h: r.h, max: w.maximized }),
        );
      } catch {
        /* sem storage (janela privada/cota): vale só nesta sessão */
      }
    }
  }, [windows]);

  // Responsivo: ao redimensionar a tela (ou mudar o zoom) toda janela é re-encaixada na área útil.
  // Maximizada acompanha a área inteira; as demais só são cortadas, nunca crescem.
  React.useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const reencaixar = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const esquerda = larguraMenuLateral();
      const areaH = vh - HEADER_H - DOCK_H;
      setWindows((ws) =>
        ws.map((w) => {
          if (w.maximized) return { ...w, ...geometriaMaximizada(vw, vh, esquerda) };
          const nw = Math.max(Math.min(w.w, vw - MARGEM * 2), Math.min(w.w, 460));
          const nh = Math.max(Math.min(w.h, areaH - MARGEM * 2), Math.min(w.h, 340));
          const x = Math.max(
            Math.min(w.x, vw - MARGEM - nw),
            Math.min(esquerda + MARGEM, vw - MARGEM - nw),
          );
          const y = Math.max(HEADER_H + MARGEM, Math.min(w.y, HEADER_H + areaH - MARGEM - nh));
          return nw === w.w && nh === w.h && x === w.x && y === w.y
            ? w
            : { ...w, w: nw, h: nh, x, y };
        }),
      );
    };
    const aoMudar = () => {
      clearTimeout(t);
      t = setTimeout(reencaixar, 120);
    };
    window.addEventListener("resize", aoMudar);
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", aoMudar);
    };
  }, []);

  // ⌘M / Ctrl+M — não usar K, que é o atalho reservado da IRIS.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "m") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === "Escape") {
        setPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const value: MdiState = {
    windows,
    registry: reg,
    openWindow,
    closeWindow,
    focusWindow,
    minimizeWindow,
    toggleMaximize,
    updateGeom,
    updateCtx,
    paletteOpen,
    setPaletteOpen,
  };

  return <MdiContext.Provider value={value}>{children}</MdiContext.Provider>;
}
