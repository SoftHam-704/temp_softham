import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  PedCampo,
  PedCampos,
  PedDescontos,
  PedFaixa,
  PedFicticio,
  PedGrade,
  PedJanela,
  PedNav,
  PedParte,
  PedPill,
  PedRaiz,
  PedSecao,
  PedSelo,
  PedTopo,
  PedTotais,
  type PedFaixaTom,
} from "@/components/mdi/ped/PedKit";

/* PRÉVIA DE DESENVOLVIMENTO da identidade `.ped-raiz` (F8 etapa 1). Fora do menu, não chama API, DADO FICTÍCIO
   (nada aqui é pedido, cliente ou preço reais). Só existe em DEV (ou VITE_PED_PREVIA=1 em build de medição local —
   NUNCA no deploy). Estados da faixa: ?estado=salvo|salvando|recuperar|conflito|erro. */

const ESTADOS = ["salvo", "salvando", "recuperar", "conflito", "erro"] as const;
type Estado = (typeof ESTADOS)[number];

export const Route = createFileRoute("/ped-previa")({
  validateSearch: (s: Record<string, unknown>): { estado: Estado } => ({
    estado: ESTADOS.includes(s.estado as Estado) ? (s.estado as Estado) : "salvo",
  }),
  head: () => ({ meta: [{ title: "Pedido — prévia da identidade" }] }),
  component: PedPreviaPage,
});

const PREVIA_LIGADA = import.meta.env.DEV || import.meta.env.VITE_PED_PREVIA === "1";

interface ItemEx extends Record<string, unknown> {
  id: string;
  cod: string;
  produto: string;
  qtd: string;
  tabela: string;
  camada: string;
  desc: string;
  final: string;
  total: string;
}

/* strings prontas: a prévia não faz conta alguma */
const ITENS: ItemEx[] = [
  [
    "EX-0101",
    "Parafuso sextavado M8 x 40 (cx 100)",
    "12",
    "48,90",
    "Líquido",
    "—",
    "48,90",
    "586,80",
  ],
  [
    "EX-0102",
    "Arruela lisa M8 zincada (cx 500)",
    "6",
    "31,20",
    "Bruto",
    "12,00",
    "27,46",
    "164,76",
  ],
  [
    "EX-0207",
    "Porca autotravante M10 (cx 100)",
    "10",
    "54,00",
    "Especial",
    "8,00",
    "49,68",
    "496,80",
  ],
  ["EX-0310", "Broca aço rápido 8 mm", "24", "9,75", "Bruto", "12,00", "8,58", "205,92"],
  ["EX-0311", "Broca aço rápido 10 mm", "24", "12,40", "Bruto", "12,00", "10,91", "261,84"],
  ["EX-0415", "Disco de corte 7 pol (cx 25)", "4", "186,00", "Líquido", "—", "186,00", "744,00"],
  ["EX-0502", "Luva de vaqueta tamanho G", "30", "14,30", "Bruto", "12,00", "12,58", "377,40"],
  ["EX-0610", "Fita veda rosca 18 mm x 50 m", "48", "4,15", "Especial", "8,00", "3,82", "183,36"],
  ["EX-0711", "Lâmina de serra sabre 150 mm", "16", "7,90", "Bruto", "12,00", "6,95", "111,20"],
].map(([cod, produto, qtd, tabela, camada, desc, final, total], i) => ({
  id: String(i),
  cod,
  produto,
  qtd,
  tabela,
  camada,
  desc,
  final,
  total,
}));

const COLUNAS: DbGridCol<ItemEx>[] = [
  { key: "cod", label: "Código", w: 96, render: (r) => <span className="ped-cod">{r.cod}</span> },
  { key: "produto", label: "Produto", w: 280, flex: true, footer: "Total dos itens" },
  { key: "qtd", label: "Qtd", w: 64, align: "right" },
  { key: "tabela", label: "Tabela", w: 96, align: "right" },
  {
    key: "camada",
    label: "Camada",
    w: 96,
    render: (r) => (
      <span
        className={
          r.camada === "Líquido"
            ? "ped-camada ped-camada--menor"
            : r.camada === "Especial"
              ? "ped-camada ped-camada--especial"
              : "ped-camada"
        }
      >
        {r.camada}
      </span>
    ),
  },
  { key: "desc", label: "Desc. %", w: 80, align: "right" },
  { key: "final", label: "Preço final", w: 108, align: "right" },
  { key: "total", label: "Total", w: 112, align: "right", footer: "3.132,08" },
];

const SECOES = [
  { id: "ped-cab", rotulo: "Cabeçalho" },
  { id: "ped-desc", rotulo: "Descontos" },
  { id: "ped-itens", rotulo: "Itens" },
  { id: "ped-totais", rotulo: "Totais" },
];

function faixaDoEstado(estado: Estado): {
  tom: PedFaixaTom;
  vivo?: boolean;
  texto: string;
  acoes?: React.ReactNode;
} {
  switch (estado) {
    case "salvando":
      return { tom: "neutro", vivo: true, texto: "Gravando o rascunho…" };
    case "recuperar":
      return {
        tom: "aviso",
        texto: "Há um rascunho deste pedido de ontem, 17:42. Recuperar ou descartar?",
        acoes: (
          <>
            <PedPill cheia>Recuperar</PedPill>
            <PedPill>Descartar</PedPill>
          </>
        ),
      };
    case "conflito":
      return {
        tom: "aviso",
        texto:
          "Outra janela alterou este pedido depois de você abrir. Recarregue para não perder o que ela fez.",
        acoes: <PedPill cheia>Recarregar</PedPill>,
      };
    case "erro":
      return {
        tom: "risco",
        texto: "Sem conexão: o rascunho fica no aparelho e é enviado quando a rede voltar.",
        acoes: <PedPill>Tentar agora</PedPill>,
      };
    default:
      return {
        tom: "ok",
        texto: "Rascunho salvo às 14:32. Nada se perde se você fechar a janela.",
      };
  }
}

function PedPreviaPage() {
  if (!PREVIA_LIGADA) return <div className="p-6">Indisponível.</div>;
  return <Previa />;
}

function Previa() {
  const { estado } = Route.useSearch();
  const [ativo, setAtivo] = React.useState(SECOES[0].id);
  const faixa = faixaDoEstado(estado);

  const ir = (id: string) => {
    setAtivo(id);
    document.getElementById(id)?.scrollIntoView({ block: "nearest", behavior: "auto" });
  };

  return (
    <div className="min-h-dvh bg-[#05090b] p-0">
      {/* A janela MDI útil em 1366x768 = 689px de altura (768 − 49 de header − 30 de taskbar). */}
      <PedRaiz className="h-[min(689px,100dvh)] w-full overflow-hidden" data-testid="ped-previa">
        <PedJanela>
          <PedTopo
            titulo="Pedido *novo*"
            numero="RASCUNHO · sem número"
            selo={<PedFicticio>Dado fictício · prévia</PedFicticio>}
          >
            <PedPill>Fechar</PedPill>
            <PedPill cheia>Transmitir</PedPill>
          </PedTopo>
          <PedFaixa tom={faixa.tom} vivo={faixa.vivo} acoes={faixa.acoes}>
            {faixa.texto}
          </PedFaixa>
          <div className="ped-corpo">
            <PedNav itens={SECOES} ativo={ativo} onIr={ir} />
            <div className="ped-miolo">
              <PedSecao
                id="ped-cab"
                tom="claro"
                titulo="Cabeçalho do pedido"
                dica={<PedSelo tom="ok">Tabela vigente</PedSelo>}
              >
                <div className="ped-cab">
                  <PedParte rotulo="Cliente" nome="Ferragens Exemplo Ltda">
                    <span className="ped-cod">00.000.000/0001-00</span>
                    <span>Cidade Exemplo / UF</span>
                  </PedParte>
                  <PedParte rotulo="Indústria" nome="Indústria Exemplo">
                    <span className="ped-cod">EX-IND</span>
                    <span>Tabela Padrão 2026</span>
                  </PedParte>
                  <PedCampos colunas={2}>
                    <PedCampo rotulo="Pagamento" valor="30/60/90 dias" />
                    <PedCampo rotulo="Frete" valor="CIF" />
                  </PedCampos>
                </div>
              </PedSecao>

              <PedSecao
                id="ped-desc"
                tom="teal"
                titulo="Cascata de descontos"
                dica="D1 a D9 (aplicados pelo servidor)"
              >
                <PedDescontos
                  valores={["5,00", "3,00", "0,00", "0,00", "0,00", "0,00", "0,00", "0,00", "0,00"]}
                  adicional="0,00"
                  especial="0,00"
                />
              </PedSecao>

              <PedSecao id="ped-itens" titulo="Itens do pedido" dica="9 itens" cresce semCorpo>
                <PedGrade>
                  <DbGrid<ItemEx>
                    cols={COLUNAS}
                    rows={ITENS}
                    rowKey={(r) => r.id}
                    storageKey={chaveGrade("pedido-itens-previa")}
                    rowHeight={28}
                    ariaLabel="Itens do pedido"
                    headerClassName="ped-grade__cab"
                    footerClassName="ped-grade__rod"
                  />
                </PedGrade>
              </PedSecao>

              <section id="ped-totais" aria-label="Totais">
                <PedTotais
                  itens={[
                    { rotulo: "Itens", valor: "9" },
                    { rotulo: "Quantidade", valor: "174" },
                    { rotulo: "Bruto", valor: "R$ 3.344,20" },
                    { rotulo: "Descontos", valor: "R$ 212,12" },
                    { rotulo: "Total do pedido", valor: "R$ 3.132,08", destaque: true },
                  ]}
                />
              </section>
            </div>
          </div>
        </PedJanela>
      </PedRaiz>
    </div>
  );
}
