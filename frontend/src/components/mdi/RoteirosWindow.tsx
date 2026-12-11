import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Route as RouteIcon,
  Sparkles,
  Search,
  AlertTriangle,
  List,
  Map as MapIcon,
  Info,
  Printer,
  Navigation,
  RotateCcw,
} from "lucide-react";
import { api } from "@/lib/api";
import { roleLevel, ROLE_LEVEL, useAuthStore } from "@/stores/useAuthStore";
import { gravarDaEmpresa, lerDaEmpresa } from "@/lib/armazemDaEmpresa";
import { useImpressao } from "@/components/mdi/fin/FinImpressao";
import {
  cidadesParaOTrajeto,
  linkGoogleMaps,
  marcadosIniciais,
  paradasNaOrdem,
  MAX_PARADAS_NO_MAPS,
  type ClienteDaViagem,
} from "@/lib/roteiroViagem";
import { ClientesDaViagem } from "./roteiros/ClientesDaViagem";
import { FolhaDoRoteiro } from "./roteiros/FolhaDoRoteiro";
/**
 * 🔴 O MAPA É CARREGADO TARDE, E SÓ NO CLIENTE.
 *
 * O Leaflet toca `window` no momento do import, e o TanStack Start renderiza
 * no servidor — com `import` estático, o SSR quebrava com `window is not
 * defined` e o React caía pra client rendering na ROTA INTEIRA (achado no
 * teste ao vivo, 2026-08-05; a tela funcionava, então isso passaria batido).
 *
 * Bônus: o Leaflet + CSS só entram no bundle de quem abre a vista de mapa.
 */
const RoteiroMapa = React.lazy(() =>
  import("./RoteiroMapa").then((m) => ({ default: m.RoteiroMapa })),
);

/* ============================================================
   RoteirosWindow — O ROTEIRO QUE JÁ NASCE PRONTO, E TERMINA NUMA VIAGEM.

   Substitui a janela `itinerarios-crud` (que era tela-V2 sobre backend-V1).
   Hamilton, 2026-08-05: *"esquece a remap ou qq outro, vamos desenvolver algo
   novo que impressione"*.

   ── A INVERSÃO ─────────────────────────────────────────────────────────────
   O V1 abre num formulário vazio e pede cadastro (resultado medido: 10
   itinerários em 35 tenants). Esta janela abre com os roteiros já montados.

   ── A REVISÃO DE 04/12/2026 (Hamilton: «ela ainda está confusa para o
   usuário») ────────────────────────────────────────────────────────────────
   A tela mostrava CIDADES e o representante visita CLIENTES: em BH, «186
   clientes, 12 em risco», com 3 nomes. E terminava em nada — sem papel, sem
   GPS. Agora (D-R1..D-R4, aprovadas):
   • à direita, os CLIENTES do roteiro, na ordem do trajeto, cada um com a
     situação da Carteira em risco, a última compra, quanto caiu, o telefone e
     o porquê. Os em risco entram marcados; em dia e prospecção, não;
   • os km contam só as cidades com cliente marcado;
   • saídas: imprimir o roteiro e abrir as cidades no Google Maps;
   • filtros: vendedor (só para quem vê a empresa toda) e indústria (a
     situação passa a ser a das compras dele com aquela indústria).
   Tudo só leitura: marcar aqui NÃO registra visita (as 3 tabelas de visita
   ainda convivem e nada que marque visita nasce antes de consolidá-las).

   Backend: `/roteiros/sugeridos` e `/roteiros/clientes` (roteiros.service.ts).
   ============================================================ */

type Principal = { nome: string; estado: string; valorEmRisco: number };
type Risco = {
  clientes: number;
  valorEmRisco: number;
  sangrando: number;
  principais?: Principal[];
};
type Parada = {
  ordem: number;
  cidade: string;
  uf: string;
  cidadeId: number;
  lat: number;
  lon: number;
  clientes: number;
  nuncaCompraram: number;
  esfriaram: number;
  faturamento: number;
  regiao: string | null;
  risco?: Risco;
};
type Roteiro = {
  id: string;
  nome: string;
  criterio: "regiao" | "proximidade";
  derivadoDeRegiao: boolean;
  ancora: string;
  cidades: number;
  clientes: number;
  nuncaCompraram: number;
  esfriaram: number;
  faturamento: number;
  kmEntreCidades: number;
  paradas: Parada[];
  risco?: Risco;
};
type Resp = {
  success: boolean;
  data: Roteiro[];
  meta: {
    raioKm: number;
    diasParaEsfriar: number;
    pracas: number;
    foraDoMapa: { semCidade: number; cidadeSemCoordenada: number };
    valorEmRiscoTotal?: number;
    aviso: string;
  };
};
type Opcao = { value: string; label: string };

type Ordem = "risco" | "gente";

/**
 * 🔴 Por que este valor NÃO bate com o «Risco para suas vendas» da tela inicial (achado em 04/12/2026: a home dizia
 * R$ 688 mil e esta janela R$ 1,3 mi, sem explicar). São duas contas diferentes e as duas são verdadeiras: aqui é a
 * QUEDA do semestre por cliente (churn.service.ts, todas as marcas); lá é o Radar de Vendas, que soma os pedidos que
 * deixaram de entrar nas MARCAS que cada cliente largou. O REP tem direito de saber disso sem perguntar.
 */
const AJUDA_RISCO_NAS_ROTAS =
  "Soma de quanto os clientes das rotas compraram a menos neste semestre do que no anterior, em todas as marcas. " +
  "O «Risco para suas vendas» da tela inicial é outra conta: os pedidos que deixaram de entrar nas marcas que " +
  "cada cliente largou. Por isso os dois valores são diferentes.";

/** D-R3: o gerente abre no último vendedor que escolheu (lembrado neste navegador). */
const CHAVE_VENDEDOR = "roteiros:vendedor:v1";

/** R$ 1.850.076 vira "R$ 1,9 mi". Número longo em card estreito não é dado, é ruído. */
function moneyCurto(n: number): string {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1).replace(".", ",")} mi`;
  if (v >= 1_000) return `R$ ${Math.round(v / 1_000)} mil`;
  if (v <= 0) return "—";
  return `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
}
const inteiro = (n: number) => (Number(n) || 0).toLocaleString("pt-BR");

/** Acento-insensível — "regiao" acha "REGIÃO". Mesmo `norm` do MegaMenu. */
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function lerLista(data: unknown, valor: string, rotulo: string): Opcao[] {
  const d = (data as { data?: unknown } | null)?.data ?? data;
  return (Array.isArray(d) ? (d as Record<string, unknown>[]) : [])
    .map((r) => ({
      value: String(r.value ?? r[valor] ?? ""),
      label: String(r.label ?? r[rotulo] ?? "").trim(),
    }))
    .filter((o) => o.value !== "" && o.label !== "");
}

export function RoteirosWindow() {
  const user = useAuthStore((s) => s.user);
  /* Quem vê a empresa toda (gerência para cima) escolhe o vendedor; o REP vê a carteira dele e nem vê o seletor. */
  const escolheVendedor = roleLevel(user) >= ROLE_LEVEL.manager;

  const [ordem, setOrdem] = React.useState<Ordem>("risco");
  const [query, setQuery] = React.useState("");
  const [selecionado, setSelecionado] = React.useState<string | null>(null);
  const [vista, setVista] = React.useState<"lista" | "mapa">("lista");
  const [industria, setIndustria] = React.useState("");
  const [vendedor, setVendedorBruto] = React.useState<string | null>(() => {
    try {
      return lerDaEmpresa(localStorage, CHAVE_VENDEDOR);
    } catch {
      return null;
    }
  });
  const setVendedor = React.useCallback((v: string) => {
    setVendedorBruto(v);
    try {
      gravarDaEmpresa(localStorage, CHAVE_VENDEDOR, v);
    } catch {
      /* navegador sem armazenamento: só não lembra */
    }
  }, []);

  /* Só vendedores com cliente ativo em algum roteiro, com a contagem (`/roteiros/vendedores`). Na prova de 04/12/2026
     a lista crua abria num vendedor sem nenhum cliente e a janela nascia vazia. */
  const { data: vendedores } = useQuery({
    queryKey: ["roteiros", "vendedores"],
    queryFn: async (): Promise<(Opcao & { nome: string; clientes: number })[]> => {
      const { data } = await api.get("/roteiros/vendedores");
      return ((data?.data ?? []) as { id: number; nome: string; clientes: number }[]).map((v) => ({
        value: String(v.id),
        label: `${v.nome} · ${inteiro(v.clientes)} clientes`,
        nome: v.nome,
        clientes: v.clientes,
      }));
    },
    enabled: escolheVendedor,
    staleTime: 5 * 60_000,
  });
  const { data: industrias } = useQuery({
    queryKey: ["aux", "industrias", "roteiros"],
    queryFn: async () =>
      lerLista((await api.get("/aux/industrias")).data, "for_codigo", "for_nomered"),
    staleTime: 5 * 60_000,
  });

  /* D-R3: sem escolha lembrada (ou lembrada e que não existe mais), abre no vendedor de MAIOR carteira. «""» = todos
     (também quando a empresa não tem vendedor com cliente: aí não há o que escolher). */
  React.useEffect(() => {
    if (!escolheVendedor || !vendedores) return;
    if (vendedor === "" || vendedores.some((v) => v.value === vendedor)) return;
    const maior = [...vendedores].sort((a, b) => b.clientes - a.clientes)[0];
    setVendedor(maior ? maior.value : "");
  }, [escolheVendedor, vendedores, vendedor, setVendedor]);

  const vendedorEfetivo = escolheVendedor ? (vendedor ?? "") : "";
  const filtros = React.useMemo(
    () => ({
      ...(vendedorEfetivo ? { vendedor: vendedorEfetivo } : {}),
      ...(industria ? { industria } : {}),
    }),
    [vendedorEfetivo, industria],
  );
  /* O gerente só consulta depois que o vendedor está resolvido (evita uma volta inteira com a empresa toda). */
  const pronto =
    !escolheVendedor ||
    (vendedores !== undefined && (vendedor === "" || vendedores.some((v) => v.value === vendedor)));

  const { data: resp, isLoading } = useQuery({
    // `ordem` entra na chave: são respostas diferentes do servidor (com
    // `ordem=risco` o backend calcula o churn), não uma reordenação local.
    queryKey: ["roteiros", "sugeridos", ordem, filtros],
    queryFn: async (): Promise<Resp> => {
      const { data } = await api.get("/roteiros/sugeridos", { params: { ordem, ...filtros } });
      return data as Resp;
    },
    enabled: pronto,
  });

  const roteiros = React.useMemo(() => {
    const todos = resp?.data ?? [];
    const q = norm(query.trim());
    if (!q) return todos;
    // Busca também nas PARADAS: o REP pensa "preciso ir em Ipatinga", não
    // "preciso ir no Vale do Aço".
    return todos.filter(
      (r) =>
        norm(r.nome).includes(q) ||
        norm(r.ancora).includes(q) ||
        r.paradas.some((p) => norm(p.cidade).includes(q)),
    );
  }, [resp, query]);

  // Seleção: mantém a escolha do REP enquanto ela existir na lista filtrada;
  // senão cai no primeiro. Sem isso, digitar na busca "pulava" a seleção.
  const atual = roteiros.find((r) => r.id === selecionado) ?? roteiros[0] ?? null;

  const cidadesDoAtual = atual ? atual.paradas.map((p) => p.cidadeId).join(",") : "";
  const clientesQ = useQuery({
    queryKey: ["roteiros", "clientes", cidadesDoAtual, filtros],
    queryFn: async (): Promise<{ clientes: ClienteDaViagem[]; hoje: string }> => {
      const { data } = await api.get("/roteiros/clientes", {
        params: { cidades: cidadesDoAtual, ...filtros },
      });
      return {
        clientes: (data?.data ?? []) as ClienteDaViagem[],
        hoje: String(data?.meta?.hoje ?? ""),
      };
    },
    enabled: pronto && cidadesDoAtual !== "",
  });
  const clientes = React.useMemo(() => clientesQ.data?.clientes ?? [], [clientesQ.data]);

  /* Os marcados nascem do sugerido (D-R4) a cada roteiro/filtro novo; depois são do representante. */
  const [marcados, setMarcados] = React.useState<Set<number>>(new Set());
  React.useEffect(() => setMarcados(marcadosIniciais(clientes)), [clientes]);
  const alternar = React.useCallback(
    (id: number) =>
      setMarcados((m) => {
        const n = new Set(m);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
    [],
  );

  /* A ordem e os km das cidades MARCADAS vêm do servidor (`/roteiros/trajeto`): a ordem do roteiro inteiro, aplicada a
     um subconjunto, fazia ir e voltar (prova de 04/12/2026: BH → Betim → Contagem). */
  const pedidoDoTrajeto = React.useMemo(
    () => (atual ? cidadesParaOTrajeto(atual.paradas, clientes, marcados) : []),
    [atual, clientes, marcados],
  );
  const chaveDoTrajeto = pedidoDoTrajeto.join(",");
  const trajetoQ = useQuery({
    queryKey: ["roteiros", "trajeto", chaveDoTrajeto],
    queryFn: async (): Promise<{ ordem: number[]; km: number }> => {
      const { data } = await api.get("/roteiros/trajeto", { params: { cidades: chaveDoTrajeto } });
      return data?.data as { ordem: number[]; km: number };
    },
    enabled: chaveDoTrajeto !== "",
    placeholderData: (anterior) => anterior,
  });
  /* Enquanto a resposta não é DESTE pedido, a ordem é a do pedido e os km ficam em aberto (null). */
  const trajetoValido =
    trajetoQ.data !== undefined &&
    trajetoQ.data.ordem.length === pedidoDoTrajeto.length &&
    trajetoQ.data.ordem.every((id) => pedidoDoTrajeto.includes(id));
  const paradasDaViagem = React.useMemo(
    () =>
      atual
        ? paradasNaOrdem(atual.paradas, trajetoValido ? trajetoQ.data!.ordem : pedidoDoTrajeto)
        : [],
    [atual, trajetoValido, trajetoQ.data, pedidoDoTrajeto],
  );
  const kmViagem: number | null = !pedidoDoTrajeto.length
    ? 0
    : trajetoValido
      ? trajetoQ.data!.km
      : null;
  const qtdMarcados = clientes.filter((c) => marcados.has(c.clienteId)).length;

  const meta = resp?.meta;
  const riscoTotal = meta?.valorEmRiscoTotal ?? 0;
  const foraDoMapa =
    (meta?.foraDoMapa.semCidade ?? 0) + (meta?.foraDoMapa.cidadeSemCoordenada ?? 0);
  const clientesCobertos = roteiros.reduce((s, r) => s + r.clientes, 0);

  const nomeVendedor = vendedorEfetivo
    ? (vendedores?.find((v) => v.value === vendedorEfetivo)?.nome ?? "")
    : escolheVendedor
      ? "Todos os vendedores"
      : "";
  const nomeIndustria = industria
    ? (industrias?.find((i) => i.value === industria)?.label ?? "")
    : "";

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--mdi-janela)] text-foreground">
      {/* ── Cabeçalho: título, filtros e o resumo numa linha ─────────── */}
      <div className="shrink-0 border-b border-white/10 bg-[oklch(0.155_0.02_220)] px-5 pb-3 pt-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-display text-[22px] leading-tight text-foreground">
              Itinerários de Visita
            </h1>
            <p className="mt-0.5 text-[12.5px] text-foreground/65">
              Escolha a viagem à esquerda; à direita, quem visitar em cada cidade.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {escolheVendedor && (
              <Seletor
                rotulo="Vendedor"
                valor={vendedorEfetivo}
                onChange={setVendedor}
                opcoes={[{ value: "", label: "Todos os vendedores" }, ...(vendedores ?? [])]}
              />
            )}
            <Seletor
              rotulo="Indústria"
              valor={industria}
              onChange={setIndustria}
              opcoes={[{ value: "", label: "Todas as indústrias" }, ...(industrias ?? [])]}
            />
            <div className="relative w-[200px]">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/50"
                aria-hidden
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar rota ou cidade…"
                aria-label="Buscar rota ou cidade"
                className="h-8 w-full rounded-md border border-white/15 bg-white/[0.04] pl-9 pr-3 text-[13px] text-foreground placeholder:text-foreground/40 focus:border-iris focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="mt-2.5 flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/65">
            {isLoading || !pronto ? (
              "Montando os roteiros…"
            ) : (
              <>
                <span className="font-semibold text-risk">{moneyCurto(riscoTotal)}</span> a menos
                que no semestre anterior
                {industria && nomeIndustria ? ` nas compras da ${nomeIndustria}` : ""}{" "}
                <span
                  title={AJUDA_RISCO_NAS_ROTAS}
                  aria-label={AJUDA_RISCO_NAS_ROTAS}
                  className="inline-flex cursor-help align-[-2px] text-foreground/45"
                >
                  <Info className="h-3.5 w-3.5" aria-hidden />
                </span>{" "}
                · {inteiro(clientesCobertos)} clientes em {inteiro(meta?.pracas ?? 0)} cidades ·{" "}
                {inteiro(roteiros.length)} roteiros
              </>
            )}
          </p>
          <span className="text-[12px] text-foreground/50">Ordenar</span>
          <BotaoOrdem
            ativo={ordem === "risco"}
            onClick={() => setOrdem("risco")}
            label="Dinheiro em risco"
          />
          <BotaoOrdem
            ativo={ordem === "gente"}
            onClick={() => setOrdem("gente")}
            label="Número de clientes"
          />
          <span className="mx-1 h-4 w-px bg-white/10" aria-hidden />
          <BotaoVista
            ativo={vista === "lista"}
            onClick={() => setVista("lista")}
            icon={List}
            label="Lista"
          />
          <BotaoVista
            ativo={vista === "mapa"}
            onClick={() => setVista("mapa")}
            icon={MapIcon}
            label="Mapa"
          />
        </div>
      </div>

      {/* ── Corpo: roteiros à esquerda, a viagem à direita ────────────── */}
      <div className="flex min-h-0 flex-1">
        <div className="w-[290px] shrink-0 overflow-y-auto border-r border-white/10">
          {(isLoading || !pronto) && (
            <div className="px-4 py-6 text-[12.5px] text-foreground/50">
              Cruzando carteira, cidades e histórico…
            </div>
          )}
          {!isLoading && pronto && !roteiros.length && (
            <div className="px-4 py-6 text-[12.5px] text-foreground/50">
              {query ? `Nenhum roteiro bate com “${query}”.` : "Nenhum cliente ativo com cidade."}
            </div>
          )}
          {roteiros.map((r) => (
            <LinhaRoteiro
              key={r.id}
              roteiro={r}
              ativo={atual?.id === r.id}
              mostrarRisco={ordem === "risco"}
              onClick={() => setSelecionado(r.id)}
            />
          ))}
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          {atual ? (
            <>
              <CabecalhoDaViagem roteiro={atual} />
              {vista === "mapa" ? (
                <div className="min-h-0 flex-1">
                  <React.Suspense
                    fallback={
                      <div className="flex h-full items-center justify-center text-[12.5px] text-foreground/45">
                        Carregando o mapa…
                      </div>
                    }
                  >
                    <RoteiroMapa
                      paradas={paradasDaViagem.length ? paradasDaViagem : atual.paradas}
                      kmTotal={paradasDaViagem.length ? (kmViagem ?? 0) : atual.kmEntreCidades}
                      mostrarRisco
                    />
                  </React.Suspense>
                </div>
              ) : (
                <ClientesDaViagem
                  paradas={atual.paradas}
                  clientes={clientes}
                  marcados={marcados}
                  onAlternar={alternar}
                  isLoading={clientesQ.isLoading}
                  erro={
                    clientesQ.isError ? "Não foi possível carregar os clientes desta viagem." : null
                  }
                />
              )}
              <BarraDaViagem
                roteiro={atual}
                paradas={paradasDaViagem}
                clientesMarcados={clientes.filter((c) => marcados.has(c.clienteId))}
                qtdMarcados={qtdMarcados}
                km={kmViagem}
                hoje={clientesQ.data?.hoje ?? ""}
                recorte={[nomeVendedor, nomeIndustria].filter(Boolean).join(" · ")}
                onVoltarAoSugerido={() => setMarcados(marcadosIniciais(clientes))}
              />
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-[12.5px] text-foreground/45">
              {isLoading ? "" : "Selecione um roteiro"}
            </div>
          )}
        </div>
      </div>

      {/* ── Rodapé: a limitação, dita em voz alta ─────────────────────── */}
      <div className="shrink-0 border-t border-white/10 bg-[oklch(0.155_0.02_220)] px-5 py-1.5">
        <p className="text-[12px] leading-relaxed text-foreground/45">
          Distâncias entre <strong className="text-foreground/60">cidades</strong> (centro do
          município), em linha reta. Marcar um cliente aqui não registra visita.
          {foraDoMapa > 0 && (
            <>
              {" "}
              <AlertTriangle className="mb-0.5 inline h-3 w-3 text-attention" aria-hidden />{" "}
              {inteiro(foraDoMapa)} clientes ativos ficaram de fora por não ter cidade na ficha.
            </>
          )}
        </p>
      </div>
    </div>
  );
}

/** Título da viagem + o conselho da IRIS (a mesma leitura do `/iris/environment?q=rota`). */
function CabecalhoDaViagem({ roteiro: r }: { roteiro: Roteiro }) {
  const paradaCritica = React.useMemo(
    () =>
      [...r.paradas].sort((a, b) => (b.risco?.valorEmRisco ?? 0) - (a.risco?.valorEmRisco ?? 0))[0],
    [r],
  );
  const clienteCritico = paradaCritica?.risco?.principais?.[0] ?? null;
  return (
    <div className="shrink-0 border-b border-white/10 px-5 py-2.5">
      <div className="flex items-baseline gap-2">
        <RouteIcon className="h-4 w-4 shrink-0 self-center text-iris" aria-hidden />
        <h2 className="text-[16px] font-semibold text-foreground">{r.nome}</h2>
        <span className="text-[12px] tabular-nums text-foreground/50">
          {inteiro(r.cidades)} {r.cidades === 1 ? "cidade" : "cidades"} · {inteiro(r.clientes)}{" "}
          {r.clientes === 1 ? "cliente" : "clientes"}
        </span>
      </div>
      {clienteCritico && clienteCritico.valorEmRisco > 0 && (
        <p className="mt-1 flex items-start gap-1.5 text-[12.5px] leading-relaxed text-foreground/70">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-iris" aria-hidden />
          <span>
            <span className="font-semibold text-foreground">IRIS diz</span> — o peso está em{" "}
            <span className="font-semibold text-foreground">{paradaCritica.cidade}</span>, por causa
            do {clienteCritico.nome}:{" "}
            <span className="font-semibold text-risk">
              {moneyCurto(clienteCritico.valorEmRisco)}
            </span>{" "}
            a menos que no semestre anterior.
          </span>
        </p>
      )}
    </div>
  );
}

/** O fim da viagem: quantos, quantos km, e as duas saídas (papel e GPS). */
function BarraDaViagem({
  roteiro,
  paradas,
  clientesMarcados,
  qtdMarcados,
  km,
  hoje,
  recorte,
  onVoltarAoSugerido,
}: {
  roteiro: Roteiro;
  paradas: Roteiro["paradas"];
  clientesMarcados: ClienteDaViagem[];
  qtdMarcados: number;
  /** null = o trajeto destas cidades ainda está sendo calculado no servidor. */
  km: number | null;
  hoje: string;
  recorte: string;
  onVoltarAoSugerido: () => void;
}) {
  const { imprimindo, imprimir } = useImpressao();
  const maps = linkGoogleMaps(paradas);
  const nada = qtdMarcados === 0;
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-white/10 bg-white/[0.02] px-5 py-2">
      <p className="min-w-0 flex-1 truncate text-[13px] text-foreground/80">
        {nada ? (
          "Nenhum cliente marcado."
        ) : (
          <>
            <span className="font-semibold text-foreground">{inteiro(qtdMarcados)}</span>{" "}
            {qtdMarcados === 1 ? "cliente" : "clientes"} em{" "}
            <span className="font-semibold text-foreground">{inteiro(paradas.length)}</span>{" "}
            {paradas.length === 1 ? "cidade" : "cidades"}
            {km === null ? (
              <span className="text-foreground/50"> · calculando o trajeto…</span>
            ) : (
              km > 0 && (
                <>
                  {" "}
                  · <span className="tabular-nums">{inteiro(km)} km</span>{" "}
                  <span className="text-foreground/50">em linha reta</span>
                </>
              )
            )}
          </>
        )}
      </p>
      <button
        type="button"
        onClick={onVoltarAoSugerido}
        title="Volta a marcar só os clientes em risco"
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/12 px-2.5 text-[12.5px] text-foreground/70 hover:bg-white/[0.05] hover:text-foreground"
      >
        <RotateCcw className="h-3.5 w-3.5" aria-hidden />
        Voltar ao sugerido
      </button>
      <button
        type="button"
        onClick={imprimir}
        disabled={nada}
        title="Imprimir o roteiro (ou salvar em PDF), só com os clientes marcados"
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[12.5px] font-semibold text-foreground hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Printer className="h-3.5 w-3.5" aria-hidden />
        Imprimir roteiro
      </button>
      <a
        href={maps.url ?? undefined}
        target="_blank"
        rel="noopener noreferrer"
        aria-disabled={!maps.url}
        onClick={(e) => {
          if (!maps.url) e.preventDefault();
        }}
        title={
          maps.cortadas > 0
            ? `O Google Maps aceita poucas paradas num link: vão as ${MAX_PARADAS_NO_MAPS} primeiras cidades; ficam ${maps.cortadas} de fora.`
            : "Abre as cidades marcadas no Google Maps, na ordem do trajeto. Só os nomes das cidades saem do RepOne."
        }
        className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-[12.5px] font-semibold ${
          maps.url
            ? "border-iris/40 bg-iris/10 text-iris hover:bg-iris/20"
            : "pointer-events-none border-white/10 text-foreground/40"
        }`}
      >
        <Navigation className="h-3.5 w-3.5" aria-hidden />
        Google Maps{maps.cortadas > 0 ? ` (${MAX_PARADAS_NO_MAPS} primeiras)` : ""}
      </a>
      {imprimindo && (
        <FolhaDoRoteiro
          titulo={roteiro.nome}
          subtitulo={[
            recorte,
            `${inteiro(qtdMarcados)} clientes em ${inteiro(paradas.length)} cidades`,
          ]
            .filter(Boolean)
            .join(" · ")}
          hoje={hoje}
          paradas={paradas}
          clientes={clientesMarcados}
          km={km ?? 0}
        />
      )}
    </div>
  );
}

function Seletor({
  rotulo,
  valor,
  onChange,
  opcoes,
}: {
  rotulo: string;
  valor: string;
  onChange: (v: string) => void;
  opcoes: Opcao[];
}) {
  return (
    <label className="flex items-center gap-1.5 text-[12px] text-foreground/55">
      {rotulo}
      <select
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 max-w-[190px] rounded-md border border-white/15 bg-[oklch(0.19_0.02_220)] px-2 text-[13px] text-foreground focus:border-iris focus:outline-none"
      >
        {opcoes.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function BotaoOrdem({
  ativo,
  onClick,
  label,
}: {
  ativo: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      className={`rounded-md border px-2.5 py-1 text-[12px] transition-colors duration-200 ease-[cubic-bezier(.2,.8,.2,1)] ${
        ativo
          ? "border-iris/40 bg-iris/10 text-iris"
          : "border-white/12 bg-white/[0.02] text-foreground/55 hover:text-foreground/80"
      }`}
    >
      {label}
    </button>
  );
}

function BotaoVista({
  ativo,
  onClick,
  icon: Icon,
  label,
}: {
  ativo: boolean;
  onClick: () => void;
  icon: React.ElementType;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      title={label}
      className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-[12px] transition-colors duration-200 ease-[cubic-bezier(.2,.8,.2,1)] ${
        ativo
          ? "border-iris/40 bg-iris/10 text-iris"
          : "border-white/12 bg-white/[0.02] text-foreground/55 hover:text-foreground/80"
      }`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {label}
    </button>
  );
}

function LinhaRoteiro({
  roteiro: r,
  ativo,
  mostrarRisco,
  onClick,
}: {
  roteiro: Roteiro;
  ativo: boolean;
  mostrarRisco: boolean;
  onClick: () => void;
}) {
  const risco = r.risco?.valorEmRisco ?? 0;
  const emRisco = r.risco?.clientes ?? 0;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={ativo || undefined}
      className={`w-full border-b border-white/[0.06] px-4 py-2.5 text-left transition-colors duration-200 ease-[cubic-bezier(.2,.8,.2,1)] ${
        ativo ? "bg-iris/[0.07]" : "hover:bg-white/[0.03]"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-foreground">
          {r.nome}
        </span>
        {/* A procedência do agrupamento — o REP tem direito de saber POR QUE
            aquelas cidades estão juntas. */}
        {r.derivadoDeRegiao && (
          <span
            className="shrink-0 rounded border border-iris/30 bg-iris/10 px-1.5 py-px text-[12px] font-semibold text-iris"
            title="Veio de uma região que você já tinha cadastrado — não foi partida"
          >
            região
          </span>
        )}
      </div>
      <div className="mt-0.5 text-[12px] tabular-nums text-foreground/55">
        {inteiro(r.clientes)} {r.clientes === 1 ? "cliente" : "clientes"} · {inteiro(r.cidades)}{" "}
        {r.cidades === 1 ? "cidade" : "cidades"}
      </div>
      {mostrarRisco && emRisco > 0 && (
        <div className="mt-1 text-[12px] text-foreground/55">
          <span className="font-semibold tabular-nums text-risk">
            {risco > 0 ? moneyCurto(risco) : ""}
          </span>
          {risco > 0 ? " · " : ""}
          {inteiro(emRisco)} em risco
        </div>
      )}
    </button>
  );
}
