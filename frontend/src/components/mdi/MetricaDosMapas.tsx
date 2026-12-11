import * as React from "react";
import "./bi/painel/bi-painel.css";
import { useTema } from "./bi/painel/canvas/tema";
import { ChaveDeMetrica } from "./bi/painel/canvas/components/ChaveDeMetrica";
import { SeloDeMetrica } from "./bi/painel/canvas/components/SeloDeMetrica";
import type { SeloDaJanela } from "@/lib/metricasDosMapas";

/**
 * O seletor "Métricas" e o selo do BI levados às janelas de mapa (E3a, D-M-01). O `ChaveDeMetrica` e o `SeloDeMetrica`
 * nasceram sob `.bi-raiz` (tokens `--bi-*`): aqui eles ficam num invólucro `.bi-raiz` do tamanho do conteúdo, que só
 * empresta os tokens e não pinta fundo nenhum. O componente é o MESMO (nada foi copiado): a escolha (`useMetrica`) é uma só
 * no sistema todo e fica lembrada.
 */
function Involucro({ children }: { children: React.ReactNode }) {
  const { tema } = useTema();
  return (
    <span className="bi-raiz inline-flex shrink-0 items-center" data-tema={tema}>
      {children}
    </span>
  );
}

/** O seletor Valores · Peças · Pedidos, no topo da janela de mapa. */
export function ChaveDeMetricaMapa() {
  return (
    <Involucro>
      <ChaveDeMetrica />
    </Involucro>
  );
}

/** O selo "Em valores" / "Em peças" / "Conta clientes": o número ao lado não segue o seletor Métricas, e o selo diz por quê. */
export function SeloDoMapa({
  selo,
  soIcone,
}: {
  selo: SeloDaJanela | undefined | null;
  /** Só o ícone (cartão estreito); o texto completo fica no title e no aria. */
  soIcone?: boolean;
}) {
  if (!selo) return null;
  return (
    <Involucro>
      <SeloDeMetrica selo={selo} {...(soIcone ? { soIcone: true } : {})} />
    </Involucro>
  );
}
