import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";
import { FileSpreadsheet, Printer } from "lucide-react";
import { FechBotao, FechFicticio, FechRaiz, FechTopo } from "@/components/mdi/fech/FechKit";
import { DocumentoDoFechamentoView } from "@/components/mdi/fech/FechDocumento";
import { DOCUMENTO_FICTICIO } from "@/components/mdi/fech/previa/documentoFicticio";
import type { DocumentoDoFechamento, SecaoDoDocumento } from "@/lib/fechamentoDocumento";

/* PRÉVIA DE DESENVOLVIMENTO da identidade `.fech-raiz` (F9b-casca, 28/11/2026). Fora do menu, não chama API, DADO
   FICTÍCIO E ANÔNIMO (cliente, indústria e vendedor por código; nada aqui é de empresa real). Só existe em DEV (ou
   VITE_FECH_PREVIA=1 em build de medição local — NUNCA no deploy).
   ?aba=retrato|valor|l1|l2|l2b|l3|l4|l5|vend|nao-medido  ·  ?escopo=rep (sem meta e sem o recorte por vendedor). */

const ABAS: SecaoDoDocumento[] = [
  "retrato",
  "valor",
  "l1",
  "l2",
  "l2b",
  "l3",
  "l4",
  "l5",
  "vend",
  "nao-medido",
];

export const Route = createFileRoute("/fech-previa")({
  validateSearch: (
    s: Record<string, unknown>,
  ): { aba: SecaoDoDocumento; escopo: "gestor" | "rep" } => ({
    aba: ABAS.includes(s.aba as SecaoDoDocumento) ? (s.aba as SecaoDoDocumento) : "retrato",
    escopo: s.escopo === "rep" ? "rep" : "gestor",
  }),
  head: () => ({ meta: [{ title: "Fechamento — prévia da identidade" }] }),
  component: FechPreviaPage,
});

const PREVIA_LIGADA = import.meta.env.DEV || import.meta.env.VITE_FECH_PREVIA === "1";

/** O mesmo documento visto pelo REP: o servidor não manda meta, lista 4 nem o recorte por vendedor (D-PF-03/08). */
function comoRep(d: DocumentoDoFechamento): DocumentoDoFechamento {
  return {
    ...d,
    cabecalho: { ...d.cabecalho, escopo: "rep" },
    retrato: { ...d.retrato, cartoes: d.retrato.cartoes.filter((c) => c.id !== "meta") },
    porIndustria: {
      ...d.porIndustria,
      linhas: d.porIndustria.linhas.map(({ meta: _m, pctMeta: _p, falta: _f, ...l }) => l),
    },
    porVendedor: null,
    listas: { ...d.listas, abaixoDaMeta: null },
  };
}

function FechPreviaPage() {
  if (!PREVIA_LIGADA) return <div className="p-6">Indisponível.</div>;
  return <Previa />;
}

function Previa() {
  const { aba, escopo } = Route.useSearch();
  const doc = React.useMemo(
    () => (escopo === "rep" ? comoRep(DOCUMENTO_FICTICIO) : DOCUMENTO_FICTICIO),
    [escopo],
  );
  const c = doc.cabecalho;
  return (
    /* Emula a janela MAXIMIZADA no MDI: trilho de 64px à esquerda, header de 49px, dock de 30px, margem de 12px e a
       barra de título de 32px — em 1366×768 a janela útil fica com 633px de altura (lib/mdiGeometria.ts). */
    <div className="min-h-dvh bg-[#0b1013] pl-[76px] pr-3 pt-[61px]">
      <div
        className="flex flex-col overflow-hidden rounded-lg border border-[#2a3a3c]"
        style={{ height: "calc(100dvh - 103px)" }}
        data-testid="fech-previa"
      >
        <div className="flex h-8 shrink-0 items-center bg-[#1b252c] px-3 text-[12px] font-semibold text-[#d5e0e5]">
          Fechamento do mês
        </div>
        <FechRaiz janela className="min-h-0 flex-1">
          <FechTopo
            titulo={c.titulo}
            empresa={c.empresa}
            subtitulo={c.subtitulo}
            selo={<FechFicticio>Dado fictício · prévia</FechFicticio>}
          >
            <FechBotao chassi>
              <FileSpreadsheet className="h-4 w-4" aria-hidden /> Excel
            </FechBotao>
            <FechBotao chassi>
              <Printer className="h-4 w-4" aria-hidden /> Imprimir
            </FechBotao>
          </FechTopo>
          <DocumentoDoFechamentoView key={`${escopo}-${aba}`} doc={doc} inicial={aba} />
        </FechRaiz>
      </div>
    </div>
  );
}
