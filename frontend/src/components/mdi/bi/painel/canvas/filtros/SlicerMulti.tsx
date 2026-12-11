import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, type LucideIcon } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { norm } from "../../engine/format";
import { MIN_BUSCA, type DimDeOpcoes, type ItemDeOpcao } from "../../filtros/consultas";
import { AVISO_DA_LINHA, rotuloDaLinha } from "../../filtros/linhas";
import type { FiltroGlobal } from "../../filtros/tipos";
import type { Servicos } from "../servicos";
import { MONO, T, mix } from "../tokens";
import type { DimComNome } from "./useRotulos";

export const DEBOUNCE_MS = 350;

/** O que cada slicer diz de si: nome do botão, substantivo do vazio, se a lista abre cheia. */
export const DEF_DO_SLICER: Record<
  DimDeOpcoes,
  { rotulo: string; plural: string; abreCheio: boolean }
> = {
  industria: { rotulo: "Indústria", plural: "indústria", abreCheio: true },
  cliente: { rotulo: "Cliente", plural: "cliente", abreCheio: false },
  vendedor: { rotulo: "Vendedor", plural: "vendedor", abreCheio: true },
  uf: { rotulo: "UF", plural: "UF", abreCheio: true },
  rede: { rotulo: "Rede", plural: "rede", abreCheio: true },
  linha: { rotulo: "Linha", plural: "linha", abreCheio: true },
};

type Valor = number | string;
const NUMERICAS: DimDeOpcoes[] = ["industria", "cliente", "vendedor"];

interface Props {
  dim: DimDeOpcoes;
  icone: LucideIcon;
  filtro: FiltroGlobal;
  servicos: Servicos;
  /** Nome de um id vindo do filtro (undefined = ainda não chegou). */
  rotuloDe: (dim: DimComNome, id: number) => string | undefined;
  onAplicar: (valores: Valor[], rotulos: Record<string, string>) => void;
}

type Lista =
  | { estado: "inicial" }
  | { estado: "carregando" }
  | { estado: "erro"; erro: string }
  | { estado: "pronto"; itens: ItemDeOpcao[]; truncado: boolean };

const rotuloDoItem = (i: ItemDeOpcao) => (i.inativa ? `${i.l} (inativa)` : i.l);

/**
 * Slicer de multi-seleção. Teclado: ↑↓ move, Espaço marca (com a busca vazia), Enter APLICA, Esc cancela. A seleção
 * é um rascunho: só vira filtro AO FECHAR (clique fora, Enter, Tab para fora), numa única mudança. Esc descarta.
 */
export const SlicerMulti: React.FC<Props> = ({
  dim,
  icone: Icone,
  filtro,
  servicos,
  rotuloDe,
  onAplicar,
}) => {
  const def = DEF_DO_SLICER[dim];
  const numerica = NUMERICAS.includes(dim);
  const aplicados = (filtro[dim] ?? []) as Valor[];
  const nAplicados = aplicados.length;

  const nomeAplicado = (v: Valor) =>
    numerica
      ? rotuloDe(dim as DimComNome, v as number)
      : dim === "linha"
        ? rotuloDaLinha(String(v))
        : String(v);
  const valorDoBotao =
    nAplicados === 0
      ? "Todas"
      : nAplicados === 1
        ? (nomeAplicado(aplicados[0]!) ?? "…")
        : String(nAplicados);
  const todos = dim === "cliente" || dim === "vendedor" ? "Todos" : "Todas";
  const textoDoValor = nAplicados === 0 ? todos : valorDoBotao;

  const [aberto, setAberto] = useState(false);
  const [sel, setSel] = useState<Map<string, string>>(new Map());
  const [busca, setBusca] = useState("");
  const [lista, setLista] = useState<Lista>({ estado: "inicial" });
  const [destaque, setDestaque] = useState("");
  const cancelar = useRef(false);
  const base = useRef<{ itens: ItemDeOpcao[]; truncado: boolean } | null>(null);
  const pedido = useRef(0);

  const termo = busca.trim().length >= MIN_BUSCA ? busca.trim() : "";

  const abrir = () => {
    cancelar.current = false;
    const m = new Map<string, string>();
    for (const v of aplicados) m.set(String(v), nomeAplicado(v) ?? String(v));
    setSel(m);
    setBusca("");
    setDestaque("");
    base.current = null;
    setLista({ estado: "inicial" });
    setAberto(true);
  };

  // Busca no servidor: ao abrir (lista cheia) e, com ≥2 letras, depois de 350 ms parado.
  // Lista completa (não truncada) filtra no cliente: não gasta consulta.
  useEffect(() => {
    if (!aberto) return;
    if (!termo && !def.abreCheio) {
      setLista({ estado: "inicial" });
      return;
    }
    if (termo && base.current && !base.current.truncado && dim !== "cliente") return;
    if (!termo && base.current) {
      setLista({ estado: "pronto", ...base.current });
      return;
    }
    const n = ++pedido.current;
    const quando = window.setTimeout(
      () => {
        setLista((p) => (p.estado === "pronto" ? p : { estado: "carregando" }));
        servicos
          .opcoes({ dim, filtro, ...(termo ? { busca: termo } : {}) })
          .then((r) => {
            if (n !== pedido.current) return;
            if (!r.dadosReais)
              return setLista({ estado: "erro", erro: "Fonte de dados indisponível." });
            if (!r.ok) return setLista({ estado: "erro", erro: r.erro });
            const pronto = { itens: r.itens, truncado: r.truncado };
            if (!termo) base.current = pronto;
            setLista({ estado: "pronto", ...pronto });
          })
          .catch(() => {
            if (n === pedido.current)
              setLista({ estado: "erro", erro: "Não consegui carregar as opções agora." });
          });
      },
      termo ? DEBOUNCE_MS : 0,
    );
    return () => window.clearTimeout(quando);
    // `filtro` e `servicos` são lidos na abertura/busca; mudá-los com a lista aberta não refaz o pedido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, termo, dim]);

  const fechar = (aplicar: boolean) => {
    setAberto(false);
    pedido.current++;
    if (!aplicar) return;
    const chaves = [...sel.keys()];
    const iguais = chaves.length === nAplicados && aplicados.every((v) => sel.has(String(v)));
    if (iguais) return;
    onAplicar(
      chaves.map((k) => (numerica ? Number(k) : k)),
      Object.fromEntries(sel),
    );
  };

  const alternar = (k: string, rotulo: string) =>
    setSel((p) => {
      const m = new Map(p);
      if (m.has(k)) m.delete(k);
      else m.set(k, rotulo);
      return m;
    });

  const itens = lista.estado === "pronto" ? lista.itens : [];
  const visiveis =
    termo || busca.trim() ? itens.filter((i) => norm(i.l).includes(norm(busca.trim()))) : itens;
  const nasVisiveis = new Set(visiveis.map((i) => String(i.k)));
  // Escolhidos que não estão na lista atual (outro recorte, outra busca) continuam visíveis e desmarcáveis.
  const fora = busca.trim() ? [] : [...sel].filter(([k]) => !nasVisiveis.has(k));

  const aoTeclar = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      fechar(true);
    } else if (e.key === " " && busca === "" && destaque) {
      e.preventDefault();
      const it = visiveis.find((i) => String(i.k) === destaque);
      const k = it ? String(it.k) : (fora.find(([c]) => c === destaque)?.[0] ?? "");
      if (k) alternar(k, it ? rotuloDoItem(it) : (sel.get(k) ?? k));
    }
  };

  const nome = `${def.rotulo}: ${textoDoValor}`;
  const ativo = nAplicados > 0;

  return (
    <Popover
      open={aberto}
      onOpenChange={(a) => {
        if (a) abrir();
        else {
          fechar(!cancelar.current);
          cancelar.current = false;
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          data-slicer={dim}
          aria-label={nAplicados > 1 ? `${nome} (${nAplicados} selecionados)` : nome}
          title={nome}
          className="flex h-8 min-w-8 max-w-[210px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-[13px] whitespace-nowrap transition-colors hover:bg-[var(--bi-card-active)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)] motion-reduce:transition-none"
          style={{
            background: ativo ? mix(T.terracotta, 14) : T.painel,
            borderColor: ativo ? mix(T.terracotta, 60) : T.borda,
            color: ativo ? T.branco : T.texto,
          }}
        >
          <Icone
            size={15}
            aria-hidden
            style={{ color: ativo ? T.terracottaClaro : T.textoFraco }}
          />
          <span className="truncate @max-[1149px]:hidden">
            <span style={{ color: T.textoFraco }}>{def.rotulo}:</span> {textoDoValor}
          </span>
          {ativo && (
            <span
              data-contagem
              className="hidden rounded-full px-1.5 text-[13px] tabular-nums @max-[1149px]:inline"
              style={{
                background: T.terracotta,
                color: "var(--bi-primary-foreground)",
                fontFamily: MONO,
              }}
            >
              {nAplicados}
            </span>
          )}
          <ChevronDown
            size={14}
            aria-hidden
            className="@max-[1279px]:hidden"
            style={{ color: T.textoFraco }}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[300px] border p-0"
        style={{ background: T.card, borderColor: T.borda, color: T.texto }}
        onEscapeKeyDown={() => {
          cancelar.current = true;
        }}
      >
        <Command
          shouldFilter={false}
          value={destaque}
          onValueChange={setDestaque}
          onKeyDown={aoTeclar}
          label={`Escolher ${def.plural}`}
          className="bg-transparent"
        >
          <div className="flex items-center border-b px-2" style={{ borderColor: T.borda }}>
            <input
              autoFocus
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder={`Buscar ${def.plural}…`}
              aria-label={`Buscar ${def.plural}`}
              className="h-9 w-full bg-transparent text-[13px] outline-none placeholder:text-[var(--bi-soft-foreground)]"
              style={{ color: T.branco }}
            />
            {lista.estado === "carregando" && (
              <Loader2
                size={14}
                aria-label="Carregando"
                className="animate-spin motion-reduce:animate-none"
              />
            )}
          </div>
          <CommandList className="max-h-[260px]">
            {lista.estado === "erro" && (
              <p role="alert" className="px-3 py-3 text-[13px]" style={{ color: T.vermelhoClaro }}>
                {lista.erro}
              </p>
            )}
            {lista.estado === "inicial" && !def.abreCheio && !termo && fora.length === 0 && (
              <p className="px-3 py-3 text-[13px]" style={{ color: T.textoFraco }}>
                Digite ao menos {MIN_BUSCA} letras para buscar {def.plural}.
              </p>
            )}
            {lista.estado === "pronto" && visiveis.length === 0 && fora.length === 0 && (
              <CommandEmpty className="px-3 py-3 text-left text-[13px]">
                Nenhuma opção de {def.plural} neste recorte.
              </CommandEmpty>
            )}
            {fora.length > 0 && (
              <CommandGroup heading="Selecionados">
                {fora.map(([k, l]) => (
                  <Linha
                    key={`s${k}`}
                    valor={k}
                    rotulo={l}
                    marcado
                    onAlternar={() => alternar(k, l)}
                  />
                ))}
              </CommandGroup>
            )}
            {visiveis.length > 0 && (
              <CommandGroup>
                {visiveis.map((i) => {
                  const k = String(i.k);
                  return (
                    <Linha
                      key={k}
                      valor={k}
                      rotulo={rotuloDoItem(i)}
                      marcado={sel.has(k)}
                      onAlternar={() => alternar(k, rotuloDoItem(i))}
                    />
                  );
                })}
              </CommandGroup>
            )}
            {lista.estado === "pronto" && lista.truncado && (
              <p className="px-3 py-2 text-[13px]" style={{ color: T.ambarClaro }}>
                Há mais resultados: refine a busca.
              </p>
            )}
          </CommandList>
          {dim === "linha" && (
            <p
              data-aviso-linha
              className="border-t px-3 py-1.5 text-[13px]"
              style={{ borderColor: T.borda, color: T.textoFraco }}
            >
              {AVISO_DA_LINHA}
            </p>
          )}
          <div
            className="flex items-center justify-between gap-2 border-t px-2 py-1.5 text-[13px]"
            style={{ borderColor: T.borda, color: T.textoFraco }}
          >
            <span>
              {sel.size === 0 ? "Nenhuma marcada" : `${sel.size} marcada${sel.size > 1 ? "s" : ""}`}
            </span>
            <span className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setSel(new Map())}
                disabled={sel.size === 0}
                className="h-8 cursor-pointer rounded-md px-2 disabled:cursor-default disabled:opacity-50"
                style={{ color: T.texto }}
              >
                Desmarcar
              </button>
              <button
                type="button"
                onClick={() => fechar(true)}
                className="h-8 cursor-pointer rounded-md px-3 font-semibold"
                style={{ background: T.terracotta, color: "var(--bi-primary-foreground)" }}
              >
                Aplicar
              </button>
            </span>
          </div>
        </Command>
      </PopoverContent>
    </Popover>
  );
};

const Linha: React.FC<{
  valor: string;
  rotulo: string;
  marcado: boolean;
  onAlternar: () => void;
}> = ({ valor, rotulo, marcado, onAlternar }) => (
  <CommandItem
    value={valor}
    onSelect={onAlternar}
    role="option"
    aria-selected={marcado}
    className="min-h-8 gap-2 text-[13px] data-[selected=true]:bg-[var(--bi-card-active)] data-[selected=true]:text-[var(--bi-foreground)]"
  >
    <span
      aria-hidden
      className="flex h-4 w-4 shrink-0 items-center justify-center rounded border"
      style={{
        borderColor: marcado ? T.terracotta : T.textoFraco,
        background: marcado ? T.terracotta : "transparent",
      }}
    >
      {marcado && <Check size={12} style={{ color: "var(--bi-primary-foreground)" }} />}
    </span>
    <span className="truncate">{rotulo}</span>
  </CommandItem>
);
