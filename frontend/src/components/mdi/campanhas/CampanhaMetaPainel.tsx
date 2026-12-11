import * as React from "react";
import { AlertTriangle, Calculator, Loader2, RefreshCw, TrendingUp } from "lucide-react";
import type { SectionPanelProps } from "@/lib/forms/BaseForm";
import {
  brl,
  ehDeQuantidade,
  inteiroBR,
  mensagemDoServidor,
  paraMascaraBR,
  progressoDaCampanha,
  simularCampanha,
  TIPOS_CAMPANHA,
  type CampanhaRow,
  type Progresso,
  type Simulacao,
} from "@/lib/campanhas";

/* ============================================================
   Painel «Meta e andamento» da ficha de Campanha (seção sem campos — `sectionPanel` da Herança de Forms).
   - SIMULAR pede ao servidor a base (o que o cliente comprou da indústria na janela de histórico) e a meta projetada
     pela régua de dias úteis da casa. A tela só MOSTRA: a meta gravada é recalculada no servidor ao salvar.
   - Campanha gravada: o andamento (comprou × vendeu na ponta × giro, e o ritmo contra o prazo) vem de
     `/campanhas/:id/progresso`.
   Nada de número inventado: sem resposta do servidor, o painel diz isso.
   ============================================================ */

const caixa = "rounded-md border border-white/10 bg-white/[0.03] px-3 py-2";
const rotulo = "text-[12px] uppercase tracking-wide text-foreground/55";
const valor = "font-mono text-[15px] font-semibold tabular-nums text-foreground";

function Numero({ titulo, texto, dica }: { titulo: string; texto: string; dica?: string }) {
  return (
    <div className={caixa}>
      <div className={rotulo}>{titulo}</div>
      <div className={valor}>{texto}</div>
      {dica && <div className="text-[12px] text-foreground/55">{dica}</div>}
    </div>
  );
}

export function CampanhaMetaPainel({ draft, patch, isNew }: SectionPanelProps<CampanhaRow>) {
  const [sim, setSim] = React.useState<Simulacao | null>(null);
  const [prog, setProg] = React.useState<Progresso | null>(null);
  const [ocupado, setOcupado] = React.useState<"sim" | "prog" | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const tipo = TIPOS_CAMPANHA.find((t) => t.value === draft.tipo) ?? TIPOS_CAMPANHA[0];
  const qtd = ehDeQuantidade(draft.tipo);

  const simular = async () => {
    setErro(null);
    setOcupado("sim");
    try {
      setSim(await simularCampanha(draft));
    } catch (e) {
      setSim(null);
      setErro(mensagemDoServidor(e));
    } finally {
      setOcupado(null);
    }
  };

  const atualizar = React.useCallback(async () => {
    if (!draft.id) return;
    setOcupado("prog");
    try {
      setProg(await progressoDaCampanha(draft.id));
    } catch (e) {
      setProg(null);
      setErro(mensagemDoServidor(e));
    } finally {
      setOcupado(null);
    }
  }, [draft.id]);

  React.useEffect(() => {
    setSim(null);
    setProg(null);
    void atualizar();
  }, [atualizar]);

  const unidade = (n: number) => (qtd ? `${inteiroBR(n)} ${tipo.unidade}` : brl(n));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <p className="text-[12.5px] text-foreground/70">{tipo.desc}</p>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={simular}
          disabled={ocupado !== null}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-iris/40 bg-iris/10 px-3 text-[12.5px] font-semibold text-iris hover:bg-iris/20 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {ocupado === "sim" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            <Calculator className="h-3.5 w-3.5" aria-hidden />
          )}
          Simular a meta
        </button>
        {!isNew && (
          <button
            type="button"
            onClick={() => void atualizar()}
            disabled={ocupado !== null}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.05] px-3 text-[12.5px] hover:bg-white/[0.1] disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Atualizar andamento
          </button>
        )}
        <span className="text-[12px] text-foreground/55">
          A meta é recalculada pelo servidor ao salvar (enquanto a campanha estiver em Simulação).
        </span>
      </div>

      {erro && (
        <div
          role="alert"
          className="rounded-md border border-risk/30 bg-risk/[0.08] px-3 py-2 text-[12.5px] text-risk"
        >
          {erro}
        </div>
      )}

      {sim && (
        <section aria-label="Resultado da simulação" className="flex flex-col gap-2">
          {sim.alertas.map((a) => (
            <div
              key={a}
              className="flex items-start gap-2 rounded-md border border-attention/30 bg-attention/[0.08] px-3 py-2 text-[12.5px] text-attention"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {a}
            </div>
          ))}
          <div className="grid grid-cols-3 gap-2">
            <Numero
              titulo="Comprou no histórico"
              texto={brl(sim.base.valor)}
              dica={`${sim.base.dias} dias úteis · ${inteiroBR(sim.base.qtd)} un.`}
            />
            <Numero titulo="Média por dia útil" texto={brl(sim.base.mediaDiariaValor)} />
            <Numero
              titulo={`Meta (${sim.campanha.dias} dias úteis, +${sim.campanha.crescimentoPct.toLocaleString("pt-BR")}%)`}
              texto={qtd ? "digitada por você" : brl(sim.campanha.metaValor)}
              dica={
                qtd
                  ? `Projeção do histórico: ${inteiroBR(sim.campanha.metaQtd)} un.`
                  : `${brl(sim.campanha.metaDiariaValor)} por dia útil`
              }
            />
          </div>
          {!qtd && sim.campanha.verbaSugerida > 0 && (
            <div className="flex items-center gap-2 text-[12.5px] text-foreground/75">
              Verba sugerida (2% da meta):{" "}
              <b className="font-mono">{brl(sim.campanha.verbaSugerida)}</b>
              <button
                type="button"
                onClick={() => patch({ verba: paraMascaraBR(sim.campanha.verbaSugerida) })}
                className="cursor-pointer rounded border border-white/15 px-2 py-0.5 text-[12px] hover:bg-white/[0.08]"
              >
                Usar como verba
              </button>
            </div>
          )}
          {sim.escopo === "GRUPO" && sim.rede && (
            <p className="text-[12.5px] text-foreground/70">
              Somando todas as filiais da rede <b>{sim.rede}</b>.
            </p>
          )}
        </section>
      )}

      {!isNew && prog && (
        <section aria-label="Andamento da campanha" className="flex flex-col gap-2">
          <div className="flex items-center gap-2 text-[13px] font-semibold">
            <TrendingUp className="h-4 w-4 text-iris" aria-hidden /> Andamento
            {prog.atrasada && (
              <span className="rounded bg-risk/15 px-1.5 py-0.5 text-[12px] text-risk">
                atrasada
              </span>
            )}
            {prog.semReporte && (
              <span className="rounded bg-attention/15 px-1.5 py-0.5 text-[12px] text-attention">
                aguardando o reporte de sell-out
              </span>
            )}
          </div>
          <div className="grid grid-cols-4 gap-2">
            <Numero titulo="Meta" texto={prog.meta > 0 ? unidade(prog.meta) : "sem meta"} />
            <Numero titulo="Realizado" texto={unidade(prog.realizado)} dica={prog.rotulo} />
            <Numero
              titulo="Atingido"
              texto={`${prog.progressoPct.toLocaleString("pt-BR")}%`}
              dica={`do prazo correu ${prog.prazoPct.toLocaleString("pt-BR")}%`}
            />
            <Numero
              titulo="Giro (vendeu ÷ comprou)"
              texto={prog.giroPct == null ? "—" : `${prog.giroPct.toLocaleString("pt-BR")}%`}
              dica={`comprou ${brl(prog.sellIn)} · vendeu ${brl(prog.sellOut)}`}
            />
          </div>
          <div
            className="h-2 overflow-hidden rounded bg-white/[0.08]"
            role="progressbar"
            aria-valuenow={prog.progressoPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Atingido da meta"
          >
            <div
              className={`h-full ${prog.atrasada ? "bg-attention" : "bg-iris"}`}
              style={{ width: `${Math.max(0, Math.min(100, prog.progressoPct))}%` }}
            />
          </div>
          {prog.filiais > 1 && (
            <p className="text-[12px] text-foreground/55">
              Somando {prog.filiais} filiais da rede.
            </p>
          )}
        </section>
      )}

      {!sim && (isNew || (!prog && ocupado === null && !erro)) && (
        <p className="text-[12.5px] text-foreground/55">
          Escolha cliente, indústria e as datas e clique em «Simular a meta» para ver o histórico e
          a projeção.
        </p>
      )}
    </div>
  );
}
