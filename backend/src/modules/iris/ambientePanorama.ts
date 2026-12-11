/* ============================================================================
   O PAINEL DA IRIS ANALISTA — o que separa o V2 do V1.

   ── Por que existe (Hamilton, 2026-08-28) ─────────────────────────────────
   "O rep pede o faturamento mas a Iris, inconformada, mostra o faturamento
    mês a mês, por indústria, top 10 clientes, ticket médio… É o que vai
    separar o v2 do v1. Se a gente não inovar não existe motivo para o rep
    migrar de versão."

   E a constatação que destravou isto: a casca aceita OITO tipos de objeto
   (`metrica`, `lista`, `fluxo`, `alerta`, `narrativa`, `comparacao`,
   `grafico`, `relacao`) — e a ponte mandava só `narrativa`. A distância
   entre a tela que ele tinha e a que ele queria não era falta de
   infraestrutura: era texto onde cabia painel.

   ── A DIVISÃO DE TRABALHO (decisão de arquitetura) ────────────────────────
   ESQUELETO FIXO, ÊNFASE DELA.

   Este arquivo monta os objetos — sempre os mesmos tipos, na mesma ordem
   base — e a IRIS escreve a LEITURA por cima, decidindo o que é manchete e
   o que vira alerta. O motivo de não ser nenhum dos extremos:

     · painel 100% fixo é o V1 de novo (o REP não migra por isso);
     · painel 100% montado pelo modelo é imprevisível — dois REPs com a
       mesma pergunta veem telas diferentes, e quando ela erra, erra a tela
       inteira, não uma frase.

   Forma estável para o REP aprender onde olhar; hierarquia viva porque o
   `weight` e o que vira `alerta` mudam com o dado.

   ── CONTRATO DA CASCA (extraído do validador do bundle, não presumido) ────
     metrica  { kind, value, delta?, deltaPositive?, spark?: number[] }
     lista    { kind, items: [{ name, detail, severity? }] }
     grafico  { kind, chartKind: "line"|"bar", x: string[],
                series: [{ label, values: number[], valueFormat }] }
     alerta   { kind, text, emphasis? }
   `weight` é 0..1 e `accent` ∈ lumina | aureole | ember | violeta —
   objeto fora disso é DESCARTADO pela casca, sem aviso.
   ============================================================================ */

/** O que a tool `panorama_vendas` devolve. */
export interface Panorama {
  periodo: { de: string; ate: string };
  total: number;
  pedidos: number;
  clientes: number;
  ticket_medio: number;
  mes_a_mes: Array<{ mes: string; valor: number; pedidos: number }>;
  por_industria: Array<{ nome: string; valor: number; pedidos: number }>;
  top_clientes: Array<{ nome: string; valor: number; pedidos: number }>;
}

import { brlCurto } from "../../shared/formatoBR";

/* 🔴 O `brlCurto` daqui tinha a fronteira do milhão quebrada — `999.904,78`
   saía **"R$ 1.000 mil"**, um milhão escrito com a unidade errada. O defeito
   estava em QUATRO das seis cópias: era de classe, não desta. Consertado no
   dono único (IP-D-05), onde a promoção compara o ARREDONDADO contra o limite
   do degrau de cima. Ver `shared/formatoBR.ts`. */

const MES_CURTO = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

/** "2026-08" → "ago" (o eixo do gráfico tem 60 chars de teto e pouco espaço). */
function rotuloMes(iso: string): string {
  const m = Number(String(iso).slice(5, 7));
  return MES_CURTO[m - 1] ?? iso;
}

/**
 * ACHADOS — o que a análise viu, não o que ela contou.
 *
 * É aqui que o painel deixa de ser relatório. Cada achado é uma leitura que
 * MUDA A DECISÃO do REP, e só entra quando o dado a sustenta — nenhum é
 * decorativo, nenhum aparece "por padrão".
 */
export function acharAnomalias(
  p: Panorama,
): Array<{ texto: string; peso: number }> {
  const achados: Array<{ texto: string; peso: number }> = [];

  /* 1. CONCENTRAÇÃO — o cliente que É a carteira.
     Medido no lab: REDE ANCORA BH = R$ 513 mil de R$ 570 mil num vendedor.
     Isso é risco, não conquista: se ele sai, o ano vai junto. */
  const maior = p.top_clientes[0];
  if (maior && p.total > 0) {
    const pct = (100 * maior.valor) / p.total;
    if (pct >= 40) {
      achados.push({
        texto:
          `${maior.nome} é ${pct.toFixed(0)}% de tudo que você vendeu no período ` +
          `(${brlCurto(maior.valor)} de ${brlCurto(p.total)}). Se esse cliente parar, o período para junto.`,
        peso: pct >= 60 ? 1 : 0.9,
      });
    }
  }

  /* 2. MÊS VAZIO no meio da série — buraco que passa despercebido num total.
     Só conta mês CERCADO por meses com venda: o último mês pode estar só
     começando, e o primeiro pode ser o início da operação. */
  const meses = p.mes_a_mes;
  const vazios = meses.filter((m, i) => {
    if (i === 0 || i === meses.length - 1) return false;
    return m.valor === 0 && meses[i - 1].valor > 0 && meses[i + 1].valor > 0;
  });
  if (vazios.length > 0) {
    achados.push({
      texto:
        vazios.length === 1
          ? `${rotuloMes(vazios[0].mes)} não teve venda nenhuma — um mês inteiro em branco no meio do período.`
          : `${vazios.length} meses sem venda nenhuma no meio do período (${vazios.map((v) => rotuloMes(v.mes)).join(", ")}).`,
      peso: 0.95,
    });
  }

  /* 3. QUEDA FORTE do último mês fechado contra o anterior.
     Compara os dois ÚLTIMOS com venda — o mês corrente costuma estar
     parcial, e comparar parcial com cheio é o proxy que já nos custou 31
     pontos percentuais no dashboard (ver `dmaic-no-bi-do-repone.md`). */
  const comVenda = meses.filter((m) => m.valor > 0);
  if (comVenda.length >= 3) {
    const ultimo = comVenda[comVenda.length - 2]; // penúltimo: o último pode estar em curso
    const antes = comVenda[comVenda.length - 3];
    if (antes.valor > 0) {
      const varia = (100 * (ultimo.valor - antes.valor)) / antes.valor;
      if (varia <= -30) {
        achados.push({
          texto: `${rotuloMes(ultimo.mes)} caiu ${Math.abs(varia).toFixed(0)}% contra ${rotuloMes(antes.mes)} (${brlCurto(antes.valor)} → ${brlCurto(ultimo.valor)}).`,
          peso: 0.85,
        });
      }
    }
  }

  /* 4. UMA INDÚSTRIA CARREGANDO — o mesmo risco da concentração, do lado
     da representação: o REP depende da política comercial de uma marca só. */
  const ind = p.por_industria[0];
  if (ind && p.total > 0) {
    const pct = (100 * ind.valor) / p.total;
    if (pct >= 60) {
      achados.push({
        texto: `${ind.nome} responde por ${pct.toFixed(0)}% do período — sua carteira depende de uma marca só.`,
        peso: 0.8,
      });
    }
  }

  return achados.sort((a, b) => b.peso - a.peso);
}

/**
 * Monta o painel. `leitura` é o texto que a IRIS escreveu — ela entra como
 * manchete, e os objetos entram embaixo.
 */
export function ambientePanorama(
  p: Panorama,
  leitura: string,
  /** O tipo que o REP pediu pelo nome ("gráfico de linha"); `null` = não pediu, decide a forma do dado. */
  graficoPedido: "line" | "bar" | null = null,
) {
  const achados = acharAnomalias(p);
  const objetos: unknown[] = [];

  /* 1. O NÚMERO que ele pediu, grande. `spark` alimenta o mini-gráfico que a
     casca desenha dentro da própria métrica. */
  objetos.push({
    id: "total",
    kind: "metrica",
    title: "Faturamento no período",
    subtitle: `${p.pedidos} pedidos · ${p.clientes} clientes`,
    icon: "trending-up",
    weight: 1,
    accent: "lumina",
    payload: {
      kind: "metrica",
      value: brlCurto(p.total),
      delta: `ticket médio ${brlCurto(p.ticket_medio)}`,
      deltaPositive: true,
      spark: p.mes_a_mes.map((m) => m.valor),
    },
  });

  /* 2. O ACHADO mais forte vira ALERTA — é o objeto que a casca pinta com
     mais peso visual. Só entra se houver: painel sem anomalia é painel
     honesto, não painel vazio. */
  if (achados.length > 0) {
    objetos.push({
      id: "achado",
      kind: "alerta",
      title: "O que salta no período",
      icon: "alert",
      weight: 0.97,
      accent: "ember",
      payload: {
        kind: "alerta",
        text: achados[0].texto,
        emphasis:
          achados.length > 1
            ? achados[1].texto
            : "Leitura da IRIS sobre o período",
      },
    });
  }

  /* 3. A EVOLUÇÃO — o gráfico que o V1 não dá numa pergunta de chat. */
  if (p.mes_a_mes.length >= 2) {
    objetos.push({
      id: "evolucao",
      kind: "grafico",
      title: "Mês a mês",
      icon: "chart",
      weight: 0.9,
      accent: "lumina",
      payload: {
        kind: "grafico",
        /* Série NO TEMPO é linha (tendência), e o que o REP pediu por nome vence. Antes isto era
           `"bar"` fixo — um REP que escreveu "gráfico de linha" recebia barras (medido em 02/10).
           Com menos de 3 meses uma linha não mostra tendência: barras. */
        chartKind: graficoPedido ?? (p.mes_a_mes.length >= 3 ? "line" : "bar"),
        x: p.mes_a_mes.map((m) => rotuloMes(m.mes)),
        series: [
          {
            label: "Faturamento",
            values: p.mes_a_mes.map((m) => m.valor),
            valueFormat: "currency_brl",
          },
        ],
      },
    });
  }

  /* 4 e 5. DE ONDE VEM o dinheiro — por marca e por cliente.
     `detail` carrega o % porque é o que responde "isso é muito?". */
  const comPct = (lista: Panorama["por_industria"]) =>
    lista.slice(0, 6).map((x) => ({
      name: x.nome,
      detail: `${brlCurto(x.valor)} · ${p.total > 0 ? ((100 * x.valor) / p.total).toFixed(0) : 0}%`,
      severity:
        p.total > 0 && (100 * x.valor) / p.total >= 50 ? "atencao" : "calma",
    }));

  if (p.por_industria.length > 0) {
    objetos.push({
      id: "industrias",
      kind: "lista",
      title: "Por indústria",
      icon: "factory",
      weight: 0.85,
      accent: "aureole",
      payload: { kind: "lista", items: comPct(p.por_industria) },
    });
  }

  if (p.top_clientes.length > 0) {
    objetos.push({
      id: "clientes",
      kind: "lista",
      title: "Maiores clientes",
      icon: "users",
      weight: 0.8,
      accent: "violeta",
      payload: { kind: "lista", items: comPct(p.top_clientes) },
    });
  }

  return {
    cognition: "presente",
    focusStatement: leitura,
    objects: objetos,
    insights: [],
    timeline: [],
    suggestions: [
      { id: "s1", phrase: "Por que caiu?" },
      { id: "s2", phrase: "Quem parou de comprar?" },
      { id: "s3", phrase: "Mostre o ano todo" },
    ],
  };
}
