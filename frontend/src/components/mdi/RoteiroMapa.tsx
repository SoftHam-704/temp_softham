import * as React from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

/* ============================================================
   RoteiroMapa — o roteiro desenhado no mapa.

   Hamilton, 2026-08-05: *"sua ideia ficou incrível, mas vamos dar a opção de
   visualização no mapa também se for possível"*.

   ── PORTE, NÃO INVENÇÃO ────────────────────────────────────────────────────
   O V1 **já resolveu isto** em `src/mobile/components/RotaMap.tsx`: Leaflet +
   OpenStreetMap, marcador NUMERADO na ordem de visita, polilinha tracejada
   ligando as paradas e `fitBounds` pra enquadrar. Reusei a escolha em vez de
   abrir uma segunda — e, pela raspa, trouxe a REGRA e limpei o RETALHO.

   A melhor ideia que estava lá e vem junto (é regra, não estilo): o V1
   distingue **GPS real × coordenada aproximada da cidade**, com cor de
   marcador diferente e o aviso *"coord. aproximada da cidade"* no popup.
   Aqui isso é ainda mais necessário: **TODAS as nossas paradas são centroide
   de município** — em Belo Horizonte, 177 clientes caem num pino só. Um mapa
   que não diz isso mente com precisão de GPS.

   ── OS RETALHOS QUE FICARAM PARA TRÁS ──────────────────────────────────────
   ① O V1 remenda `L.Icon.Default` com três URLs do **unpkg.com** — uma
      dependência de CDN em tempo de execução... para ícones que ele **nunca
      usa** (todos os marcadores são `divIcon`). Removido: menos uma chamada
      externa e menos uma coisa pra quebrar offline.
   ② Cores fixas da paleta do V1 (`NAVY`/`MUSTARD`). Aqui vêm da identidade
      escura do V2.
   ③ Tiles claros do OSM padrão brigariam com a pele da casa — trocado por
      **CARTO dark**, que é OSM com pele escura (atribuição obrigatória, e ela
      está no rodapé).

   ⚠️ Os tiles são de um host EXTERNO. Sem internet, o mapa vira fundo vazio
   com os pinos e a linha ainda desenhados — degrada, não quebra.

   🔴 04/12/2026: o CARTO passou a exigir chave. Sem ela, devolve o mapa com
   «API KEY REQUIRED» escrito por cima (conferido: a resposta é a imagem com
   marca d'água), e a tela de produção mostrava isso. Agora o endereço do fundo
   vem de `VITE_MAPA_TILES_URL` (com a chave dentro, no padrão {z}/{x}/{y} do
   Leaflet) e a atribuição de `VITE_MAPA_TILES_ATRIBUICAO`. Sem a variável, o
   mapa NÃO pede fundo nenhum: desenha pinos e linha sobre o fundo liso e diz
   na legenda por que o fundo falta. Melhor um mapa sem estrada que um mapa
   com um aviso de erro de outra empresa por cima.
   ============================================================ */

/** O fundo do mapa: só existe quando o provedor está configurado (com chave). */
const TILES_URL = String(import.meta.env.VITE_MAPA_TILES_URL ?? "").trim();
const TILES_ATRIBUICAO = String(
  import.meta.env.VITE_MAPA_TILES_ATRIBUICAO ?? "© OpenStreetMap",
).trim();

export type ParadaMapa = {
  ordem: number;
  cidade: string;
  uf: string;
  lat: number;
  lon: number;
  clientes: number;
  nuncaCompraram: number;
  risco?: { clientes: number; valorEmRisco: number; sangrando: number };
};

/** Verde IRIS e o vermelho de risco — os mesmos tokens da pele do V2. */
const IRIS = "#3ECF8E";
const RISCO = "#F05252";
const FUNDO = "#1a2430";

const moneyCurto = (n: number) => {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1).replace(".", ",")} mi`;
  if (v >= 1_000) return `R$ ${Math.round(v / 1_000)} mil`;
  return `R$ ${Math.round(v)}`;
};

export function RoteiroMapa({
  paradas,
  kmTotal,
  mostrarRisco,
}: {
  paradas: ParadaMapa[];
  kmTotal: number;
  mostrarRisco: boolean;
}) {
  const div = React.useRef<HTMLDivElement>(null);
  const mapa = React.useRef<L.Map | null>(null);
  const camada = React.useRef<L.LayerGroup | null>(null);

  React.useEffect(() => {
    if (!div.current) return;

    if (!mapa.current) {
      mapa.current = L.map(div.current, {
        zoomControl: true,
        attributionControl: true,
      });
      if (TILES_URL) {
        L.tileLayer(TILES_URL, {
          attribution: TILES_ATRIBUICAO,
          maxZoom: 18,
        }).addTo(mapa.current);
      }
      camada.current = L.layerGroup().addTo(mapa.current);
    }

    const m = mapa.current;
    const layer = camada.current!;
    layer.clearLayers();

    const validas = paradas.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
    if (!validas.length) return;
    const coords: [number, number][] = validas.map((p) => [p.lat, p.lon]);

    // A LINHA primeiro, pra ficar SOB os pinos.
    if (coords.length > 1) {
      // Tracejada DE PROPÓSITO: não é rota de estrada, é a ordem das paradas
      // em linha reta. Linha cheia sugeriria um trajeto que ninguém calculou.
      L.polyline(coords, {
        color: IRIS,
        weight: 2.5,
        opacity: 0.75,
        dashArray: "7,6",
      }).addTo(layer);
    }

    validas.forEach((p) => {
      const emRisco = (p.risco?.valorEmRisco ?? 0) > 0 && mostrarRisco;
      const cor = emRisco ? RISCO : IRIS;
      // O pino cresce com o peso da parada — o REP vê onde está o volume antes
      // de ler qualquer número. Faixa estreita (26→40px) pra não virar bolha.
      const tamanho = Math.round(24 + Math.min(13, Math.sqrt(Math.max(1, p.clientes)) * 1.5));
      const icone = L.divIcon({
        className: "",
        iconSize: [tamanho, tamanho],
        iconAnchor: [tamanho / 2, tamanho / 2],
        html:
          `<div style="background:${FUNDO};color:#fff;border-radius:50%;` +
          `width:${tamanho}px;height:${tamanho}px;display:flex;align-items:center;` +
          `justify-content:center;font-size:12px;font-weight:800;font-family:ui-monospace,monospace;` +
          `border:2px solid ${cor};box-shadow:0 2px 8px rgba(0,0,0,.55)">${p.ordem}</div>`,
      });

      const linhaRisco =
        emRisco && p.risco
          ? `<br/><b style="color:${RISCO}">${moneyCurto(p.risco.valorEmRisco)} em risco</b>` +
            ` · ${p.risco.clientes} cliente${p.risco.clientes === 1 ? "" : "s"}`
          : "";

      L.marker([p.lat, p.lon], {
        icon: icone,
        // 🔴 Quem tem DINHEIRO fica por cima. Em aglomerado urbano os pinos se
        // encavalam (BH × Contagem são 13 km) e, sem isto, a ordem de desenho
        // é a ordem do array — uma parada de 1 cliente sem risco podia cobrir
        // a de R$ 468 mil. O mapa nunca pode esconder justamente o motivo da
        // viagem. Quem tem risco sobe; entre os demais, mais clientes sobe.
        zIndexOffset: emRisco ? 1000 + p.clientes : p.clientes,
      })
        .bindPopup(
          `<b>${p.ordem}. ${p.cidade}/${p.uf}</b><br/>` +
            `${p.clientes} cliente${p.clientes === 1 ? "" : "s"}` +
            (p.nuncaCompraram > 0 ? ` · ${p.nuncaCompraram} nunca compraram` : "") +
            linhaRisco +
            // 🔴 A honestidade herdada do V1, e aqui ela vale pra TODOS.
            `<br/><i style="color:#94a3b8;font-size:12px">Centro do município, não é o endereço do cliente</i>`,
        )
        .addTo(layer);
    });

    // Embaixo reserva a altura da legenda (~95px com o aviso do provedor): sem isto, em 1366×768
    // a legenda cobria o pino mais ao sul (medido em 04/12/2026, pino 3 da Região Metropolitana).
    m.fitBounds(L.latLngBounds(coords), {
      paddingTopLeft: [48, 48],
      paddingBottomRight: [48, 124],
      maxZoom: 11,
    });
    // O container nasce com 0px quando a aba está oculta; sem isto o mapa fica
    // cinza até alguém redimensionar a janela.
    setTimeout(() => m.invalidateSize(), 60);
  }, [paradas, mostrarRisco]);

  // Some com o mapa ao desmontar — Leaflet não é React e não se limpa sozinho.
  React.useEffect(
    () => () => {
      mapa.current?.remove();
      mapa.current = null;
    },
    [],
  );

  return (
    <div className="relative h-full w-full">
      {/* Fundo escuro próprio: sem o provedor, o cinza-claro padrão do Leaflet brigaria com a pele. */}
      <div ref={div} className="h-full w-full" style={{ background: "oklch(0.17 0.02 220)" }} />
      {/* Legenda: diz o que a cor e o tamanho significam, e admite o limite. */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-[500] rounded-md border border-white/15 bg-[oklch(0.14_0.02_220)]/90 px-3 py-2 text-[12px] text-foreground/75 backdrop-blur-sm">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full border-2"
              style={{ borderColor: RISCO }}
            />
            com risco
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full border-2"
              style={{ borderColor: IRIS }}
            />
            sem risco
          </span>
          {kmTotal > 0 && (
            <span className="font-mono tabular-nums text-foreground/60">{kmTotal} km</span>
          )}
        </div>
        <div className="mt-1 text-[12px] text-foreground/45">
          Pino maior = mais clientes · posição é o centro do município
        </div>
        {!TILES_URL && (
          <div className="mt-1 text-[12px] text-attention">
            Sem ruas e estradas: o provedor do mapa ainda não foi configurado.
          </div>
        )}
      </div>
    </div>
  );
}
