import * as React from "react";
import "./painel/bi-painel.css";
import { useTema } from "./painel/canvas/tema";

/**
 * Raiz do BI para as janelas MDI que NÃO são o painel de 8 abas (Radar de Vendas, Evolução das vendas — BI
 * rodada 2, R1). Põe a janela sob `.bi-raiz`: os tokens `--bi-*` e o tema projetor passam a valer nela. Importa o CSS
 * do painel (a janela pode abrir sem o painel ter sido aberto antes) e lê o tema do store compartilhado (`canvas/tema.ts`):
 * a janela segue a escolha feita no painel e renderiza o `data-tema` ela mesma, sem depender de quem abriu primeiro.
 * Sem interruptor aqui — o interruptor mora no painel.
 */
export function BiRaiz({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const { tema } = useTema();
  return (
    <div className={`bi-raiz h-full min-h-0 w-full ${className}`.trim()} data-tema={tema}>
      {children}
    </div>
  );
}
