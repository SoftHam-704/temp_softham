import * as React from "react";
import { ExternalLink, Newspaper, Pin, Search } from "lucide-react";
import {
  CATEGORIAS,
  dataDaNoticia,
  linkSeguro,
  rotuloCategoria,
  useNoticias,
  type Noticia,
} from "@/lib/noticias";

/* ============================================================
   Novidades da SoftHam — Raspa R1 (30/11/2026). A «Central de Novidades» do V1 (`NoticiasBanner.tsx` NoticiasModal):
   o histórico das notícias que a SoftHam publica no master, com busca e categoria; as fixadas primeiro. O texto é
   mostrado como TEXTO (quebras de linha mantidas), nunca como HTML. Lista de leitura, não grade de dados: cada notícia
   é um bloco de texto corrido (sem tabela, por isso sem DbGrid).
   ============================================================ */

const LIMITE_RESUMO = 320;

export function NoticiasWindow() {
  const [busca, setBusca] = React.useState("");
  const [buscaQ, setBuscaQ] = React.useState("");
  const [categoria, setCategoria] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => setBuscaQ(busca.trim()), 300);
    return () => clearTimeout(t);
  }, [busca]);
  const q = useNoticias({ busca: buscaQ, categoria });
  const itens = q.data?.itens ?? [];

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--mdi-janela)] p-4 text-foreground">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="mr-auto min-w-0">
          <div className="flex items-center gap-1.5 text-[14px] font-semibold">
            <Newspaper className="h-4 w-4 text-iris" aria-hidden /> Novidades da SoftHam
          </div>
          <div className="text-[12px] text-muted-foreground" aria-live="polite">
            {q.isLoading
              ? "Carregando…"
              : q.isError
                ? "Não foi possível ler as notícias agora."
                : `${q.data?.total ?? 0} ${q.data?.total === 1 ? "notícia" : "notícias"}`}
          </div>
        </div>
        <div className="relative w-[260px] max-w-full">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/60"
            aria-hidden
          />
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar nas notícias…"
            aria-label="Buscar nas notícias"
            className="h-9 w-full rounded-md border border-[var(--mdi-borda)] bg-[var(--mdi-input)] pl-9 pr-3 text-[13px] text-foreground placeholder:text-foreground/50"
          />
        </div>
      </div>

      <div role="group" aria-label="Categoria" className="mb-3 flex flex-wrap gap-1.5">
        {CATEGORIAS.map((c) => (
          <button
            key={c.id || "todas"}
            type="button"
            aria-pressed={categoria === c.id}
            onClick={() => setCategoria(c.id)}
            className={`inline-flex h-8 cursor-pointer items-center rounded-md border px-3 text-[12px] ${
              categoria === c.id
                ? "border-iris/50 bg-iris/10 font-semibold text-iris"
                : "border-white/15 bg-white/[0.03] text-muted-foreground hover:bg-white/[0.08]"
            }`}
          >
            {c.rotulo}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {q.isLoading ? null : q.isError ? (
          <p role="alert" className="text-[13px] text-risk">
            Não foi possível ler as notícias agora.
          </p>
        ) : itens.length === 0 ? (
          <p className="rounded-lg border border-hair bg-white/[0.02] p-6 text-center text-[13px] text-muted-foreground">
            Nenhuma notícia {buscaQ || categoria ? "com esse filtro" : "publicada"}.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {itens.map((n) => (
              <ItemNoticia key={n.id} n={n} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ItemNoticia({ n }: { n: Noticia }) {
  const [aberto, setAberto] = React.useState(false);
  const longo = n.conteudo.length > LIMITE_RESUMO;
  const texto = aberto || !longo ? n.conteudo : `${n.conteudo.slice(0, LIMITE_RESUMO).trimEnd()}…`;
  const link = linkSeguro(n.link);
  return (
    <li className="rounded-lg border border-white/10 bg-white/[0.03] p-3.5">
      <div className="mb-1 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
        {n.pinned && (
          <span className="inline-flex items-center gap-1 font-semibold text-attention">
            <Pin className="h-3 w-3" aria-hidden /> Fixada
          </span>
        )}
        <span className="rounded border border-white/15 px-1.5 py-px uppercase tracking-wider">
          {rotuloCategoria(n.categoria)}
        </span>
        <span className="tabular-nums">{dataDaNoticia(n.data_noticia)}</span>
        {n.autor_nome && <span>· {n.autor_nome}</span>}
      </div>
      <h3 className="text-[14px] font-semibold leading-snug">{n.titulo}</h3>
      <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] [overflow-wrap:anywhere] leading-relaxed text-foreground/85">
        {texto}
      </p>
      <div className="mt-2 flex flex-wrap gap-3">
        {longo && (
          <button
            type="button"
            onClick={() => setAberto((v) => !v)}
            className="cursor-pointer text-[12px] font-semibold text-iris hover:underline"
          >
            {aberto ? "Mostrar menos" : "Ler tudo"}
          </button>
        )}
        {link && (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[12px] font-semibold text-iris hover:underline"
          >
            Abrir o link <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        )}
      </div>
    </li>
  );
}
