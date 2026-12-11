/* ============================================================================
   A FICHA DE VENDAS — tabela + gráfico + métrica, como Hamilton desenhou.

   ── O que motivou (Hamilton, 2026-08-28, com um mockup na mão) ────────────
   *"A Iris foi rebaixada a um simples BOT, respondendo apenas texto, muito
    longe do objetivo."*

   E ele estava certo. Medido na hora: **4 de 28 tools tinham superfície**
   (`panorama_vendas`, `curva_abc_cruzada`, `comparar_anos`, `itens_ineditos`).
   As outras 24 caíam em `narrativa` — a rota do "não sei", reaproveitada como
   resposta.

   ── O que NÃO era o problema ──────────────────────────────────────────────
   A casca. Ela aceita `metrica` (com `delta` e `spark`), `grafico` (linha e
   barra) e `relacao` (tabela com colunas tipadas) desde antes do 0.3 —
   conferido nos tipos do alpha.15, idênticos aos do alpha.14.

   **Quem não estava mandando éramos nós.** O SDK entregou um alpha para
   melhorar a leitura do texto; o texto é que não deveria estar ali.

   ── O desenho, na ordem da tela ───────────────────────────────────────────
     1. `relacao`  — a tabela mês a mês (pedidos, faturamento, ticket)
     2. `grafico`  — a mesma série, em linha: a forma que a tabela não mostra
     3. `metrica`  — o ticket médio do período, com o delta contra o anterior

   Três objetos da MESMA consulta. Não é redundância: a tabela dá o número
   exato, o gráfico dá a tendência, e a métrica dá o veredito. Quem lê a
   tabela procura um mês; quem olha o gráfico vê a curva.

   ── A lei que continua valendo ────────────────────────────────────────────
   Nenhum número aqui é calculado por modelo. Tudo vem da tool, e o `delta` é
   conta de divisão sobre dois períodos que o banco devolveu.
   ============================================================================ */
import type { ObjetoVivo } from "./ambienteGap";
import { brl, decimalBR } from "../../shared/formatoBR";

/* Do dono único. O `num` era idêntico ao de `ambienteGap.ts:99`. */
const num = decimalBR;

/**
 * Tira as chaves internas (`_valor`, `_a`, `_b`) antes de a linha atravessar
 * a fronteira do contrato.
 *
 * Elas existem porque a MESMA série alimenta dois consumidores com exigências
 * opostas: a `relacao` precisa de texto formatado (a casca não formata célula
 * — ver `moedaDaCelula.ts`), o `grafico` precisa de número. Guardar o bruto na
 * linha é o jeito barato de servir os dois sem recalcular.
 *
 * Mas campo não declarado em `columns` não tem por que viajar: o contrato é
 * público, e o que não é do contrato vira dívida de alguém.
 */
function semInternos<T extends Record<string, unknown>>(
  linhas: T[],
): Record<string, unknown>[] {
  return linhas.map((l) =>
    Object.fromEntries(Object.entries(l).filter(([k]) => !k.startsWith("_"))),
  );
}

/** `2026-07` → `jul/26`. A tabela do REP não lê ISO. */
const MESES = [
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
export function mesCurto(iso: string): string {
  const [ano, mes] = iso.split("-");
  const i = Number(mes) - 1;
  return i >= 0 && i < 12 ? `${MESES[i]}/${ano.slice(2)}` : iso;
}

interface Grupo {
  rotulo?: string;
  valor?: number;
  pecas?: number;
  pedidos?: number;
  pct?: number;
}

interface Vendas {
  periodo?: { de?: string; ate?: string };
  filtros?: { cliente?: string | null; industria?: string | null };
  agrupado_por?: string | null;
  total?: {
    valor?: number;
    pecas?: number;
    pedidos?: number;
    clientes?: number;
  };
  grupos?: Grupo[] | null;
}

/**
 * O período sem série: só o indicador (CC-E-16).
 *
 * Quando a consulta não agrupa, existe UM número — o total do recorte. Ele
 * sobe como manchete e nada mais é desenhado: sem série não há tendência, e
 * gráfico de um ponto é enfeite fingindo análise.
 *
 * ⚠️ `valor` precisa existir e ser número. Ausência devolve `[]` — é o
 * contrato da casa: ausência é resposta válida, zero demonstrativo não é.
 */
function soManchete(d: Vendas | null): ObjetoVivo[] {
  const valor = d?.total?.valor;
  if (typeof valor !== "number" || !Number.isFinite(valor)) return [];

  const pedidos = Number(d?.total?.pedidos ?? 0);
  const alvo = d?.filtros?.cliente ?? d?.filtros?.industria ?? null;

  return [
    {
      id: "vendas-total",
      kind: "metrica",
      title: `Faturamento do período${alvo ? ` · ${alvo}` : ""}`,
      subtitle: d?.periodo ? `${d.periodo.de} a ${d.periodo.ate}` : undefined,
      icon: "dollar",
      /* Peso 1 e SOZINHO: é o único objeto emitido, então o topo é
         inequívoco. Ver a regra v3 da casca em `ambienteVendas.test.ts`. */
      weight: 1,
      accent: "lumina",
      payload: {
        /* 🔴 `delta`, não `subtitle` (14/09/2026, achado na primeira pergunta
           feita à IRIS depois do deploy do dia). O `MetricPayload` do
           Protocolo 0.3 aceita SÓ `kind | value | delta | deltaPositive |
           spark` — `subtitle` é campo do OBJETO, e aqui o topo já o usa para
           o período. Com `rejeitarInvalido`, a chave a mais derruba o objeto
           inteiro: a manchete deste caminho podia não chegar à tela.

           `delta` é o campo feito para complementar o número, e é o que
           `ambientePanorama` e o `environment.controller` já usam. Mesmo
           defeito que corrigi no piso genérico horas antes — este construtor
           não foi tocado então, e só apareceu quando a pergunta foi feita. */
        kind: "metrica",
        value: brl(valor),
        ...(pedidos > 0 ? { delta: `${pedidos} registro(s) no período` } : {}),
      },
    },
  ];
}

/**
 * `consultar_vendas_periodo` agrupado por MÊS → a ficha completa.
 *
 * Só desenha quando o eixo é `mês`: é a série temporal que justifica gráfico.
 * Por indústria ou cliente, a lista já resolve — forçar linha ali daria um
 * gráfico de categorias fingindo ser tendência.
 */
export function fichaDeVendas(dados: unknown): ObjetoVivo[] {
  const d = dados as Vendas | null;
  const grupos = d?.grupos;

  /* 🔴 O TOTAL SOZINHO TAMBÉM É RESPOSTA (CC-E-16, 2026-09-12).
     Medido: para "quanto eu vendi em agosto?", a IRIS chama `minhas_vendas`
     SEM agrupamento — o que é semanticamente certo, é um mês só. O retorno
     tem `total` e nenhum `grupos`, e a ficha devolvia `[]`: o REP recebia
     tabela de uma linha, sem o número grande que a pergunta pedia.

     Sem série não há tabela nem gráfico — e não se inventa um. O que existe
     é o indicador, e ele basta: é exatamente o que foi perguntado. */
  if (!Array.isArray(grupos) || grupos.length === 0) {
    return soManchete(d);
  }
  if (d?.agrupado_por !== "mês") return [];

  /* A série vem ordenada cronologicamente pela tool (ORDER BY rotulo ASC). */
  const linhas = grupos.filter((g) => typeof g.valor === "number");
  if (linhas.length === 0) return [];

  const alvo = d?.filtros?.cliente ?? d?.filtros?.industria ?? null;
  const sufixo = alvo ? ` · ${alvo}` : "";
  const totalValor = Number(d?.total?.valor ?? 0);
  const totalPedidos = Number(d?.total?.pedidos ?? 0);

  /* ── 1. A TABELA ──────────────────────────────────────────────────────
     Com o ticket médio POR LINHA, que é o que a imagem mostra e nenhuma
     tool devolvia: é divisão de dois números que já vieram. */
  const rows = linhas.map((g) => {
    const valor = Number(g.valor);
    const pedidos = Number(g.pedidos ?? 0);
    return {
      mes: mesCurto(String(g.rotulo)),
      pedidos,
      /* Formatado como TEXTO: a casca não aplica `currency_brl` em célula de
         `relacao` — ver `moedaDaCelula.ts`. O gráfico abaixo continua com
         NÚMERO, porque lá ela formata. */
      /* NÚMERO: a casca formata `currency_brl` desde o alpha.18, e assim a
         coluna ORDENA. O gráfico usa a mesma série, sem cópia interna. */
      faturamento: Number(valor.toFixed(2)),
      ticket: pedidos > 0 ? Number((valor / pedidos).toFixed(2)) : 0,
    };
  });

  const objetos: ObjetoVivo[] = [
    /* ── 0. A MANCHETE — o total, que responde a pergunta ────────────────
       🔴 Recado da casca (2026-09-12): "quanto eu vendi em agosto?" abria com
       a frase de foco, sem número em escala de manchete. O valor SEMPRE
       existiu — só vivia dentro da tabela, e a casca não promove o que o
       produto não emitiu com o maior peso (inventar número está fora de
       questão, e ela não inventa).

       🔴 CONTRATO DA CASCA — PESO 1 É EXCLUSIVO (confirmado por João,
       12/09, commit `b3c2eca` da casca). A regra de promoção é:

           maiorPeso = max(weight de todos os objetos da zona)
           noTopo    = objetos com weight >= maiorPeso
           manchete  = noTopo.length === 1 && noTopo[0].kind === "metrica"

       Ou seja: **empate NÃO desempata — MATA a manchete.** Dois objetos no
       mesmo peso máximo e o turno inteiro volta a ser painel, sem número
       grande. E se o topo for tabela, gráfico ou narrativa, também não sobe:
       o topo tem de ser um INDICADOR.

       ⚠️ Ao acrescentar objeto NOVO neste ambiente, dê peso **menor que 1**.
       Um segundo peso 1 aqui apaga a manchete sem erro nenhum aparecer — e
       é o tipo de regressão que só a tela acusa, nunca o teste de array.

       Por isso a tabela está em 0,95 e o total SOZINHO em 1. E é o TOTAL que
       sobe, nunca o ticket médio (0,85): a pergunta foi "quanto vendi", não
       "quanto por pedido". */
    {
      id: "vendas-total",
      kind: "metrica",
      title: `Faturamento do período${sufixo}`,
      subtitle: d?.periodo ? `${d.periodo.de} a ${d.periodo.ate}` : undefined,
      icon: "dollar",
      weight: 1,
      accent: "lumina",
      payload: {
        /* `delta`, não `subtitle` — ver a nota no `soManchete` acima. O topo
           do objeto já carrega o período; o payload só aceita as cinco
           chaves do contrato. */
        kind: "metrica",
        value: brl(totalValor),
        ...(totalPedidos > 0
          ? { delta: `${totalPedidos} pedido(s) no período` }
          : {}),
      },
    },
    {
      id: "vendas-tabela",
      kind: "relacao",
      title: `Faturamento mês a mês${sufixo}`,
      subtitle: d?.periodo ? `${d.periodo.de} a ${d.periodo.ate}` : undefined,
      icon: "table",
      /* 0,95 e não 1: ver a nota de peso no objeto acima. */
      weight: 0.95,
      accent: "lumina",
      payload: {
        kind: "relacao",
        columns: [
          { key: "mes", label: "Mês", format: "text" },
          { key: "pedidos", label: "Pedidos", format: "integer" },
          { key: "faturamento", label: "Faturamento", format: "currency_brl" },
          { key: "ticket", label: "Ticket médio", format: "currency_brl" },
        ],
        rows: semInternos(rows),
        totalRows: rows.length,
        displayedRows: rows.length,
        truncated: false,
      },
    },

    /* ── 2. O GRÁFICO ───────────────────────────────────────────────────
       A mesma série. A tabela dá o número exato; a linha dá a FORMA — e
       forma é o que faz o REP perguntar "por que caiu em março?". */
    {
      id: "vendas-grafico",
      kind: "grafico",
      title: "Evolução do faturamento",
      icon: "trending",
      weight: 0.9,
      accent: "aureole",
      payload: {
        kind: "grafico",
        chartKind: "line",
        x: rows.map((r) => r.mes),
        series: [
          {
            label: "Faturamento",
            values: rows.map((r) => r.faturamento),
            valueFormat: "currency_brl",
          },
        ],
      },
    },
  ];

  /* ── 3. A MÉTRICA, com o delta ────────────────────────────────────────
     O ticket médio do período, comparado com a PRIMEIRA METADE dele. Não é
     "mesmo período do ano anterior" (isso é `comparar_anos`, e exige a outra
     tool) — é a tendência DENTRO do recorte pedido, que é o que a série já
     tem em mãos. O rótulo diz qual comparação é, para ninguém supor a outra. */
  if (totalPedidos > 0) {
    const ticket = totalValor / totalPedidos;
    const meio = Math.floor(rows.length / 2);
    let delta: string | undefined;
    let positivo: boolean | undefined;

    if (rows.length >= 4 && meio > 0) {
      const somaTicket = (parte: typeof rows) => {
        const v = parte.reduce((s, r) => s + r.faturamento, 0);
        const p = parte.reduce((s, r) => s + r.pedidos, 0);
        return p > 0 ? v / p : 0;
      };
      const antes = somaTicket(rows.slice(0, meio));
      const depois = somaTicket(rows.slice(meio));
      if (antes > 0) {
        const pct = ((depois - antes) / antes) * 100;
        delta = `${pct > 0 ? "↑" : "↓"} ${num(Number(Math.abs(pct).toFixed(1)))}% na 2ª metade do período`;
        positivo = pct >= 0;
      }
    }

    objetos.push({
      id: "vendas-ticket",
      kind: "metrica",
      title: "Ticket médio",
      subtitle: `${totalPedidos} pedido(s) no período`,
      icon: "receipt",
      weight: 0.85,
      accent: "violeta",
      payload: {
        kind: "metrica",
        value: brl(ticket),
        ...(delta ? { delta, deltaPositive: positivo } : {}),
        /* `spark` é o mini-gráfico do card — a casca já sabia desenhar, e
           nós nunca tínhamos mandado. */
        spark: rows.filter((r) => r.pedidos > 0).map((r) => r.ticket),
      },
    });
  }

  return objetos;
}

/* ============================================================================
   O COMPARATIVO ANUAL COM SÉRIE — a tabela que ela desenhava em texto.

   🔴 Achado ao validar o alpha.16 (2026-08-28): perguntado "quanto vendi mês a
   mês em 2026?", a IRIS chamou `comparar_anos` e escreveu a tabela EM MARKDOWN
   dentro do texto — `| Mês | 2025 | 2026 |` com pipes crus na tela.

   Ela tinha os dados de uma `relacao` na mão e narrou. E não era culpa dela:
   o prompt nunca disse que não se tabula em texto (corrigido lá também), e
   este construtor não existia. Faltavam os dois lados.

   O `comparativoAnual` do `ambienteGap.ts` continua desenhando o CARD com o
   recorte e a ressalva — aquilo funciona e é a leitura. O que faltava era a
   SÉRIE, quando ela existe.
   ============================================================================ */

interface LinhaAno {
  rotulo?: string;
  valor_a?: number;
  valor_b?: number;
  variacao_pct?: number | null;
  nota?: string;
}

interface Comparativo {
  ano_a?: number;
  ano_b?: number;
  linhas?: LinhaAno[] | null;
  agrupado_por?: string | null;
}

/**
 * `comparar_anos` agrupado por mês → tabela + gráfico de DUAS linhas.
 *
 * Duas séries no mesmo gráfico é o ponto: ver 2026 correr por cima ou por
 * baixo de 2025 responde "estou melhor?" antes de qualquer percentual.
 */
export function serieComparativa(dados: unknown): ObjetoVivo[] {
  const d = dados as Comparativo | null;
  const linhas = d?.linhas;
  if (!Array.isArray(linhas) || linhas.length === 0) return [];
  if (d?.agrupado_por !== "mes") return [];

  const anoA = d?.ano_a ?? 0;
  const anoB = d?.ano_b ?? 0;

  const rows = linhas.map((l) => ({
    mes: String(l.rotulo ?? ""),
    /* Texto formatado pelo mesmo motivo da ficha (ver `moedaDaCelula.ts`);
       o gráfico das duas curvas usa os brutos guardados abaixo. */
    [`a${anoA}`]: Number(Number(l.valor_a ?? 0).toFixed(2)),
    [`a${anoB}`]: Number(Number(l.valor_b ?? 0).toFixed(2)),
    /* `variacao_pct` é `null` quando a base é zero — "de nada para alguma
       coisa" não tem percentual. Vira o texto da `nota`, que a tool já
       escreveu ("só no ano novo" / "sumiu no ano novo"). */
    variacao:
      typeof l.variacao_pct === "number"
        ? `${l.variacao_pct > 0 ? "+" : ""}${num(l.variacao_pct)}%`
        : (l.nota ?? "—"),
  }));

  return [
    {
      id: "comparativo-tabela",
      kind: "relacao",
      title: `${anoB} contra ${anoA}, mês a mês`,
      icon: "table",
      weight: 0.95,
      accent: "lumina",
      payload: {
        kind: "relacao",
        columns: [
          { key: "mes", label: "Mês", format: "text" },
          { key: `a${anoA}`, label: String(anoA), format: "currency_brl" },
          { key: `a${anoB}`, label: String(anoB), format: "currency_brl" },
          { key: "variacao", label: "Variação", format: "text" },
        ],
        rows: semInternos(rows),
        totalRows: rows.length,
        displayedRows: rows.length,
        truncated: false,
      },
    },
    {
      id: "comparativo-grafico",
      kind: "grafico",
      title: "As duas curvas",
      icon: "trending",
      weight: 0.88,
      accent: "aureole",
      payload: {
        kind: "grafico",
        chartKind: "line",
        x: rows.map((r) => r.mes as string),
        /* Duas séries: ver uma correr por cima da outra responde "estou
           melhor?" antes de qualquer percentual. */
        series: [
          {
            label: String(anoA),
            values: rows.map((r) => Number(r[`a${anoA}`])),
            valueFormat: "currency_brl",
          },
          {
            label: String(anoB),
            values: rows.map((r) => Number(r[`a${anoB}`])),
            valueFormat: "currency_brl",
          },
        ],
      },
    },
  ];
}
