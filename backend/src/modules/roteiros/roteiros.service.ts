import {
  pedidoTemItensSQL,
  ultimaDataDeVendaSQL,
  vendaAteHojeSQL,
} from "../../shared/pedidoComItens";
import { Request } from "express";
import { db } from "../../shared/db";
import { buildIndustryScope } from "../../shared/orderScope";
import { carteiraClienteClause, escopoDeTela } from "../../shared/carteira";
import { inteiroPositivo } from "../../shared/entrada";
import { analisarChurn, type ClienteEmRisco } from "../churn/churn.service";

/**
 * `roteiros` — O ROTEIRO QUE JÁ NASCE PRONTO.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * A INVERSÃO — por que isto não é o itinerário do V1 com outra roupa
 * ══════════════════════════════════════════════════════════════════════════
 * O V1 pergunta *"que rota você quer montar?"* e cobra o pedágio antes de
 * entregar qualquer coisa: cadastrar região → vincular cidade a cidade (90 a
 * 180 cliques) → criar itinerário → filtrar → clicar cliente a cliente →
 * arrastar pra ordenar. **Valor entregue antes do último passo: zero.**
 * Resultado medido em 2026-08-05: **10 itinerários em 35 tenants**; 30 tenants
 * com ZERO; dois criaram e nunca puseram uma parada. O estudo completo está em
 * `corpus/referencia/prep-itinerarios-v1.md`.
 *
 * Aqui é o contrário: **o sistema PROPÕE, o REP AJUSTA.** Nada precisa ser
 * cadastrado antes. Tudo que este endpoint usa já existe no banco desde
 * sempre e nunca foi cruzado: de quem é o cliente, em que cidade ele está,
 * quando comprou pela última vez, quanto ele já rendeu.
 *
 * ── O OFÍCIO QUE GOVERNA (Hamilton, 2026-08-05) ───────────────────────────
 * • *"uma rota deve servir para VISITAS e para montar um ROTEIRO, baseado em
 *   DISTÂNCIA, QUANTOS CLIENTES existem na rota ou por CIDADES que estão
 *   nessa rota."* → as três dimensões desta resposta.
 * • *"O roteiro é LIVRE — o rep usará isso quando decidir viajar/visitar."*
 *   → **não há dia da semana, não há agenda.** Uma rota é um TERRITÓRIO que
 *   ele percorre quando decide sair. É por isso que a rota do maior usuário
 *   do V1 tinha 86 paradas em 12 municípios: não é um dia, é uma VIAGEM.
 * • *"Região é conceito comercial sério, principalmente no BI."*
 *   → quando houver região cadastrada ela é respeitada; quando não houver, o
 *   roteiro funciona igual. **Região deixa de ser pré-requisito e vira
 *   consequência** — o REP salva o agrupamento que gostou e ganha a região.
 * • *"A IRIS precisa se tornar especialista nisso, ela tem que ajudar o
 *   representante a montar a rota da melhor forma."* → por isso cada rota sai
 *   com os SINAIS que sustentam um conselho (quem esfriou, quem nunca
 *   comprou, quanto vale, quanto custa em km). A IRIS não recalcula nada:
 *   ela LÊ estes números e aconselha em cima deles.
 *
 * ── 🔴 A LEI ──────────────────────────────────────────────────────────────
 * Nenhum número aqui é estimado. Km é Haversine sobre coordenada real de
 * `public.cidades` (5.565 de 5.569 cidades, trazidas da produção em
 * 2026-08-05). Faturamento é `SUM(ped_totliq)` com a allowlist do domínio
 * fechado `IN ('P','F')`. "Esfriou" é comparado com a data do ÚLTIMO
 * pedido da base, não com `now()` — o laboratório está congelado, e usar
 * `now()` faria todo mundo parecer morto.
 */

/** Raio padrão de agrupamento. 80 km ≈ o que se roda entre praças vizinhas
 *  sem virar outra viagem (BH→Contagem 13 km; BH→Uberlândia 469 km). */
const RAIO_PADRAO_KM = 80;
const RAIO_MIN_KM = 10;
const RAIO_MAX_KM = 400;

export interface Praca {
  cidade: string;
  uf: string;
  cid: number;
  lat: number;
  lon: number;
  clientes: number;
  faturamento: number;
  nunca: number;
  esfriaram: number;
  regiao: string | null;
}

/** Haversine em km. Mesma fórmula do V1 (`rota.ts:26-34`), pra os números
 *  serem comparáveis com o que o REP já vê hoje. */
export function km(a: Praca, b: Praca): number {
  const R = 6371;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Como um grupo se formou — vai na resposta, porque o REP tem direito de
 *  saber POR QUE aquelas cidades estão juntas. */
type Criterio = "regiao" | "proximidade";

/**
 * Agrupa praças em rotas. **A REGIÃO MANDA; a geometria só cuida do resto.**
 *
 * 🔴 Esta ordem é uma CORREÇÃO de um erro meu, medido em 2026-08-05. A primeira
 * versão agrupou tudo só por distância — e partiu `NORTE DE MINAS` em SEIS
 * roteiros, `TRIÂNGULO MINEIRO` em três, `ZONA DA MATA` em dois. Ou seja: a
 * geometria atropelou o que Hamilton definiu como *"conceito comercial sério,
 * principalmente no BI"*. Uma região que o REP desenhou pra vender não pode ser
 * picada por um raio arbitrário que eu escolhi.
 *
 * Então: cidade COM região cadastrada vai pro balde da região dela, seja qual
 * for a distância (região grande = viagem grande, e está certo — o itinerário
 * campeão do V1 tinha 86 paradas em 12 municípios: não é um dia, é uma VIAGEM).
 * Só as cidades ÓRFÃS de região caem no agrupamento geográfico guloso: a maior
 * praça livre vira âncora, tudo dentro do raio entra com ela, repete.
 *
 * Guloso DE PROPÓSITO para as órfãs: o REP tem que conseguir olhar e entender.
 * Um k-means daria grupos melhores no papel e indefensáveis na conversa.
 */
export function agrupar(
  pracas: Praca[],
  raio: number,
): { pracas: Praca[]; criterio: Criterio }[] {
  const grupos: { pracas: Praca[]; criterio: Criterio }[] = [];

  // 1) Regiões cadastradas — inteiras, sem picar.
  const porRegiao = new Map<string, Praca[]>();
  const orfas: Praca[] = [];
  for (const p of pracas) {
    if (p.regiao) {
      const balde = porRegiao.get(p.regiao);
      if (balde) balde.push(p);
      else porRegiao.set(p.regiao, [p]);
    } else orfas.push(p);
  }
  for (const [, lista] of porRegiao)
    grupos.push({ pracas: lista, criterio: "regiao" });

  // 2) Órfãs — aí sim, proximidade.
  const livres = orfas.sort((a, b) => b.clientes - a.clientes);
  while (livres.length) {
    const ancora = livres.shift()!;
    const grupo = [ancora];
    for (let i = livres.length - 1; i >= 0; i--) {
      if (km(ancora, livres[i]) <= raio) grupo.push(...livres.splice(i, 1));
    }
    grupos.push({ pracas: grupo, criterio: "proximidade" });
  }
  return grupos;
}

/**
 * O TRAJETO — vizinho-mais-próximo + 2-opt.
 *
 * É o *"o sistema consegue montar para mim uma rota por distância?"* que o Igor
 * (Conquista Rep) mandou por WhatsApp. Duas etapas:
 *
 * 1. **Vizinho mais próximo** a partir da praça-âncora (a de mais clientes):
 *    barato, O(n²), e dá um trajeto plausível na hora.
 * 2. **2-opt** — desfaz cruzamentos. O vizinho-mais-próximo tem um vício
 *    conhecido: ele "come" os vizinhos fáceis e deixa os esquecidos pro fim,
 *    virando um pulo enorme na última perna. Medido aqui em BH e região: o
 *    trajeto puro terminava em `CONGONHAS → ITAGUARA → JOÃO MONLEVADE →
 *    ITABIRA` — atravessando a região inteira de volta. O 2-opt inverte
 *    segmentos enquanto isso encurtar o total, e mata esse tipo de perna.
 *
 * Continua sem ser o caixeiro-viajante ÓTIMO — e não precisa ser: a parada
 * ainda é o CENTROIDE do município, então precisão abaixo disso é ilusão.
 * Otimização mais fina só faz sentido depois da geocodificação por CEP (hoje
 * 22 de 840 clientes têm GPS próprio).
 *
 * Trajeto ABERTO, não circular: o REP sai de onde está e termina onde termina.
 * Fechar o ciclo pressuporia "voltar pra base", e a base não está cadastrada.
 */
export function ordenarPorProximidade(grupo: Praca[]): {
  rota: Praca[];
  km: number;
} {
  if (grupo.length <= 2) {
    return {
      rota: grupo,
      km: grupo.length === 2 ? km(grupo[0], grupo[1]) : 0,
    };
  }

  // ── 1) Vizinho mais próximo ────────────────────────────────────────────────
  const restantes = [...grupo];
  const rota = [restantes.shift()!];
  while (restantes.length) {
    const atual = rota[rota.length - 1];
    let melhor = 0;
    let melhorKm = km(atual, restantes[0]);
    for (let i = 1; i < restantes.length; i++) {
      const d = km(atual, restantes[i]);
      if (d < melhorKm) {
        melhorKm = d;
        melhor = i;
      }
    }
    rota.push(restantes.splice(melhor, 1)[0]);
  }

  // ── 2) 2-opt ───────────────────────────────────────────────────────────────
  // `i` começa em 1: a âncora fica fixa na primeira parada (é a praça de mais
  // clientes — o REP quer começar por ela, não por onde a matemática mandar).
  const total = (r: Praca[]) => {
    let s = 0;
    for (let i = 1; i < r.length; i++) s += km(r[i - 1], r[i]);
    return s;
  };
  // Teto de passadas: converge muito antes disso; o limite é só cinto de
  // segurança contra oscilação por arredondamento de ponto flutuante.
  for (let passada = 0; passada < 40; passada++) {
    let melhorou = false;
    for (let i = 1; i < rota.length - 1; i++) {
      for (let j = i + 1; j < rota.length; j++) {
        // Ganho local: só as duas arestas que a inversão troca.
        const antes =
          km(rota[i - 1], rota[i]) +
          (j + 1 < rota.length ? km(rota[j], rota[j + 1]) : 0);
        const depois =
          km(rota[i - 1], rota[j]) +
          (j + 1 < rota.length ? km(rota[i], rota[j + 1]) : 0);
        if (depois < antes - 1e-9) {
          // Inverte o segmento [i..j].
          for (let a = i, b = j; a < b; a++, b--) {
            const t = rota[a];
            rota[a] = rota[b];
            rota[b] = t;
          }
          melhorou = true;
        }
      }
    }
    if (!melhorou) break;
  }

  return { rota, km: total(rota) };
}

export interface Parada {
  ordem: number;
  cidade: string;
  uf: string;
  cidadeId: number;
  /**
   * A coordenada da parada — para o mapa (Hamilton, 2026-08-05: *"vamos dar a
   * opção de visualização no mapa também"*).
   *
   * 🔴 É o CENTROIDE DO MUNICÍPIO, não o endereço do cliente. A tela é obrigada
   * a dizer isso: em Belo Horizonte, 177 clientes caem num pino só. O V1 já
   * tinha essa honestidade no mapa do mobile (marcador diferente + *"coord.
   * aproximada da cidade"*) e ela vem junto no porte — é regra de negócio, não
   * retalho. Deixa de ser aproximado quando a geocodificação por CEP existir.
   */
  lat: number;
  lon: number;
  clientes: number;
  nuncaCompraram: number;
  esfriaram: number;
  faturamento: number;
  regiao: string | null;
  /**
   * O CHURN daquela parada — só vem quando se pede `comChurn`.
   *
   * É o que transforma "cidade com 177 clientes" em "cidade com R$ 220 mil
   * escorrendo pelo ralo". Hamilton, 2026-08-05: *"o que seria inteligente
   * seria uma análise da carteira e queda em vendas e sugerir visitas baseado
   * em CHURN."* Um roteiro sem isso ordena por gente; com isso, ordena por
   * DINHEIRO EM RISCO — que é o motivo de pegar a estrada.
   */
  risco?: {
    clientes: number;
    valorEmRisco: number;
    sangrando: number;
    /** Os 3 maiores, pra a IRIS ter nome pra citar sem outra consulta. */
    principais: { nome: string; estado: string; valorEmRisco: number }[];
  };
}

export interface Roteiro {
  id: string;
  nome: string;
  criterio: Criterio;
  derivadoDeRegiao: boolean;
  ancora: string;
  cidades: number;
  clientes: number;
  nuncaCompraram: number;
  esfriaram: number;
  faturamento: number;
  kmEntreCidades: number;
  paradas: Parada[];
  /** Soma do risco das paradas — só com `comChurn`. Ver `Parada.risco`. */
  risco?: { clientes: number; valorEmRisco: number; sangrando: number };
}

export interface CalculoRoteiros {
  roteiros: Roteiro[];
  raioKm: number;
  diasParaEsfriar: number;
  pracas: number;
  /**
   * Clientes ATIVOS que ficaram de fora de todo roteiro, e por quê.
   *
   * 🔴 Isto existe porque a soma tem que fechar. Na primeira prova ao vivo a
   * carteira dizia 759 ativos e os roteiros somavam 750 — nove sumiram sem
   * explicação. Um relatório que não fecha e não avisa é pior que um que erra:
   * o erro alguém acha, o silêncio ninguém procura.
   *
   * Medido em 2026-08-05 no laboratório: os 9 são clientes ATIVOS com
   * `cli_idcidade` nulo/zero — defeito de CADASTRO, não de coordenada
   * (cobertura de coordenada entre quem tem cidade: 100%). Por isso as duas
   * causas vêm separadas: uma se resolve preenchendo a ficha, a outra
   * dependeria de geocodificação.
   */
  foraDoMapa: { semCidade: number; cidadeSemCoordenada: number };
  /** Só com `comChurn`: o valor total em risco espalhado pelos roteiros. */
  valorEmRiscoTotal?: number;
}

/**
 * Como ordenar os roteiros na resposta.
 *
 * `gente` é o default histórico (quem tem mais clientes primeiro). `risco` é o
 * que Hamilton pediu: **quem está perdendo mais dinheiro primeiro**. Não é a
 * mesma lista — uma praça pequena pode carregar um cliente que sozinho vale
 * mais que uma cidade inteira de clientes saudáveis.
 */
export type Ordem = "gente" | "risco";

/** Saneia os botões que o REP pode girar. */
export function lerOpcoes(q: Record<string, unknown>): {
  raio: number;
  dias: number;
  comChurn: boolean;
  ordem: Ordem;
} {
  const ordem: Ordem = String(q.ordem ?? "") === "risco" ? "risco" : "gente";
  return {
    raio: Math.min(
      RAIO_MAX_KM,
      Math.max(
        RAIO_MIN_KM,
        Number.parseInt(String(q.raio ?? ""), 10) || RAIO_PADRAO_KM,
      ),
    ),
    // "Esfriou" = sem comprar há N dias. 90 é o padrão do CRM da casa.
    // ⚠️ É um corte GROSSEIRO e o `churn` sabe disso: para um cliente de ritmo
    // 8 dias, 90 é luto, não resfriado. Continua aqui porque serve pra quem
    // NÃO tem ritmo mensurável (86 clientes no laboratório) — para os outros,
    // `comChurn=1` traz o atraso relativo ao ritmo de cada um.
    dias: Math.min(
      720,
      Math.max(15, Number.parseInt(String(q.dias ?? ""), 10) || 90),
    ),
    // Ordenar por risco sem calcular risco não faz sentido — implica.
    comChurn:
      ordem === "risco" ||
      ["1", "true", "sim"].includes(String(q.comChurn ?? "").toLowerCase()),
    ordem,
  };
}

/**
 * Os dois recortes da viagem (F2 da revisão do itinerário, 04/12/2026 — Hamilton aprovou D-R3: o gerente monta a
 * viagem DE UM VENDEDOR, com «todos» como opção; e a rota por indústria).
 * • `vendedorId` só vale para quem enxerga a empresa toda; para o REP o recorte já é a carteira dele.
 * • `industriaId`: a situação de cada cliente passa a ser a das compras dele COM AQUELA indústria (a régua da F0-04).
 */
export interface FiltrosDoRoteiro {
  vendedorId?: number;
  industriaId?: number;
}

/** Lê `?vendedor=` e `?industria=` (inteiros validados; inválido = 400 via `ErroDeEntrada`). O vendedor escolhido só é
 *  aceito de quem vê a empresa toda: para os outros ele é IGNORADO, não vira erro (a tela deles nem mostra o seletor). */
export async function lerFiltros(req: Request): Promise<FiltrosDoRoteiro> {
  const q = req.query as Record<string, unknown>;
  const filtros: FiltrosDoRoteiro = {};
  if (q.industria !== undefined && q.industria !== "")
    filtros.industriaId = inteiroPositivo(q.industria, "industria");
  if (q.vendedor !== undefined && q.vendedor !== "") {
    const vendedorId = inteiroPositivo(q.vendedor, "vendedor");
    if ((await escopoDeTela(req)).isMaster) filtros.vendedorId = vendedorId;
  }
  return filtros;
}

/**
 * Os vendedores que o gerente pode escolher: só quem tem cliente ATIVO com cidade (os que entram em algum roteiro),
 * com a contagem. Achado na prova de 04/12/2026: a lista crua de `/aux/vendedores` abria no primeiro nome em ordem
 * alfabética, um vendedor sem nenhum cliente, e a janela nascia vazia. Quem não vê a empresa toda recebe [].
 */
export async function vendedoresDaViagem(
  req: Request,
): Promise<{ id: number; nome: string; clientes: number }[]> {
  if (!(await escopoDeTela(req)).isMaster) return [];
  const { rows } = await db(req).query(
    `SELECT v.ven_codigo::int AS id, btrim(v.ven_nome) AS nome, COUNT(*)::int AS clientes
       FROM clientes c
       JOIN vendedores v ON v.ven_codigo = c.cli_vendedor
       JOIN cidades ci   ON ci.cid_codigo = c.cli_idcidade
      WHERE c.cli_tipopes = 'A' AND ci.cid_latitude IS NOT NULL
      GROUP BY 1, 2
      ORDER BY 2`,
  );
  return rows.map((r: Record<string, unknown>) => ({
    id: Number(r.id),
    nome: String(r.nome ?? ""),
    clientes: Number(r.clientes),
  }));
}

/**
 * O TRAJETO das cidades que o representante MARCOU (F2, 04/12/2026). A ordem do roteiro inteiro não serve para um
 * subconjunto: na prova, com BH, Betim e Contagem marcadas, ela mandava BH → Betim → Contagem (ida e volta). Aqui o
 * mesmo `ordenarPorProximidade` da casa roda só sobre as marcadas — uma definição, nenhuma cópia na tela.
 * A primeira cidade da lista é a âncora (a tela manda a de mais clientes marcados primeiro). Coordenada é pública.
 */
export async function trajetoDasCidades(
  req: Request,
  cidades: number[],
): Promise<{ ordem: number[]; km: number }> {
  if (!cidades.length) return { ordem: [], km: 0 };
  const { rows } = await db(req).query(
    `SELECT cid_codigo::int AS cid, cid_nome AS cidade, cid_uf AS uf,
            cid_latitude::float8 AS lat, cid_longitude::float8 AS lon
       FROM cidades
      WHERE cid_codigo = ANY($1::int[]) AND cid_latitude IS NOT NULL`,
    [cidades],
  );
  const porId = new Map(
    rows.map((r: Record<string, unknown>) => [Number(r.cid), r]),
  );
  /* Mantém a ordem pedida (a âncora primeiro); cidade sem coordenada fica de fora. */
  const pracas: Praca[] = cidades
    .filter((id) => porId.has(id))
    .map((id) => {
      const r = porId.get(id)!;
      return {
        cid: id,
        cidade: String(r.cidade ?? "").trim(),
        uf: String(r.uf ?? "").trim(),
        lat: Number(r.lat),
        lon: Number(r.lon),
        clientes: 0,
        faturamento: 0,
        nunca: 0,
        esfriaram: 0,
        regiao: null,
      };
    });
  const { rota, km: distancia } = ordenarPorProximidade(pracas);
  return { ordem: rota.map((p) => p.cid), km: Math.round(distancia) };
}

/** Situação do cliente na viagem: a do churn, com o mesmo nome. */
export type SituacaoNaViagem = ClienteEmRisco["estado"];

export interface ClienteDaViagem {
  clienteId: number;
  nome: string;
  cidadeId: number;
  cidade: string;
  uf: string;
  situacao: SituacaoNaViagem;
  /** Em risco = SANGRANDO, ENCOLHENDO, ATRASADO ou PERDIDO (é quem entra marcado). */
  emRisco: boolean;
  diasParado: number | null;
  /** Data da última compra (AAAA-MM-DD), derivada do «hoje» da base. Null = nunca comprou. */
  ultimaCompra: string | null;
  valorEmRisco: number;
  motivo: string;
  telefone: string | null;
}

const EM_RISCO_NA_VIAGEM = new Set<SituacaoNaViagem>([
  "SANGRANDO",
  "ENCOLHENDO",
  "ATRASADO",
  "PERDIDO",
]);

/** `hoje` (AAAA-MM-DD) menos `dias`, em data de calendário (sem fuso). */
export function diasAtras(hoje: string, dias: number | null): string | null {
  if (dias === null || !/^\d{4}-\d{2}-\d{2}$/.test(hoje)) return null;
  const [a, m, d] = hoje.split("-").map(Number);
  const t = new Date(Date.UTC(a, m - 1, d - dias));
  return t.toISOString().slice(0, 10);
}

/**
 * OS CLIENTES DE UMA VIAGEM — a unidade que faltava (D-R1: a tela passa a mostrar clientes, não cidades).
 *
 * Todo cliente ATIVO das cidades pedidas, cada um com a situação da Carteira em risco (a MESMA régua, `analisarChurn`
 * com `incluirTodos`), o motivo em uma frase e o telefone do cadastro (a tela tem botão de ligar; a IRIS não recebe
 * isto). Só leitura. Ordem: em risco por valor, depois os demais, por fim quem nunca comprou (D-R4: prospecção).
 */
export async function clientesDoRoteiro(
  req: Request,
  cidades: number[],
  filtros: FiltrosDoRoteiro,
): Promise<{ clientes: ClienteDaViagem[]; hoje: string }> {
  const alvo = new Set(cidades);
  if (!alvo.size) return { clientes: [], hoje: "" };
  const analise = await analisarChurn(req, {
    limite: 1,
    incluirTodos: true,
    incluirContato: true,
    vendedorId: filtros.vendedorId,
    industriaId: filtros.industriaId,
  });
  const hoje = analise.referencia.hoje;
  const peso = (c: ClienteDaViagem) =>
    c.emRisco ? 0 : c.situacao === "NUNCA_COMPROU" ? 2 : 1;
  const clientes = (analise.todos ?? [])
    .filter((c) => c.cidadeId !== null && alvo.has(c.cidadeId))
    .map((c): ClienteDaViagem => ({
      clienteId: c.clienteId,
      nome: c.nome,
      cidadeId: c.cidadeId as number,
      cidade: c.cidade ?? "",
      uf: c.uf ?? "",
      situacao: c.estado,
      emRisco: EM_RISCO_NA_VIAGEM.has(c.estado),
      diasParado: c.diasParado,
      ultimaCompra: diasAtras(hoje, c.diasParado),
      valorEmRisco: c.valorEmRisco,
      motivo: c.motivo,
      telefone: c.telefone ?? null,
    }))
    .sort(
      (a, b) =>
        peso(a) - peso(b) ||
        b.valorEmRisco - a.valorEmRisco ||
        a.nome.localeCompare(b.nome, "pt-BR"),
    );
  return { clientes, hoje };
}

/**
 * 🔴 FONTE ÚNICA dos roteiros. O endpoint `/roteiros/sugeridos` E a IRIS
 * (`/iris/environment?q=rota`) chamam ESTA função — nenhum dos dois recalcula
 * nada por conta própria.
 *
 * Não é preciosismo: no V1 existiam DOIS resolvedores de preço, um no backend
 * e um "espelho" no frontend que jurava ser idêntico e não era. Duas fontes do
 * mesmo número sempre viram duas verdades. Se a IRIS vai ACONSELHAR sobre a
 * rota, ela tem que estar lendo o mesmo trajeto que a tela desenha.
 */
export async function calcularRoteiros(
  req: Request,
  opcoes: {
    raio: number;
    dias: number;
    comChurn?: boolean;
    ordem?: Ordem;
  } & FiltrosDoRoteiro,
): Promise<CalculoRoteiros> {
  const { raio, dias } = opcoes;
  const ordem: Ordem = opcoes.ordem ?? "gente";
  const params: unknown[] = [dias];
  const { clause: escopoDaCasa } = await buildIndustryScope(
    req,
    "p.ped_industria",
    params,
  );
  /* Com indústria escolhida, faturamento, «nunca comprou» e «esfriou» passam a falar só das compras DELA (F2). */
  let escopo = escopoDaCasa;
  if (opcoes.industriaId !== undefined) {
    params.push(opcoes.industriaId);
    escopo += " AND p.ped_industria = $" + params.length;
  }
  /* 🔒 A PRAÇA (contagem de clientes, faturamento, "nunca compraram") cobre só a carteira de CLIENTES do operador
     restrito; sem vínculo = zeros coerentes (sem erro); master/gerência/interruptor desligado = tudo. */
  let rosterPraca = await carteiraClienteClause(req, params, "c.cli_vendedor");
  if (opcoes.vendedorId !== undefined) {
    params.push(opcoes.vendedorId);
    rosterPraca += " AND c.cli_vendedor = $" + params.length;
  }

  // Uma consulta só: a praça (cidade com cliente ativo) e os sinais dela.
  // ⚠️ A referência de tempo é o ÚLTIMO PEDIDO DA BASE, não `now()` — ver a
  // lei no cabeçalho. 🔴 Com TETO (D-PF-05, 25/11/2026): o helper corta pedido
  // com data futura do "hoje", e `vendaAteHojeSQL` o corta também das compras —
  // um pedido digitado para 17/12 não pode adiantar a praça nem somar faturamento.
  // ⚠️ `MAX(r.reg_descricao)`: `cidades_regioes` é M:M, então uma cidade PODE
  // estar em duas regiões. O MAX é determinístico (sempre a mesma), não
  // arbitrário-por-execução — mas se isso virar caso real, é decisão de
  // negócio ("cidade pertence a uma região só?"), não de código.
  const sql = `
      WITH ref AS (SELECT ${ultimaDataDeVendaSQL("TRUE")} AS hoje),
      compras AS (
        SELECT p.ped_cliente AS cli,
               MAX(p.ped_data)      AS ultima,
               SUM(p.ped_totliq)    AS total
          FROM pedidos p
         WHERE p.ped_situacao IN ('P','F') AND ${vendaAteHojeSQL("p")}
           AND ${pedidoTemItensSQL("p")} ${escopo}
         GROUP BY 1
      )
      SELECT ci.cid_codigo                                   AS cid,
             ci.cid_nome                                     AS cidade,
             ci.cid_uf                                       AS uf,
             ci.cid_latitude::float8                         AS lat,
             ci.cid_longitude::float8                        AS lon,
             COUNT(*)::int                                   AS clientes,
             COALESCE(SUM(co.total), 0)::float8              AS faturamento,
             COUNT(*) FILTER (WHERE co.cli IS NULL)::int     AS nunca,
             COUNT(*) FILTER (
               WHERE co.ultima IS NOT NULL
                 AND co.ultima < (SELECT hoje FROM ref) - ($1 || ' days')::interval
             )::int                                          AS esfriaram,
             MAX(r.reg_descricao)                            AS regiao
        FROM clientes c
        JOIN cidades ci        ON ci.cid_codigo = c.cli_idcidade
        LEFT JOIN compras co   ON co.cli = c.cli_codigo
        LEFT JOIN cidades_regioes cr ON cr.cid_id = ci.cid_codigo
        LEFT JOIN regioes r          ON r.reg_codigo = cr.reg_id
       WHERE c.cli_tipopes = 'A'
         AND ci.cid_latitude IS NOT NULL${rosterPraca}
       GROUP BY 1,2,3,4,5
    `;

  // A conta que faz a soma FECHAR — ver `foraDoMapa` no tipo.
  const paramsFora: unknown[] = [];
  let rosterFora = await carteiraClienteClause(
    req,
    paramsFora,
    "c.cli_vendedor",
  );
  if (opcoes.vendedorId !== undefined) {
    paramsFora.push(opcoes.vendedorId);
    rosterFora += " AND c.cli_vendedor = $" + paramsFora.length;
  }
  const sqlFora = `
      SELECT COUNT(*) FILTER (WHERE COALESCE(c.cli_idcidade, 0) = 0)::int
               AS sem_cidade,
             COUNT(*) FILTER (
               WHERE COALESCE(c.cli_idcidade, 0) <> 0
                 AND (ci.cid_codigo IS NULL OR ci.cid_latitude IS NULL)
             )::int AS sem_coordenada
        FROM clientes c
        LEFT JOIN cidades ci ON ci.cid_codigo = c.cli_idcidade
       WHERE c.cli_tipopes = 'A'${rosterFora}
    `;

  const [{ rows }, fora] = await Promise.all([
    db(req).query(sql, params),
    db(req).query(sqlFora, paramsFora),
  ]);
  const pracas: Praca[] = rows.map((r: Record<string, unknown>) => ({
    cid: Number(r.cid),
    cidade: String(r.cidade ?? "").trim(),
    uf: String(r.uf ?? "").trim(),
    lat: Number(r.lat),
    lon: Number(r.lon),
    clientes: Number(r.clientes),
    faturamento: Number(r.faturamento),
    nunca: Number(r.nunca),
    esfriaram: Number(r.esfriaram),
    regiao: r.regiao ? String(r.regiao) : null,
  }));

  // ── O CHURN, agregado POR CIDADE ───────────────────────────────────────────
  // Só quando pedido: é uma segunda varredura da carteira e não se paga por
  // ela à toa. Ver `Parada.risco` pro porquê disto existir.
  const riscoPorCidade = new Map<
    number,
    {
      clientes: number;
      valorEmRisco: number;
      sangrando: number;
      principais: { nome: string; estado: string; valorEmRisco: number }[];
    }
  >();
  if (opcoes.comChurn) {
    const { emRisco } = await analisarChurn(req, {
      limite: 500,
      vendedorId: opcoes.vendedorId,
      industriaId: opcoes.industriaId,
    });
    for (const c of emRisco) {
      if (c.cidadeId === null) continue;
      const b = riscoPorCidade.get(c.cidadeId) ?? {
        clientes: 0,
        valorEmRisco: 0,
        sangrando: 0,
        principais: [],
      };
      b.clientes++;
      b.valorEmRisco += c.valorEmRisco;
      if (c.estado === "SANGRANDO") b.sangrando++;
      // `emRisco` já vem ordenado por valor — os 3 primeiros a chegar SÃO os
      // 3 maiores, sem reordenar nada.
      if (b.principais.length < 3)
        b.principais.push({
          nome: c.nome,
          estado: c.estado,
          valorEmRisco: c.valorEmRisco,
        });
      riscoPorCidade.set(c.cidadeId, b);
    }
  }

  const roteiros: Roteiro[] = agrupar(pracas, raio)
    .map(({ pracas: grupo, criterio }) => {
      // A praça-âncora é a de MAIS CLIENTES do grupo — é por ela que o REP
      // quer começar. Nas órfãs isso já vem do agrupamento; nas regiões, não.
      const { rota, km: distancia } = ordenarPorProximidade(
        [...grupo].sort((a, b) => b.clientes - a.clientes),
      );
      const soma = (f: (p: Praca) => number) =>
        rota.reduce((s, p) => s + f(p), 0);
      const ancora = rota[0];

      // O nome: a REGIÃO cadastrada quando o grupo veio dela (ofício de
      // Hamilton — região é conceito comercial). Sem ela, nomeia pela
      // praça-âncora, e o REP pode salvar esse agrupamento COMO região
      // depois — é assim que região deixa de ser pré-requisito e vira
      // consequência.
      const nome =
        criterio === "regiao"
          ? String(ancora.regiao)
          : rota.length === 1
            ? `${ancora.cidade}/${ancora.uf}`
            : `${ancora.cidade} e região`;

      const paradas: Parada[] = rota.map((p, i) => {
        const risco = riscoPorCidade.get(p.cid);
        return {
          ordem: i + 1,
          cidade: p.cidade,
          uf: p.uf,
          cidadeId: p.cid,
          lat: p.lat,
          lon: p.lon,
          clientes: p.clientes,
          nuncaCompraram: p.nunca,
          esfriaram: p.esfriaram,
          faturamento: Math.round(p.faturamento),
          regiao: p.regiao,
          ...(risco ? { risco } : null),
        };
      });

      return {
        id:
          criterio === "regiao" ? `reg:${ancora.regiao}` : `pro:${ancora.cid}`,
        nome,
        criterio,
        derivadoDeRegiao: criterio === "regiao",
        ancora: `${ancora.cidade}/${ancora.uf}`,
        cidades: rota.length,
        clientes: soma((p) => p.clientes),
        nuncaCompraram: soma((p) => p.nunca),
        esfriaram: soma((p) => p.esfriaram),
        faturamento: Math.round(soma((p) => p.faturamento)),
        kmEntreCidades: Math.round(distancia),
        paradas,
        ...(opcoes.comChurn
          ? {
              risco: {
                clientes: paradas.reduce(
                  (s, p) => s + (p.risco?.clientes ?? 0),
                  0,
                ),
                valorEmRisco: paradas.reduce(
                  (s, p) => s + (p.risco?.valorEmRisco ?? 0),
                  0,
                ),
                sangrando: paradas.reduce(
                  (s, p) => s + (p.risco?.sangrando ?? 0),
                  0,
                ),
              },
            }
          : null),
      };
    })
    .sort((a, b) =>
      // `risco`: dinheiro escorrendo primeiro (o que Hamilton pediu).
      // `gente`: o default — quem tem mais clientes e oportunidade.
      ordem === "risco"
        ? (b.risco?.valorEmRisco ?? 0) - (a.risco?.valorEmRisco ?? 0) ||
          b.clientes - a.clientes
        : b.clientes - a.clientes,
    );

  return {
    roteiros,
    raioKm: raio,
    diasParaEsfriar: dias,
    pracas: pracas.length,
    foraDoMapa: {
      semCidade: Number(fora.rows[0]?.sem_cidade ?? 0),
      cidadeSemCoordenada: Number(fora.rows[0]?.sem_coordenada ?? 0),
    },
    ...(opcoes.comChurn
      ? {
          valorEmRiscoTotal: roteiros.reduce(
            (s, r) => s + (r.risco?.valorEmRisco ?? 0),
            0,
          ),
        }
      : null),
  };
}
