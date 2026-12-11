import { brl, decimalBR } from "../../shared/formatoBR";
import { fichaDeVendas, mesCurto, serieComparativa } from "./ambienteVendas";
import { tabelaGenerica } from "./ambienteGenerico";
import { formaDe, recusar } from "./ambienteRecusas";
import { dataBR, type BaseParcial } from "./baseComparavel";
/* ============================================================================
   OS BLOCOS DO PROTOCOLO 0.3 — gap, recorte e ressalva.

   ── O que o 0.3 destravou (SDK, alpha.14, 2026-08-28) ─────────────────────
   Três coisas que as tools novas produziam e o contrato 0.2 não carregava:

     `gap`            o que NÃO aconteceu e deveria — a única saída
                      ACIONÁVEL do catálogo (as outras 24 tools dizem o que
                      aconteceu). Antes saía achatado como `relacao`, e a
                      frase que importa se perdia numa tabela de 198 linhas.

     `qualification`  { scope, caveat } — o RECORTE e a RESSALVA, colados ao
                      objeto que qualificam. O recorte importa: sem "até
                      14/08 nos dois anos", a variação anual sai +95% em vez
                      de +158,4% — 63,4 pontos, só do calendário.

     `status`         { code, label, tone } — a classificação PRONTA da tool.
                      A casca renderiza, não recalcula. É a lei do
                      `shared/statusCliente.ts` atravessando a fronteira:
                      *rótulo derivado de número sai da TOOL, nunca do modelo.*

   ── A fronteira, que continua valendo ─────────────────────────────────────
   Este arquivo emite VERDADE (o que é gap, qual o recorte, qual a
   classificação). `weight` e `accent` são a única coisa de aparência aqui, e
   existem porque o contrato os exige — a casca é quem deriva escala, luz e
   opacidade a partir deles.

     > O produto emite importância. A casca deriva escala, luz e opacidade.
       (Hamilton, 2026-08-17 — `iris-ui/src/core/types.ts`)

   ── ⚠️ Contrato extraído dos TIPOS do alpha.14, não presumido ─────────────
     GapPayload         { kind: "gap", observed, expected, impact? }
     ObjectQualification{ scope?, caveat? }
     BusinessStatus     { code, label, tone: neutral|positive|attention|risk }

   `tone` é allowlist FECHADA — valor fora dela faz a casca recusar o
   ambiente INTEIRO (`objects_invalido`), não só o objeto. Provado no smoke
   test: `war-games/protocolo-03/smoke-protocolo-03.mjs`.
   ============================================================================ */

/** Os quatro tons que a casca aceita. Fora disso, ambiente recusado. */
export type Tom = "neutral" | "positive" | "attention" | "risk";

export interface StatusDeNegocio {
  code: string;
  label: string;
  tone: Tom;
}

export interface Qualificacao {
  scope?: string;
  caveat?: string;
}

/** Um objeto da superfície, no formato que a casca 0.3 entende. */
/**
 * Os blocos que a casca sabe renderizar — LISTA FECHADA.
 *
 * Era `kind: string`, e isso é uma porta aberta: um typo (`"relacão"`,
 * `"grafico "`) passa pelo compilador e a casca RECUSA o ambiente inteiro em
 * runtime — a tela fica em branco sem dizer por quê.
 *
 * ⚠️ Fechar aqui vale ainda mais porque vem MIGRAÇÃO: o contrato novo do BI
 * dinâmico troca o discriminador `kind` por `type` (e exige `sourceId`), num
 * CORTE versionado — decisão do gerente da Casca em 2026-08-28, sem aceitar
 * os dois indistintamente. São 56 emissões em 6 arquivos; com o tipo fechado,
 * o compilador acha todas. Com `string`, o runtime acha uma por vez.
 */
export type KindDeObjeto =
  | "metrica"
  | "lista"
  | "fluxo"
  | "alerta"
  | "narrativa"
  | "comparacao"
  | "grafico"
  | "relacao"
  | "gap";

export interface ObjetoVivo {
  id: string;
  kind: KindDeObjeto;
  title: string;
  subtitle?: string;
  icon?: string;
  weight: number;
  accent: "lumina" | "aureole" | "ember" | "violeta";
  qualification?: Qualificacao;
  status?: StatusDeNegocio;
  payload: Record<string, unknown>;
}

/**
 * O MODO da fonte — LISTA FECHADA, pela mesma razão do `KindDeObjeto`.
 *
 * A casca mapeia modo → camada de proveniência (`FATO` acende "Dado do
 * sistema", `ESPECIALISTA` acende "Inferência"). Enquanto isto era `string`
 * solta dentro de um objeto literal, nada obrigava os pontos de emissão a
 * concordarem — e a casca adivinhava por regex (`/inferênc/i`) o que nunca
 * fora declarado por contrato. O regex saiu de lá em 15/09; o tipo entra aqui.
 *
 * ⚠️ Só entram modos que o emissor REALMENTE emite. O briefing da casca pedia
 * quatro (`BATEDOR` e `ESCALA` além destes dois) e nós anotamos a dívida num
 * comentário — que depois foi lido de volta como se fosse medição, dos dois
 * lados. Modo sem ponto de emissão é camada que nunca acende: quando `BATEDOR`
 * nascer no código, ele entra aqui e no mapeamento da casca, junto.
 */
export type ModoDaFonte = "FATO" | "ESPECIALISTA";

/**
 * A proveniência do TURNO (`_fonte`), montada no `environment.controller.ts`.
 *
 * Três campos são de todos os pontos de emissão; o resto é de quem tem o que
 * dizer. `origem` é RÓTULO (prosa, para o olho) e `ferramentas` é IDENTIFICADOR
 * (lista estruturada) — a separação é do gerente da casca, 14/09, e existe
 * porque nome de função vazava para a tela do REP concatenado na `origem`.
 *
 * `limitacao` declara o que o cálculo NÃO faz (hoje só o roteiro a emite:
 * *"parada = centroide do município"*). É ressalva honesta, não erro — e é
 * exatamente o tipo de campo que some sem ninguém notar.
 */
export interface FonteDoTurno {
  modo: ModoDaFonte;
  /** RÓTULO para o olho do REP. Nunca carrega nome de tool — ver
   *  `__tests__/rotuloNaoEhIdentificador.test.ts`. */
  origem: string;
  medido_em: string;
  /** IDENTIFICADORES: as tools que responderam, a primária na frente. */
  ferramentas?: string[];
  /** O que o cálculo NÃO faz — ressalva, não defeito. */
  limitacao?: string;
  criterio_do_conselho?: string;
  parametros?: Record<string, unknown>;
  ultimo_pedido_da_base?: unknown;
}

/* Duas casas, como sempre — agora do dono único (`shared/formatoBR.ts`).
   O `num` era IDÊNTICO ao de `ambienteVendas.ts:38`: duas linhas iguais em
   dois arquivos, que é o P-01 do gerente da casca em miniatura. */
const num = decimalBR;

/**
 * A classificação do gap — e ela sai DAQUI, não do modelo.
 *
 * O critério é o dinheiro parado, não o percentual: 6,9% de cobertura num
 * cliente pequeno é ruído; os mesmos 6,9% valendo R$ 365 mil é a ligação de
 * amanhã. Percentual sem valor engana nos dois sentidos.
 *
 * Os cortes são redondos de propósito — não há histórico que sustente uma
 * calibração fina, e fingir precisão aqui seria o erro que a casa já pagou
 * com a faixa de "carteira em risco" (revertida em 2026-08-27 por oscilar
 * 26×). Quando houver dado, refina-se; até lá, ordem de grandeza honesta.
 */
export function classificarGap(valorParado: number): StatusDeNegocio {
  if (valorParado >= 100_000)
    return { code: "gap_alto", label: "OPORTUNIDADE ALTA", tone: "attention" };
  if (valorParado >= 10_000)
    return { code: "gap_medio", label: "OPORTUNIDADE", tone: "attention" };
  if (valorParado > 0)
    return { code: "gap_baixo", label: "GAP PEQUENO", tone: "neutral" };
  return { code: "sem_gap", label: "CATÁLOGO COBERTO", tone: "positive" };
}

interface Cobertura {
  produtos_da_referencia?: number;
  comprados?: number;
  nunca_comprados?: number;
  pct_cobertura?: number;
  gap_curva_A?: number;
  valor_do_gap_A?: number;
}

/**
 * `curva_abc_cruzada` → bloco `gap`.
 *
 * O formato do payload é o do 0.3: três frases curtas em vez de um objeto
 * aninhado. É mais enxuto do que a estrutura que propus no war game, e o SDK
 * estava certo — o que a tela precisa é da FRASE, não da árvore de dados.
 */
export function gapDeCruzada(dados: unknown): ObjetoVivo | null {
  const d = dados as {
    cliente?: { nome?: string };
    escopo?: { descricao?: string };
    cobertura?: Cobertura;
  } | null;

  const cob = d?.cobertura;
  const cliente = d?.cliente?.nome;
  /* Sem cliente ou sem cobertura não há gap para desenhar — o retorno em lote
     (vários clientes) tem outra forma e não passa por aqui. */
  if (!cob || !cliente) {
    return recusar(
      "gapDeCruzada",
      "sem_cliente_ou_cobertura",
      "fora_do_escopo",
      { dados: formaDe(d) },
    );
  }
  if (typeof cob.produtos_da_referencia !== "number") {
    return recusar(
      "gapDeCruzada",
      "produtos_da_referencia_nao_numerico",
      "payload_inesperado",
      {
        cobertura: formaDe(cob),
      },
    );
  }

  const referencia = d?.escopo?.descricao ?? "a referência";
  const total = cob.produtos_da_referencia;
  const comprados = cob.comprados ?? 0;
  const pct = cob.pct_cobertura ?? 0;
  const gapA = cob.gap_curva_A ?? 0;
  const valorA = cob.valor_do_gap_A ?? 0;

  return {
    id: "gap-catalogo",
    kind: "gap",
    title: `${cliente} × ${referencia}`,
    subtitle: "gap de catálogo",
    icon: "target",
    /* Peso alto: é o objeto que pede AÇÃO, não o que dá orgulho. Mesma
       decisão do "nunca compraram" no `environment.controller`. */
    weight: 0.95,
    accent: "ember",
    status: classificarGap(valorA),
    payload: {
      kind: "gap",
      observed: `${comprados} de ${total} produtos comprados (${num(pct)}% do catálogo)`,
      expected:
        gapA > 0
          ? `${gapA} itens de curva A que ele nunca levou`
          : `${cob.nunca_comprados ?? 0} produtos nunca comprados`,
      ...(valorA > 0 ? { impact: `${brl(valorA)} parados` } : {}),
    },
  };
}

/**
 * `comparar_anos` → bloco `comparacao` COM o recorte em `qualification`.
 *
 * O recorte não é enfeite. Medido no lab: sem truncar os dois anos no mesmo
 * dia, a variação sai +95% onde o crescimento comparável é +158,4%. O número
 * está certo nas duas contas — o que muda é a pergunta que ele responde, e é
 * isso que `scope` diz.
 */
export function comparativoAnual(dados: unknown): ObjetoVivo | null {
  const d = dados as {
    ano_a?: number;
    ano_b?: number;
    total?: {
      valor_a?: number;
      valor_b?: number;
      variacao_pct?: number | null;
    };
    recorte?: { truncado?: boolean; ate_o_dia?: string; explicacao?: string };
    base?: BaseParcial;
  } | null;

  const t = d?.total;
  if (!t) {
    return recusar("comparativoAnual", "sem_total", "payload_inesperado", {
      dados: formaDe(d),
    });
  }
  if (typeof t.valor_a !== "number" || typeof t.valor_b !== "number") {
    return recusar(
      "comparativoAnual",
      "valores_nao_numericos",
      "payload_inesperado",
      { total: formaDe(t) },
    );
  }

  const variacao = t.variacao_pct;
  const cresceu = typeof variacao === "number" && variacao >= 0;

  /* O recorte vira `scope` (curto, de rótulo) e a explicação vira `caveat`.
     Antes do 0.3 os dois só cabiam no meio do texto, onde somem. */
  const qualification: Qualificacao = {};
  if (d?.recorte?.truncado && d.recorte.ate_o_dia) {
    const [mes, dia] = d.recorte.ate_o_dia.split("-");
    qualification.scope = `até ${dia}/${mes} nos dois anos`;
  }
  if (d?.recorte?.explicacao) qualification.caveat = d.recorte.explicacao;

  /* BASE PARCIAL (11/11/2026): indústrias relevantes do ano corrente só começaram a vender no meio do ano anterior. O
     número literal fica; entram quem começou depois e o comparável (mesmas indústrias, meses cheios), calculado no
     servidor — e o selo deixa de afirmar crescimento. Sem `base`, nada aqui roda e a saída é a de sempre. */
  const base = d?.base;
  if (base) {
    const n = base.industrias_tardias;
    const anoA = d?.ano_a ?? "o ano anterior";
    const nomes = base.nomes.length ? `${base.nomes.join(" e ")}; ` : "";
    const c = base.comparavel;
    const partes = [
      `${n} ${n === 1 ? "indústria tem" : "indústrias têm"} o primeiro pedido registrado no sistema depois de janeiro de ${anoA} ` +
        `(${nomes}${n === 1 ? "em" : "a primeira em"} ${dataBR(base.inicio)}).`,
      `Comparável (mesmas indústrias, meses cheios): ${brl(c.valor_a)} → ${brl(c.valor_b)}` +
        (typeof c.variacao_pct === "number"
          ? `, ${c.variacao_pct > 0 ? "+" : ""}${num(c.variacao_pct)}%.`
          : ", sem base para percentual."),
    ];
    const f = base.fora_do_comparavel;
    if (f.industrias > 0) {
      partes.push(
        `${f.industrias} ${f.industrias === 1 ? "indústria ficou" : "indústrias ficaram"} de fora, sem mês cheio de venda em ${anoA} no período: ` +
          `${brl(f.valor)} vendidos no ano corrente.`,
      );
    }
    qualification.scope = `${qualification.scope ?? "recorte"} · base parcial`;
    qualification.caveat = [qualification.caveat, ...partes]
      .filter(Boolean)
      .join(" ");
  }
  const comparavelPct = base?.comparavel?.variacao_pct;

  return {
    id: "comparativo-anual",
    kind: "comparacao",
    title: `${d?.ano_b ?? "este ano"} contra ${d?.ano_a ?? "o anterior"}`,
    icon: "trending",
    weight: 0.9,
    accent: base
      ? typeof comparavelPct === "number" && comparavelPct < 0
        ? "ember"
        : "aureole"
      : cresceu
        ? "lumina"
        : "ember",
    ...(Object.keys(qualification).length ? { qualification } : {}),
    /* Status pronto — a casca não decide se +158% é bom. Com base parcial o selo QUALIFICA em vez de afirmar: nem
       "CRESCENDO" (o % literal mede o início da base) nem "EM QUEDA" por conta dela; só a queda do COMPARÁVEL é risco. */
    status: base
      ? typeof comparavelPct === "number" && comparavelPct < 0
        ? {
            code: "queda_comparavel",
            label: "EM QUEDA NO COMPARÁVEL",
            tone: "risk",
          }
        : { code: "base_parcial", label: "BASE PARCIAL", tone: "neutral" }
      : typeof variacao !== "number"
        ? { code: "sem_base", label: "SEM COMPARATIVO", tone: "neutral" }
        : variacao >= 0
          ? { code: "crescimento", label: "CRESCENDO", tone: "positive" }
          : { code: "queda", label: "EM QUEDA", tone: "risk" },
    payload: {
      kind: "comparacao",
      text: `${brl(t.valor_a)} → ${brl(t.valor_b)}`,
      ...(typeof variacao === "number"
        ? { emphasis: `${variacao > 0 ? "+" : ""}${num(variacao)}%` }
        : {}),
    },
  };
}

/**
 * `itens_ineditos` → bloco `lista` COM a ressalva em `qualification.caveat`.
 *
 * A ressalva é o coração desta tool: "nunca vendido antes" só significa algo
 * se houver "antes". Com 11 meses de base, quase todo item parece inédito — e
 * o REP tomaria decisão de portfólio em cima de ruído com cara de precisão.
 *
 * Antes do 0.3 esse aviso ia no texto corrido e sumia. Agora fica colado ao
 * número que ele qualifica, que era exatamente o pedido do war game.
 */
/**
 * `meta_da_industria` → o VELOCÍMETRO (bloco `grafico` / `chartKind: gauge`).
 *
 * ── O primeiro caminho feliz do gauge (2026-08-29) ────────────────────────
 * A casca ganhou `gauge` no alpha.24 e ficou meses sem dado: a tool de meta
 * lia `vend_metas`, tabela vazia por desenho, e só produzia o caso degenerado
 * ("sem meta"). Construtor provado só contra o caso vazio não é construtor
 * provado. Hoje a `meta_da_industria` entrega meta e realizado no mesmo
 * escopo, com paridade provada contra o painel — e o velocímetro tem o que
 * mostrar.
 *
 * ── Por que PERCENTUAL, e não reais ───────────────────────────────────────
 * A pergunta foi decidida por um caso concreto: a IMA fechou agosto/2026 com
 * R$ 1.787.017,48 contra meta de R$ 1.450.000,00 = **123,2%**. Em reais o
 * ponteiro sairia da escala e a casca teria de inventar um teto; em
 * percentual a agulha para em 100 e o número diz a verdade inteira —
 * "123,2% · ACIMA DA ESCALA" (alpha.27/.28). Superar a meta é notícia boa: o
 * desenho não pode transformá-la em erro de renderização.
 *
 * ── O que este construtor NÃO faz ─────────────────────────────────────────
 * Não calcula percentual (vem pronto de `total.pct_atingido` — lei da casa:
 * rótulo e número derivados saem da TOOL), não inventa meta quando ela é
 * `null`, e não chama de "sua" o que é da equipe: o `qualification.caveat`
 * carrega o aviso da própria tool até a tela, colado ao número.
 */
export function velocimetroDaMeta(dados: unknown): ObjetoVivo | null {
  const d = dados as {
    escopo?: string;
    aviso_de_leitura?: string;
    referencia?: { ano?: number; mes_nome?: string; periodo?: string };
    filtro_industria?: string;
    total?: {
      meta?: number;
      faturado?: number;
      pct_atingido?: number | null;
      falta?: number | null;
    };
    ritmo?: { dias_uteis_restantes?: number | null; observacao?: string };
    aviso_sem_meta?: string;
  } | null;

  /* Guarda estreita de propósito: só desenha o velocímetro quando existe
     RÉGUA. `pct_atingido` nulo significa "ninguém cadastrou a meta" — e um
     ponteiro em zero mentiria dizendo que nada foi feito. Nesse caso não há
     objeto, e a resposta segue como texto honesto. */
  const t = d?.total;
  if (d?.escopo !== "meta_da_industria") {
    return recusar("velocimetroDaMeta", "outro_escopo", "fora_do_escopo", {
      escopo: typeof d?.escopo,
    });
  }
  if (!t || typeof t.meta !== "number") {
    return recusar(
      "velocimetroDaMeta",
      "sem_meta_numerica",
      "payload_inesperado",
      { total: formaDe(t) },
    );
  }
  /* Os dois a seguir são ESPERADOS: ninguém cadastrou a meta, então não há régua para o ponteiro. */
  if (t.meta <= 0) {
    return recusar("velocimetroDaMeta", "meta_zerada", "vazio_legitimo");
  }
  if (typeof t.pct_atingido !== "number") {
    return recusar("velocimetroDaMeta", "pct_atingido_nulo", "vazio_legitimo", {
      total: formaDe(t),
    });
  }

  const pct = t.pct_atingido;
  const faturado = typeof t.faturado === "number" ? t.faturado : 0;
  const marca = d.filtro_industria ?? "das indústrias";
  const quando = d.referencia?.mes_nome
    ? `${d.referencia.mes_nome}/${String(d.referencia.ano ?? "").slice(-2)}`
    : String(d.referencia?.ano ?? "");

  /* O aviso da tool sobe COLADO ao número. É a lei do dia em forma de
     contrato: a IRIS pode esquecer de dizer no texto que a meta é da equipe;
     o campo não esquece. */
  const qualification: Qualificacao = {};
  if (d.aviso_de_leitura) qualification.caveat = d.aviso_de_leitura;
  if (d.ritmo?.dias_uteis_restantes != null) {
    qualification.scope = `${d.ritmo.dias_uteis_restantes} dia(s) útil(eis) restante(s)`;
  }

  return {
    id: "meta-velocimetro",
    kind: "grafico",
    title: `Meta ${marca} · ${quando}`,
    /* O dinheiro no SUBTÍTULO, não no ponteiro: percentual manda na escala,
       reais contam a história. (Escrevi `caption` na primeira versão — campo
       que não existe no `ObjetoVivo` e que a tela descartaria em silêncio.
       Conferir a interface custou dez segundos; o contrato mentiroso teria
       custado uma rodada de "por que não aparece?".) */
    subtitle: `${brl(faturado)} de ${brl(t.meta)}${
      typeof t.falta === "number" && t.falta > 0
        ? ` · faltam ${brl(t.falta)}`
        : ""
    }`,
    icon: "trending",
    weight: 1,
    /* Verde IRIS quando bateu; âmbar quando ainda falta. Nunca vermelho: a
       meta é da marca, e o REP não é o culpado por ela (lei da casa — o REP
       vende PELA indústria). */
    accent: pct >= 100 ? "lumina" : "ember",
    ...(Object.keys(qualification).length ? { qualification } : {}),
    /* Status pronto — a casca não decide se 93,1% é bom. */
    status:
      pct >= 100
        ? { code: "meta_batida", label: "META BATIDA", tone: "positive" }
        : pct >= 80
          ? { code: "no_ritmo", label: "NO RITMO", tone: "neutral" }
          : { code: "abaixo", label: "ABAIXO DA META", tone: "risk" },
    payload: {
      kind: "grafico",
      chartKind: "gauge",
      /* Gauge não tem eixo categórico — o rótulo vive na série e no título. */
      x: [],
      series: [{ label: "Atingimento", values: [pct], valueFormat: "percent" }],
      gauge: {
        min: 0,
        /* Teto VISUAL em 100. A casca limita a agulha e preserva o valor
           exato acima dele — foi para isso que o alpha.27 nasceu. */
        max: 100,
        value: pct,
        target: 100,
        valueFormat: "percent",
      },
    },
  };
}

export function itensIneditosComRessalva(dados: unknown): ObjetoVivo | null {
  const d = dados as {
    total_itens?: number;
    industria?: string | null;
    alerta_historico_curto?: string | null;
    itens?: Array<{
      produto_codigo?: string;
      produto?: string;
      valor?: number;
    }>;
  } | null;

  if (!d || typeof d.total_itens !== "number" || !Array.isArray(d.itens)) {
    return recusar(
      "itensIneditosComRessalva",
      "payload_invalido",
      "payload_inesperado",
      { dados: formaDe(d) },
    );
  }
  if (d.itens.length === 0)
    return recusar("itensIneditosComRessalva", "sem_itens", "vazio_legitimo");

  return {
    id: "itens-ineditos",
    kind: "lista",
    title: "Itens que estrearam",
    subtitle: d.industria ? `na ${d.industria}` : "na carteira",
    icon: "sparkles",
    weight: 0.75,
    accent: "violeta",
    ...(d.alerta_historico_curto
      ? { qualification: { caveat: d.alerta_historico_curto } }
      : {}),
    /* Base curta não invalida o número — qualifica. Por isso `neutral` com
       ressalva, e não `risk`: o dado está certo, o que muda é a leitura. */
    ...(d.alerta_historico_curto
      ? {
          status: {
            code: "base_curta",
            label: "BASE CURTA",
            tone: "neutral" as Tom,
          },
        }
      : {}),
    payload: {
      kind: "lista",
      items: d.itens.slice(0, 8).map((x) => ({
        name: String(x.produto_codigo ?? "?"),
        detail: `${brl(Number(x.valor ?? 0))} · ${String(x.produto ?? "").slice(0, 40)}`,
      })),
    },
  };
}

/**
 * O retorno em LOTE da `curva_abc_cruzada` — vários clientes de uma vez.
 *
 * 🔴 Corrigido em 2026-08-28, depois de Hamilton testar em produção. A versão
 * anterior só desenhava o cliente ÚNICO: o lote caía no `null` do
 * `gapDeCruzada`, e eu tinha escrito isso como comentário ("o retorno em lote
 * tem outra forma e não passa por aqui") sem nunca tratar.
 *
 * O efeito na tela foi o pior possível: ele perguntou *"compara a cobertura de
 * catálogo da REDE ANCORA, da CALPEN e da FORTBRAS"* — a pergunta que a tool
 * existe para responder — e recebeu **texto corrido**. Nenhum card.
 *
 * Um card por cliente, ordenado pelo dinheiro parado: é a fila de trabalho, e
 * comparar lado a lado é justamente para o que o lote serve.
 */
export function gapsDeLote(dados: unknown): ObjetoVivo[] {
  const d = dados as {
    escopo?: { descricao?: string };
    referencia?: { produtos?: number };
    clientes?: Array<{
      cliente?: string;
      comprou_do_catalogo?: number;
      nunca_comprou?: number;
      pct_cobertura?: number;
      gap_curva_A?: number;
      valor_do_gap_A?: number;
    }>;
  } | null;

  const lista = d?.clientes;
  if (!Array.isArray(lista) || lista.length === 0) return [];

  const referencia = d?.escopo?.descricao ?? "a referência";
  const total = d?.referencia?.produtos ?? 0;

  return lista.slice(0, 6).map((c, i) => {
    const valorA = c.valor_do_gap_A ?? 0;
    const gapA = c.gap_curva_A ?? 0;
    return {
      id: `gap-lote-${i}`,
      kind: "gap",
      title: `${c.cliente ?? "(sem nome)"} × ${referencia}`,
      subtitle: "cobertura de catálogo",
      icon: "target",
      /* Peso decrescente: o primeiro (maior gap) é o hub, os outros orbitam.
         A casca deriva escala e luz a partir daqui. */
      weight: Math.max(0.6, 0.95 - i * 0.07),
      accent: "ember" as const,
      status: classificarGap(valorA),
      payload: {
        kind: "gap",
        observed: `${c.comprou_do_catalogo ?? 0} de ${total} produtos comprados (${num(c.pct_cobertura ?? 0)}% do catálogo)`,
        expected:
          gapA > 0
            ? `${gapA} itens de curva A que ele nunca levou`
            : `${c.nunca_comprou ?? 0} produtos nunca comprados`,
        ...(valorA > 0 ? { impact: `${brl(valorA)} parados` } : {}),
      },
    };
  });
}

/**
 * `consultar_vendas_cruzado` (modo `serie_mensal`) → a CURVA SOBREPOSTA.
 *
 * Pedido de Hamilton (10/11/2026): "curva sobreposta mostrando as vendas gerais da
 * indústria X cruzado com as compras do cliente Y". Um gráfico de LINHAS, duas séries
 * no mesmo eixo de mês. Antes a tool devolvia uma matriz, o piso genérico não reconhecia
 * `celulas` e a resposta saía só em prosa — com total inventado pelo modelo.
 *
 * Nenhum número é calculado aqui: tudo vem do payload da tool (somado no SQL). O título
 * já diz o achado (participação do cliente) e o recorte diz se a curva é de UM cadastro.
 */
export function curvaSobreposta(dados: unknown): ObjetoVivo | null {
  const d = dados as {
    modo?: string;
    industria?: { nome?: string };
    cliente?: { nome?: string; cliente_id?: number; escopo?: string };
    totais?: { participacao_pct?: number | null };
    periodo?: { de?: string; ate?: string };
    meses?: Array<{
      mes?: string;
      industria_total?: number;
      cliente_valor?: number;
    }>;
  } | null;

  if (d?.modo !== "serie_mensal") {
    return recusar("curvaSobreposta", "outro_modo", "fora_do_escopo", {
      modo: typeof d?.modo,
    });
  }
  const meses = d.meses;
  if (!Array.isArray(meses) || meses.length === 0) {
    return recusar("curvaSobreposta", "sem_meses", "vazio_legitimo");
  }
  if (
    meses.some(
      (m) =>
        typeof m.mes !== "string" ||
        typeof m.industria_total !== "number" ||
        typeof m.cliente_valor !== "number",
    )
  ) {
    return recusar(
      "curvaSobreposta",
      "mes_nao_numerico",
      "payload_inesperado",
      { meses: formaDe(meses[0]) },
    );
  }

  const ind = d.industria?.nome ?? "a indústria";
  const cli = d.cliente?.nome ?? "o cliente";
  const pct = d.totais?.participacao_pct;
  const cod = d.cliente?.cliente_id;

  return {
    id: "curva-sobreposta",
    kind: "grafico",
    title:
      typeof pct === "number"
        ? `${cli} responde por ${num(pct)}% das vendas de ${ind}`
        : `Vendas de ${ind} e compras de ${cli}`,
    subtitle: d.periodo ? `${d.periodo.de} a ${d.periodo.ate}` : undefined,
    icon: "trending",
    weight: 0.95,
    accent: "lumina",
    /* Diz EXPLICITAMENTE que a curva é de UM cadastro — nunca de um grupo somado em silêncio. */
    qualification: {
      scope:
        typeof cod === "number"
          ? `curva de UM cadastro (código ${cod})`
          : "curva de UM cadastro",
    },
    payload: {
      kind: "grafico",
      chartKind: "line",
      x: meses.map((m) => mesCurto(String(m.mes))),
      series: [
        {
          label: `Vendas gerais ${ind}`,
          values: meses.map((m) => Number(m.industria_total)),
          valueFormat: "currency_brl",
        },
        {
          label: `Compras ${cli}`,
          values: meses.map((m) => Number(m.cliente_valor)),
          valueFormat: "currency_brl",
        },
      ],
    },
  };
}

/**
 * Monta os objetos 0.3 a partir do que as tools devolveram nesta pergunta.
 *
 * Devolve só o que existe: sem cruzada não há gap, e inventar bloco vazio
 * daria uma tela que promete e não entrega.
 */
export function objetosDoProtocolo03(dados: {
  cruzada?: unknown;
  comparativo?: unknown;
  ineditos?: unknown;
  vendas?: unknown;
  meta?: unknown;
  serieCruzada?: unknown;
  generico?: { nome: string; dados: unknown };
}): ObjetoVivo[] {
  const especificos = [
    /* A ficha de vendas (tabela + gráfico + ticket) vem primeiro quando
       existe: é a resposta, não o complemento. */
    ...fichaDeVendas(dados.vendas),
    /* Cliente único e LOTE são formas diferentes da mesma tool — só uma das
       duas produz objeto por chamada. */
    ...gapsDeLote(dados.cruzada),
    gapDeCruzada(dados.cruzada),
    comparativoAnual(dados.comparativo),
    ...serieComparativa(dados.comparativo),
    /* O velocímetro vem PRIMEIRO quando existe: se o REP perguntou da
       meta, ele é a resposta — o resto é contexto. */
    velocimetroDaMeta(dados.meta),
    curvaSobreposta(dados.serieCruzada),
    itensIneditosComRessalva(dados.ineditos),
  ].filter((x): x is ObjetoVivo => x !== null);

  if (especificos.length > 0) return especificos;

  /* ── O PISO ──────────────────────────────────────────────────────────────
     Nenhum construtor específico serviu. Se a tool devolveu LISTA, ela vira
     tabela genérica em vez de virar prosa numerada no texto.

     Só entra quando não há nada melhor: um construtor específico sabe o que a
     consulta significa (o que vira gráfico, o que vira métrica, que ressalva
     acompanha); este só garante que nenhuma lista chegue ao REP como
     parágrafo. Ver `ambienteGenerico.ts`. */
  if (!dados.generico) return [];
  return tabelaGenerica(
    dados.generico.dados,
    tituloDaTool(dados.generico.nome),
  );
}

/** Título honesto para a tabela genérica, a partir do nome da tool. */
function tituloDaTool(nome: string): string {
  const TITULOS: Record<string, string> = {
    consultar_itens_periodo: "Itens do período",
    consultar_pedidos: "Pedidos",
    consultar_pedidos_por_item: "Pedidos com esse item",
    ranking_clientes: "Ranking de clientes",
    curva_abc: "Curva ABC",
    curva_abc_cruzada: "Cruzamento de catálogo",
    clientes_em_risco: "Clientes em risco",
    agrupar_clientes_rede: "Clientes por rede",
    consultar_vendas_cruzado: "Vendas cruzadas",
    clientes_ocultos_estatisticas: "Clientes fora das estatísticas",
    clientes_que_sumiram: "Clientes que sumiram",
  };
  return TITULOS[nome] ?? "O que eu encontrei";
}
