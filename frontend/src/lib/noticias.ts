import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

/* ============================================================
   Notícias da SoftHam (Raspa R1, 30/11/2026). A fonte é a do V1: `public.noticias` do master, que a SoftHam escreve
   (`GET /noticias/recentes` = fixadas + últimos 2 dias; `GET /noticias` = o histórico). Nada aqui inventa notícia:
   sem novidade, a tela diz que não há.
   ============================================================ */

export type Noticia = {
  id: number;
  categoria: string;
  titulo: string;
  conteudo: string;
  link: string | null;
  imagem_url: string | null;
  autor_nome: string | null;
  pinned: boolean;
  data_noticia: string;
};

export const CATEGORIAS: { id: string; rotulo: string }[] = [
  { id: "", rotulo: "Todas" },
  { id: "novidade", rotulo: "Novidades" },
  { id: "release", rotulo: "Versões" },
  { id: "aviso", rotulo: "Avisos" },
  { id: "tutorial", rotulo: "Tutoriais" },
  { id: "evento", rotulo: "Eventos" },
  { id: "bastidores", rotulo: "Bastidores" },
];

const SINGULAR: Record<string, string> = {
  novidade: "Novidade",
  release: "Versão",
  aviso: "Aviso",
  tutorial: "Tutorial",
  evento: "Evento",
  bastidores: "Bastidores",
};
/** o selo da notícia (categoria desconhecida aparece como veio) */
export const rotuloCategoria = (c: string) => SINGULAR[c] ?? c;

/** «15/07/2026» (o dia da notícia; o horário não ajuda o REP). */
export function dataDaNoticia(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("pt-BR");
}

/** Só endereço http(s) vira link clicável (o texto vem do master; nada de `javascript:`). */
export function linkSeguro(link: string | null | undefined): string | null {
  return link && /^https?:\/\//i.test(link.trim()) ? link.trim() : null;
}

/** O aviso do sino: as recentes (fixadas + 2 dias). Atualiza a cada 5 min, como o V1 fazia (lá, 3 min). */
export function useNoticiasRecentes(ligado = true) {
  return useQuery({
    queryKey: ["noticias", "recentes"],
    enabled: ligado,
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
    retry: false,
    queryFn: async () => {
      const { data } = await api.get("/noticias/recentes");
      return (data?.data ?? []) as Noticia[];
    },
  });
}

export function useNoticias(f: { busca: string; categoria: string }) {
  return useQuery({
    queryKey: ["noticias", "lista", f.busca, f.categoria],
    retry: false,
    queryFn: async () => {
      const { data } = await api.get("/noticias", {
        params: { search: f.busca || undefined, categoria: f.categoria || undefined, limit: 200 },
      });
      return { itens: (data?.data ?? []) as Noticia[], total: Number(data?.total ?? 0) };
    },
  });
}
