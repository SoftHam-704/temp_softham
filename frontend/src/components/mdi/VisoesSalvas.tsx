/**
 * Faixa "Minhas perguntas" do Mapa de Vendas: as perguntas que o REP salvou (um toque para voltar a elas) e o botão
 * para salvar a que está na tela. Só APRESENTAÇÃO — a regra (nome único, limite, período relativo) vive em
 * `lib/pivot/visoesSalvas.ts` e o armazenamento, na janela.
 */
import * as React from "react";
import { Bookmark, Plus, X } from "lucide-react";
import { MAX_NOME, type Visao } from "@/lib/pivot/visoesSalvas";

interface Props {
  visoes: Visao[];
  onAplicar: (v: Visao) => void;
  /** Devolve o motivo da recusa (texto para a tela) ou `null` se salvou. */
  onSalvar: (nome: string) => string | null;
  onExcluir: (id: string) => void;
  nomeSugerido: string;
  /** A pergunta na tela está pronta para ser salva (sem erro de espec). */
  podeSalvar: boolean;
}

export function VisoesSalvas({
  visoes,
  onAplicar,
  onSalvar,
  onExcluir,
  nomeSugerido,
  podeSalvar,
}: Props) {
  const [salvando, setSalvando] = React.useState(false);
  const [nome, setNome] = React.useState("");
  const [erro, setErro] = React.useState<string | null>(null);
  const [excluindo, setExcluindo] = React.useState<string | null>(null);

  const abrir = () => {
    setNome(nomeSugerido);
    setErro(null);
    setSalvando(true);
  };
  const confirmar = () => {
    const r = onSalvar(nome);
    if (r) setErro(r);
    else setSalvando(false);
  };

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-hair bg-white/[0.015] px-3 py-1.5">
      <span className="flex items-center gap-1.5 text-[12px] font-medium text-foreground/60">
        <Bookmark className="h-3.5 w-3.5" aria-hidden />
        Minhas perguntas:
      </span>

      {visoes.length === 0 && !salvando ? (
        <span className="text-[12px] text-foreground/45">
          Salve as que você repete: elas ficam aqui, sempre com o período atualizado.
        </span>
      ) : null}

      {visoes.map((v) =>
        excluindo === v.id ? (
          <span
            key={v.id}
            className="inline-flex h-8 items-center gap-1.5 rounded border border-risk/40 bg-risk/10 px-2.5 text-[12.5px]"
          >
            Excluir “{v.nome}”?
            <button
              type="button"
              onClick={() => {
                onExcluir(v.id);
                setExcluindo(null);
              }}
              className="rounded px-1.5 font-semibold text-risk hover:bg-risk/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
            >
              Sim
            </button>
            <button
              type="button"
              onClick={() => setExcluindo(null)}
              className="rounded px-1.5 text-foreground/70 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
            >
              Não
            </button>
          </span>
        ) : (
          <span
            key={v.id}
            className="inline-flex h-8 items-center rounded border border-hair bg-white/[0.04] text-[13px] hover:border-iris/40"
          >
            <button
              type="button"
              onClick={() => onAplicar(v)}
              className="h-full max-w-[220px] truncate rounded-l px-2.5 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
              title={v.nome}
            >
              {v.nome}
            </button>
            <button
              type="button"
              onClick={() => setExcluindo(v.id)}
              aria-label={`Excluir a pergunta ${v.nome}`}
              className="flex h-full w-6 items-center justify-center rounded-r text-foreground/40 hover:bg-white/10 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          </span>
        ),
      )}

      {salvando ? (
        <form
          className="ml-auto flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            confirmar();
          }}
        >
          <input
            autoFocus
            value={nome}
            maxLength={MAX_NOME}
            onChange={(e) => {
              setNome(e.target.value);
              setErro(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setSalvando(false);
            }}
            aria-label="Nome da pergunta"
            className="h-8 w-[230px] rounded border border-hair bg-white/[0.06] px-2 text-[13px] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
          />
          <button
            type="submit"
            className="h-8 rounded border border-iris/50 bg-iris/15 px-3 text-[13px] font-medium hover:bg-iris/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
          >
            Salvar
          </button>
          <button
            type="button"
            onClick={() => setSalvando(false)}
            className="h-8 rounded px-2 text-[12.5px] text-foreground/65 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
          >
            Cancelar
          </button>
          {erro ? (
            <span role="alert" className="text-[12px] text-risk">
              {erro}
            </span>
          ) : null}
        </form>
      ) : (
        <button
          type="button"
          onClick={abrir}
          disabled={!podeSalvar}
          title={
            podeSalvar
              ? "Guarda a pergunta que está na tela, com o período como você escolheu"
              : "Complete a pergunta para poder salvá-la"
          }
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded border border-hair bg-white/[0.04] px-3 text-[13px] hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Salvar esta pergunta
        </button>
      )}
    </div>
  );
}
