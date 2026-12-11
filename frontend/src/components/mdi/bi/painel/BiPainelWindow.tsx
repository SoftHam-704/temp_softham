import * as React from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import "./bi-painel.css";
import { CanvasApp } from "./canvas/CanvasApp";
import { servicosReais } from "./canvas/servicos";
import { useFonteDeDados } from "./chart/fonte";
import { lerCapacidades, pausarRede } from "./api/cliente";
import type { Capacidades } from "./api/tipos";
import { PortalBiProvider } from "./portal";

/**
 * O BI do RepOne, numa janela MDI (war game bi-janela-mdi, F3 — ESPELHO do painel aprovado em 28/10). Carregado SOB
 * DEMANDA (`React.lazy` no MdiHost): o pacote do BI só desce quando alguém abre a janela.
 *
 * - PAUSA: minimizar NÃO desmonta (o estado fica), mas nenhuma requisição NOVA sai enquanto `minimized` — os pedidos
 *   esperam e seguem quando a janela volta (`api/cliente.ts`).
 * - DISPONIBILIDADE: `/bi/painel/capacidades` diz o que a empresa pode ver; o que falta vira aviso em linguagem de
 *   produto (nunca nome de tabela ou de ferramenta).
 * - O filtro global vive em memória da janela (nunca na URL do RepOne) e "Meus gráficos" no navegador, por usuário.
 */
type Estado =
  { fase: "lendo" } | { fase: "erro"; texto: string } | { fase: "pronto"; cap: Capacidades };

const Cheia: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="bi-raiz flex h-full w-full items-center justify-center p-6 text-center">
    <div
      className="flex max-w-[520px] flex-col items-center gap-3 text-[14px]"
      style={{ color: "var(--bi-muted-foreground)" }}
    >
      {children}
    </div>
  </div>
);

function Corpo() {
  const fonte = useFonteDeDados();
  const [estado, setEstado] = React.useState<Estado>({ fase: "lendo" });

  React.useEffect(() => {
    let vivo = true;
    lerCapacidades()
      .then((r) => {
        if (!vivo) return;
        if ("ligado" in r) setEstado({ fase: "pronto", cap: r });
        else setEstado({ fase: "erro", texto: r.erro });
      })
      .catch(() => {
        if (vivo)
          setEstado({
            fase: "erro",
            texto: "Não consegui falar com o BI agora. Tente de novo em instantes.",
          });
      });
    return () => {
      vivo = false;
    };
  }, []);

  if (estado.fase === "lendo")
    return (
      <Cheia>
        <Loader2 size={22} aria-hidden className="animate-spin" />
        <span>Abrindo o BI…</span>
      </Cheia>
    );
  if (estado.fase === "erro")
    return (
      <Cheia>
        <AlertTriangle size={22} aria-hidden style={{ color: "var(--bi-amber)" }} />
        <span>{estado.texto}</span>
      </Cheia>
    );
  if (!estado.cap.disponivel)
    return (
      <Cheia>
        <AlertTriangle size={22} aria-hidden style={{ color: "var(--bi-amber)" }} />
        <span>{estado.cap.avisos[0] ?? "O BI ainda não está disponível para a sua empresa."}</span>
      </Cheia>
    );
  return <CanvasApp fonte={fonte} servicos={servicosReais} avisosDaEmpresa={estado.cap.avisos} />;
}

export default function BiPainelWindow({ minimized }: { minimized?: boolean }) {
  // Pausa a rede com a janela escondida. A limpeza solta a fila (fechar a janela nunca deixa a pausa ligada).
  React.useEffect(() => {
    pausarRede(!!minimized);
    return () => pausarRede(false);
  }, [minimized]);
  return (
    <PortalBiProvider>
      <Corpo />
    </PortalBiProvider>
  );
}
