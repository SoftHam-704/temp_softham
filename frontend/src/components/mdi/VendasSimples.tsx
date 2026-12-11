/**
 * Modo simples do "Vendas em pivot" — a porta de entrada para quem quer a RESPOSTA, não montar a pergunta.
 *
 * Seis cartões em português do dia a dia (cada um é uma pergunta pronta do pivot ou abre a janela certa), período em
 * palavras e um filtro de indústria. Nada de "linhas", "colunas", "medidas" ou "Δ". O pivot completo continua um
 * clique atrás ("Montar minha própria pergunta"). Componente só de APRESENTAÇÃO: o estado e as regras ficam na janela.
 */
import * as React from "react";
import { ArrowRight, Download, Loader2, SlidersHorizontal } from "lucide-react";
import type { IdPeriodoSimples } from "@/lib/pivot/modoSimples";

export interface CartaoSimples {
  id: string;
  titulo: string;
  dica: string;
  /** `true` = abre outra janela (não é uma pergunta do pivot): o cartão mostra a seta. */
  abreOutraJanela?: boolean;
  /** `true` = a pergunta tem período fixo (compara anos): os botões de período ficam escondidos. */
  periodoFixo?: boolean;
}

export interface PeriodoSimples {
  id: IdPeriodoSimples;
  rotulo: string;
}

interface Props {
  cartoes: CartaoSimples[];
  ativo: string | null;
  onEscolher: (id: string) => void;
  periodos: PeriodoSimples[];
  periodoAtivo: IdPeriodoSimples | null;
  onPeriodo: (id: IdPeriodoSimples) => void;
  /** Indústrias para o filtro "só de uma indústria". */
  industrias: Array<{ value: string; label: string }>;
  industria: string;
  onIndustria: (valor: string) => void;
  onAvancado: () => void;
  onExportar: () => void;
  exportando: boolean;
  podeExportar: boolean;
  /** "Letra maior" (A+): amplia a janela inteira; a janela guarda a escolha. */
  letraMaior: boolean;
  onLetraMaior: () => void;
  /** O seletor Métricas (Valores · Peças · Pedidos): a janela o monta; aqui só se encaixa ao lado dos botões. */
  metricas?: React.ReactNode;
}

export function VendasSimples({
  cartoes,
  ativo,
  onEscolher,
  periodos,
  periodoAtivo,
  onPeriodo,
  industrias,
  industria,
  onIndustria,
  onAvancado,
  onExportar,
  exportando,
  podeExportar,
  letraMaior,
  onLetraMaior,
  metricas,
}: Props) {
  const cartaoAtivo = cartoes.find((c) => c.id === ativo);
  const mostrarPeriodo = !cartaoAtivo?.periodoFixo;
  return (
    <div className="shrink-0 border-b border-hair bg-white/[0.02] px-3 py-2.5">
      <div className="grid grid-cols-3 gap-2">
        {cartoes.map((c) => {
          const ligado = c.id === ativo;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={ligado}
              onClick={() => onEscolher(c.id)}
              className={`group flex items-center gap-2 rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris ${
                ligado
                  ? "border-iris/60 bg-iris/15"
                  : "border-hair bg-white/[0.03] hover:border-iris/40 hover:bg-white/[0.07]"
              }`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold leading-tight">
                  {c.titulo}
                </span>
                <span className="block truncate text-[12px] leading-tight text-foreground/55">
                  {c.dica}
                </span>
              </span>
              {c.abreOutraJanela ? (
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-foreground/40 group-hover:text-iris"
                  aria-hidden
                />
              ) : null}
            </button>
          );
        })}
      </div>

      <p className="mt-1.5 text-[12px] text-foreground/50">
        Dica: clique nas setas <span aria-hidden>»</span> ao lado de um nome para ver o que tem
        dentro dele (os pedidos de um cliente, os itens de um pedido…).
      </p>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {mostrarPeriodo ? (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Período">
            <span className="text-[12px] font-medium text-foreground/60">Período:</span>
            {periodos.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={periodoAtivo === p.id}
                onClick={() => onPeriodo(p.id)}
                className={`h-8 rounded border px-3 text-[13px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris ${
                  periodoAtivo === p.id
                    ? "border-iris/60 bg-iris/15 font-medium text-foreground"
                    : "border-hair bg-white/[0.04] text-foreground/80 hover:bg-white/10"
                }`}
              >
                {p.rotulo}
              </button>
            ))}
          </div>
        ) : (
          <span className="text-[12px] text-foreground/55">
            Compara os 3 últimos anos, no mesmo trecho do ano.
          </span>
        )}

        <label className="flex items-center gap-1.5">
          <span className="text-[12px] font-medium text-foreground/60">Só de uma indústria:</span>
          <select
            value={industria}
            onChange={(e) => onIndustria(e.target.value)}
            className="h-8 w-[190px] rounded border border-hair bg-white/[0.04] px-2 text-[13px] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
          >
            <option value="">Todas</option>
            {industrias.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>

        <span className="ml-auto flex items-center gap-2">
          {metricas}
          <button
            type="button"
            aria-pressed={letraMaior}
            onClick={onLetraMaior}
            title={letraMaior ? "Voltar ao tamanho normal da letra" : "Letra maior"}
            className={`inline-flex h-8 items-center gap-1 rounded border px-2.5 text-[13px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris ${
              letraMaior
                ? "border-iris/60 bg-iris/15 text-foreground"
                : "border-hair bg-white/[0.04] text-foreground/80 hover:bg-white/10"
            }`}
          >
            <span aria-hidden>A+</span>
            <span className="sr-only">{letraMaior ? "Letra maior ligada" : "Letra maior"}</span>
          </button>
          <button
            type="button"
            onClick={onExportar}
            disabled={!podeExportar || exportando}
            className="inline-flex h-8 items-center gap-1.5 rounded border border-hair bg-white/[0.04] px-3 text-[13px] hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
          >
            {exportando ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Download className="h-4 w-4" aria-hidden />
            )}
            Levar para o Excel
          </button>
          <button
            type="button"
            onClick={onAvancado}
            className="inline-flex h-8 items-center gap-1.5 rounded px-2 text-[12px] text-foreground/60 underline-offset-2 hover:text-foreground hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
            Montar minha própria pergunta
          </button>
        </span>
      </div>
    </div>
  );
}
