/* ============================================================================
   A SUPERFÍCIE GENÉRICA — toda tool que devolve LISTA vira tabela.

   ── O caminho até aqui (2026-08-28) ──────────────────────────────────────
   Hamilton: *"A Iris foi rebaixada a um simples BOT, respondendo apenas
   texto."*

   Tentativa 1 — construtor por tool. Certo, e feito para 5. Mas são 28, e a
   cada pergunta o modelo escolhe outra: ele fugiu para uma que eu não tinha
   coberto na PRIMEIRA vez que testei.

   Tentativa 2 — lei no prompt ("não desenhe tabela no texto"). Ela tabulou
   assim mesmo: 45 pipes medidos na tela, com a lei já lá.

   Tentativa 3 — rede que converte markdown em `relacao` (`tabelaDoTexto.ts`).
   Funcionou para tabela. Aí ela respondeu a mesma coisa em LISTA NUMERADA —
   "1. KIT DO AMORTECEDOR … Quantidade: 815 unidades - Valor Total:
   R$ 29.264,64 - Pedidos: 4  2. SUPORTE …" — um parágrafo de 11 linhas com
   os mesmos números dentro. Zero pipes, e o REP lendo prosa onde devia ver
   tabela. **A lei do prompt já proibia lista numerada. Ela fez.**

   ── A conclusão, e é ela que justifica este arquivo ──────────────────────
   Não se corrige a FORMA da resposta pedindo ao modelo que mude a forma.
   Enquanto o dado só existir dentro do texto dele, ele decide como desenhar.

   O dado já vem estruturado da TOOL. Este módulo pega o resultado da tool —
   não o texto — e monta a tabela. O que o modelo escrever vira a LEITURA, que
   é o trabalho dele.

   ── O que ele NÃO faz ────────────────────────────────────────────────────
   Não substitui construtor específico. Um construtor sabe o que a consulta
   significa: qual coluna vira gráfico, qual número vira métrica com delta,
   qual ressalva acompanha (`fichaDeVendas`, `serieComparativa`, `gapDeCruzada`
   fazem isso). Este aqui só garante o PISO: **nenhuma lista chega ao REP como
   prosa.** As tools que já têm construtor não passam por aqui.
   ============================================================================ */
import type { ObjetoVivo } from "./ambienteGap";

/** Nomes de array que as tools usam para "a lista do resultado". */
const CHAVES_DE_LISTA = [
  "grupos",
  "clientes",
  "itens",
  "pedidos",
  "linhas",
  "produtos",
  "industrias",
  /* `clientes_em_risco` (régua de churn): ver `projetarEmRisco`. */
  "emRisco",
] as const;

/**
 * A UNIDADE que a manchete do piso conta — por chave de lista.
 *
 * "281" sozinho não é indicador: é um número sem substantivo. O REP precisa
 * ler "281 clientes". A chave da lista é o que a tool escolheu chamar aquilo,
 * então ela é a fonte honesta da unidade — não uma adivinhação sobre o
 * conteúdo das linhas.
 */
const UNIDADE_DA_LISTA: Record<string, string> = {
  grupos: "itens",
  clientes: "clientes",
  itens: "itens",
  pedidos: "pedidos",
  linhas: "registros",
  produtos: "produtos",
  industrias: "indústrias",
  emRisco: "clientes em risco",
};

/** Rótulo humano para a coluna, a partir do nome do campo. */
const ROTULOS: Record<string, string> = {
  rotulo: "Item",
  nome: "Nome",
  codigo: "Código",
  cliente: "Cliente",
  /* Sem isto o rótulo automático escrevia "Cnpj" — sigla capitalizada como se
     fosse palavra. O REP lê CNPJ, e é assim que está em toda a ficha. */
  cnpj: "CNPJ",
  uf: "UF",
  industria: "Indústria",
  valor: "Valor",
  valor_total: "Valor total",
  faturamento: "Faturamento",
  pecas: "Peças",
  quantidade: "Quantidade",
  pedidos: "Pedidos",
  /* 🔴 Os três nomes que `minhas_vendas` devolve (14/09/2026). Sem eles o
     rótulo automático escrevia "Total valor" e "Qtd itens" na tela do REP —
     e, pior, o campo não entrava em DINHEIRO/CONTAGEM: ia como texto. */
  total_valor: "Faturamento",
  total_quantidade: "Quantidade",
  qtd_itens: "Itens",
  pct: "% do total",
  ticket: "Ticket médio",
  data: "Data",
  situacao: "Situação",
  classe: "Classe",
  dias_parado: "Dias parado",
  ritmo_dias: "Ritmo (dias)",
  valor_em_risco: "Valor em risco",
};

/** Campos que são DINHEIRO. Lista fechada: adivinhar dinheiro erra caro. */
const DINHEIRO = new Set([
  "valor",
  "valor_total",
  /* `minhas_vendas` agrupada devolve `SUM(valor)::numeric AS total_valor`.
     MEDIDO em 14/09/2026: a célula chegou "573377.5" e a coluna saiu `text` —
     o REP lia 573377.5 onde devia ler R$ 573.377,50. */
  "total_valor",
  "faturamento",
  "ticket",
  "preco",
  "preco_medio",
  "receita",
  "valor_em_risco",
]);

/** Campos de CONTAGEM — inteiro com separador de milhar. */
const CONTAGEM = new Set([
  "pecas",
  "quantidade",
  /* Os dois de `minhas_vendas` agrupada — mesma medição de 14/09. */
  "total_quantidade",
  "qtd_itens",
  "pedidos",
  "clientes",
  "itens",
  "unidades",
  "dias_parado",
  "ritmo_dias",
]);

/**
 * Campos que não interessam ao REP na tabela: ids internos, chaves de
 * junção e o que só serve para a IRIS raciocinar.
 */
const OCULTOS = new Set([
  "id",
  "codigo_interno",
  "total_real",
  "vendedor_id",
  "cli_codigo",
  /* 🔴 `cliente_id` é o `cli_codigo` com o nome que a view `v_iris_clientes`
     usa — mesmo id interno, outro rótulo, e por isso escapava desta lista.
     Não foi palpite: a C-03 REPROVOU em produção, na tela do REP, em 15/09
     (`tabela-generica.cliente_id`), com o contrato declarando `interno`. É a
     primeira vez que a suíte de conformidade pega um defeito sozinha. */
  "cliente_id",
  "for_codigo",
]);

/* ⚠️ ESTA LISTA COBRE A MINORIA, e isso está MEDIDO (15/09): as tools
   devolvem NOVE nomes de id, e três dos maiores ficam de fora —
   `industria_id` (38 ocorrências), `pro_id` (15), `produto_id`/`de_id`/
   `para_id` (12). Com `cliente_id` dentro, são 112 ocorrências cobertas
   contra 65 vazando.

   O conserto de RAIZ não é continuar a lista: é a tabela consultar o
   CONTRATO — todo campo com `papel: "interno"` some da tela, para qualquer
   tool contratada, presente e futura. A peça que falta é a assinatura:
   `tabelaGenerica(dados, titulo)` não recebe o nome da tool, embora a
   chamada de produção (`ambienteGap.ts:571`) o tenha em mãos e o descarte
   em `tituloDaTool(dados.generico.nome)`.

   Hamilton decidiu (15/09) fazer o caso agora e a raiz quando houver o
   SEGUNDO contrato: hoje há um só (`minha_carteira`), e mudar contrato
   interno para servir uma tool é plano, não caso de uso. Quando houver dois,
   o critério declarado passa a valer mais que a lista — e esta vira a rede
   para tool SEM contrato, que continuará existindo. */

/** Campos de DATA — chegam em ISO das tools e saem em pt-BR na tela. */
const DATAS = new Set([
  "data",
  "ultima_compra",
  "primeira_compra",
  "data_cadastro",
  "vencimento",
  "emissao",
]);

/** Teto de caracteres numa célula de texto. Ver o corte no `rows.map`. */
const LIMITE_TEXTO = 42;

function rotuloDe(campo: string): string {
  if (ROTULOS[campo]) return ROTULOS[campo];
  /* `valor_medio` → "Valor medio". Sem inventar acento onde não sei. */
  const t = campo.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * `12345678000199` → `12.345.678/0001-99`.
 *
 * Só com 14 dígitos: qualquer outra coisa volta como veio. Ver o porquê no
 * ponto de uso, no `rows.map`.
 */
function mascararCnpj(d: string): string {
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/**
 * O valor como NÚMERO, ou `null` se não for número nenhum.
 *
 * 🔴 Por que não basta `typeof v === "number"` (medido em 14/09/2026):
 * o driver `pg` devolve `SUM(x)::numeric` como **string** — de propósito, para
 * não perder precisão em valor que não cabe no double. Então `total_valor`
 * chegava aqui como `"573377.5"`, falhava no gate de tipo, caía no ramo de
 * texto e ia para a tela como `573377.5` — sem R$, sem separador, e sem
 * ordenar como número na coluna.
 *
 * A conversão é aqui e não no emissor porque o defeito é de FRONTEIRA: cada
 * tool que soma no banco produziria a mesma string, e consertar tool por tool
 * deixa a próxima repetir. O gate continua fechado — string que não é número
 * devolve `null` e segue para o ramo de texto, como sempre.
 */
function numerico(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.trim();
  /* Só o que o Postgres emite para numeric/int: dígitos, sinal e ponto
     decimal. Nada de `Number("")` (que é 0) nem de "1e5" vindo de texto
     livre — na dúvida, texto. */
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const ESTADO_DO_CHURN: Record<string, string> = {
  SANGRANDO: "Sangrando",
  ENCOLHENDO: "Encolhendo",
  ATRASADO: "Atrasado",
  PERDIDO: "Perdido",
};

/**
 * `clientes_em_risco` devolve objetos largos e em camelCase (ids internos,
 * volumes, a frase do motivo). Na tela vai o que o REP lê: quem, onde, em que
 * estado, há quantos dias, e quanto dinheiro está em risco. Ids ficam de fora.
 */
function projetarEmRisco(l: Record<string, unknown>): Record<string, unknown> {
  return {
    cliente: l.nome ?? null,
    cidade: l.cidade ?? null,
    uf: l.uf ?? null,
    situacao: ESTADO_DO_CHURN[String(l.estado)] ?? String(l.estado ?? ""),
    dias_parado: l.diasParado ?? null,
    ritmo_dias: l.ritmoDias ?? null,
    valor_em_risco: l.valorEmRisco ?? null,
  };
}

/** Acha a lista dentro do resultado da tool. */
function acharLista(
  dados: unknown,
): { chave: string; linhas: Record<string, unknown>[] } | null {
  if (!dados || typeof dados !== "object") return null;
  const obj = dados as Record<string, unknown>;

  for (const chave of CHAVES_DE_LISTA) {
    const v = obj[chave];
    if (
      Array.isArray(v) &&
      v.length >= 2 &&
      v.every((x) => x !== null && typeof x === "object" && !Array.isArray(x))
    ) {
      const linhas = v as Record<string, unknown>[];
      return {
        chave,
        linhas: chave === "emRisco" ? linhas.map(projetarEmRisco) : linhas,
      };
    }
  }
  return null;
}

/**
 * Resultado de tool → uma `relacao`, quando ele contém uma lista de linhas.
 *
 * Devolve `[]` (e o texto segue sozinho) quando não há lista reconhecível,
 * quando ela tem menos de 2 linhas — uma linha só é frase, não tabela — ou
 * quando as linhas não compartilham campos. **Na dúvida, não desenha.**
 */
export function tabelaGenerica(dados: unknown, titulo: string): ObjetoVivo[] {
  const achado = acharLista(dados);
  if (!achado) return [];

  const { linhas } = achado;

  /* Só os campos que TODAS as linhas têm — coluna pela metade confunde mais
     do que informa. E nada de valor composto: objeto ou array numa célula
     viraria "[object Object]" na tela. */
  const campos = Object.keys(linhas[0]).filter((k) => {
    if (OCULTOS.has(k)) return false;
    return linhas.every((l) => {
      if (!(k in l)) return false;
      const v = l[k];
      return v === null || typeof v !== "object";
    });
  });
  if (campos.length < 2) return [];

  const columns = campos.map((c) => ({
    key: c,
    label: rotuloDe(c),
    /* 🔴 `date` FALTAVA no mapa (14/09/2026, achado do gerente da casca).
       O bloco de conversão abaixo já traduzia o valor de `2025-10-22` para
       `22/10/2025`, mas a COLUNA continuava saindo `format: "text"` — o dado
       chegava formatado e declarado como outra coisa. A casca então não sabe
       que aquilo é data: não alinha, não ordena como data, e um contrato que
       declare o papel `data` pega a contradição na hora. */
    format: (DINHEIRO.has(c)
      ? "currency_brl"
      : CONTAGEM.has(c)
        ? "integer"
        : DATAS.has(c)
          ? "date"
          : "text") as "text" | "currency_brl" | "integer" | "date",
  }));

  /* Tudo vai como NÚMERO: a casca formata `currency_brl` (alpha.18) e
     `integer` (alpha.19). O contorno que existia aqui foi removido, e as
     colunas numéricas voltaram a ORDENAR. */
  const rows = linhas.map((l) => {
    const linha: Record<string, string | number> = {};
    for (const c of campos) {
      const v = l[c];
      if (v === null || v === undefined) {
        linha[c] = "—";
      } else if (DINHEIRO.has(c) && numerico(v) !== null) {
        /* NÚMERO: a casca formata moeda desde o alpha.18 — e a coluna ordena. */
        linha[c] = numerico(v)!;
      } else if (CONTAGEM.has(c) && numerico(v) !== null) {
        /* NÚMERO: a casca formata `integer` desde o alpha.19 (gate por tipo,
           `Number.isSafeInteger`) — e assim a coluna também ORDENA. */
        linha[c] = numerico(v)!;
      } else if (c === "cnpj" && typeof v === "string") {
        /* 🔴 CNPJ CRU NA TELA (medido em 14/09/2026): a lista de clientes que
           sumiram mostrava `00000000000003`. A regra 7 do CLAUDE.md é
           explícita — "Máscara SEMPRE: formatado na ficha E no grid. Grid
           sempre com CNPJ formatado".

           E a coluna FICA, por decisão de Hamilton no mesmo dia: os clientes
           têm muitas FILIAIS, e o nome sozinho não distingue uma da outra. O
           CNPJ é o que diz qual loja da rede sumiu. Não é dado acessório
           herdado da tool: é o identificador que o REP usa.

           A máscara mora AQUI e não nas tools porque dez tools devolvem
           `cnpj` — resolver em cada uma é a receita para a décima primeira
           nascer crua. É a mesma fronteira onde a data ISO vira dd/mm/aaaa. */
        const d = v.replace(/\D/g, "");
        /* 14 dígitos ou nada: mascarar o que não é CNPJ produziria lixo com
           cara de documento. Medido no mesmo dia — uma linha trazia `01`
           (o agrupador "INATIVOS" do legado, sem UF). Formatar aquilo daria
           "0" com pontos, que é pior que o dado cru: mente sobre o formato. */
        linha[c] = d.length === 14 ? mascararCnpj(d) : v;
      } else if (DATAS.has(c) && typeof v === "string") {
        /* 🔴 `2025-10-22` na tela do REP (visto em 2026-08-29). O ISO é o
           formato de TRANSPORTE — quem lê é brasileiro e lê 22/10/2025.
           As tools devolvem ISO de propósito (ordenável, sem ambiguidade);
           a conversão é aqui, na fronteira da tela. */
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
        linha[c] = m ? `${m[3]}/${m[2]}/${m[1]}` : v;
      } else if (c === "pct" && typeof v === "number") {
        linha[c] =
          `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
      } else {
        /* Nome de produto no legado chega com a descrição inteira ("KIT DO
           AMORTECEDOR SUSPENSÃO DIANTEIRA - 01 LADO - PARCIAL ( VEÍCULOS SEM
           AR CONDICIONADO)", 78 caracteres). Medido na tela: essa coluna
           tomou 590 de 862px e empurrou as numéricas para fora do card.

           A casca dimensiona as colunas sozinha (não há `width` no contrato),
           então o controle é aqui: corta no limite e marca com reticências,
           que é honesto — o REP vê que há mais texto. O código ao lado
           identifica o item sem ambiguidade. */
        const texto = String(v);
        linha[c] =
          texto.length > LIMITE_TEXTO
            ? texto.slice(0, LIMITE_TEXTO - 1).trimEnd() + "…"
            : texto;
      }
    }
    return linha;
  });

  /* `mostrando`/`truncado` vêm das tools que paginam — é a honestidade de
     "esta é a página, não o total", que já existia no retorno delas.

     Algumas tools usam um nome de total específico para o significado da
     lista. `clientes_que_sumiram`, por exemplo, devolve `sumiram` (e também
     `compraram_no_base`); usar o primeiro número disponível seria capaz de
     escrever 17 no cabeçalho de uma lista que tem 16. O total abaixo é,
     portanto, deliberadamente explícito por forma do payload. */
  const d = dados as Record<string, unknown>;
  const emRiscoTotal = (d.referencia as { emRiscoTotal?: unknown } | undefined)
    ?.emRiscoTotal;
  const totalDaLista =
    achado.chave === "emRisco" && typeof emRiscoTotal === "number"
      ? emRiscoTotal
      : achado.chave === "clientes" && typeof d.sumiram === "number"
        ? /* I4 (F2.2b): com o recorte a lista é só da carteira (fonte `propria`); o total ao lado dela é o da carteira. */
          d.recorte === "carteira_propria" &&
          typeof (d.na_carteira as { sumiram?: unknown } | undefined)
            ?.sumiram === "number"
          ? (d.na_carteira as { sumiram: number }).sumiram
          : d.sumiram
        : typeof d.grupos_no_total === "number"
          ? d.grupos_no_total
          : /* 🔴 `total_clientes` — o total de `minha_carteira` (14/09/2026,
             achado do gerente da casca ao reconstruir o payload real).

             ⚠️ E aqui eu errei DUAS vezes no mesmo dia: o comentário abaixo
             dizia que `minha_carteira` emite `total_linhas`. Ela não emite —
             emite `total_clientes` (minha-carteira.ts:71), com o número
             VERDADEIRO da carteira, não o recortado. Escrevi a lista de cinco
             tools por suposição, sem abrir uma a uma.

             O efeito era o de sempre: `minha_carteira` não tem construtor
             próprio, cai neste piso, e o total real (281) virava
             `rows.length` (≤100) com `truncado=false`. A tela dizia "100
             clientes" sem aviso de corte enquanto o texto do modelo dizia
             281 — os dois na mesma resposta, discordando. */
            typeof d.total_clientes === "number"
            ? d.total_clientes
            : /* `total_linhas` — o total que o `recortarPraModelo` devolve.
               MEDIDO, tool a tool desta vez: `minhas_vendas`, `meus_pedidos`,
               `catalogo` e `consultar_dados_livre`. (São QUATRO, não cinco: a
               quinta que eu havia listado era a `minha_carteira`, que usa o
               nome semântico acima.) */
              typeof d.total_linhas === "number"
              ? d.total_linhas
              : rows.length;
  const totalReal = Math.max(rows.length, totalDaLista);
  /* Mesmo se uma tool esquecer o booleano, a diferença entre o total
     declarado e as linhas entregues é evidência suficiente para não chamar a
     página de completa.

     🔴 E o INVERSO também vale (14/09/2026): `truncado === true` com o total
     IGUAL ao que está na tela é uma contradição — "mostrando 100 de 100, e
     tem mais". Ou o total está errado, ou o aviso está. O que não se faz é
     propagar os dois: o REP vê um aviso que os próprios números desmentem, e
     é o tipo de incoerência que corrói a confiança no resto da tela. Aqui a
     evidência manda: se não sobrou linha, não há truncamento a declarar. */
  const truncado = totalReal > rows.length;

  /* ── A MANCHETE DO PISO (IP-D-02, decidido por Hamilton em 14/09/2026) ────
     Opção (b): **o emissor emite a métrica; a casca não extrai número de
     prosa.** Antes daqui o piso devolvia só a tabela, e o `focusStatement`
     caía na primeira frase do texto do modelo — foi assim que
     "R$ 11.087.731,52" chegou à tela do REP sem existir no payload.

     🔴 POR QUE CONTAGEM E NÃO DINHEIRO — a parte que não se negocia.
     A tentação é somar a coluna `total_valor` das linhas e promover o total.
     Isso é FABRICAR: as linhas na tela são as 100 que sobraram do corte, e
     somá-las produziria um número que nenhuma consulta mediu. É exatamente o
     que o gerente da casca recusou ("organizar, nunca inventar") e o que o
     CC-E-16 resolveu do lado certo — lá o total vem de `SUM() OVER ()`,
     medido pelo banco.

     O que o piso TEM medido é a CONTAGEM: `total_linhas`, `sumiram`,
     `grupos_no_total`, `total_clientes` — todas vindas da consulta, não da
     apresentação. Então a manchete diz "281 clientes", que é verdade, em vez
     de um faturamento que ninguém somou.

     E ela só nasce quando o total é MAIOR que as linhas mostradas ou quando
     a lista está completa: um "2 clientes" de uma lista de 2 é ruído com
     cara de indicador. Na dúvida, não emite — e o turno segue sem manchete,
     que é honesto. */
  const unidade = UNIDADE_DA_LISTA[achado.chave] ?? "registros";
  const manchete: ObjetoVivo[] =
    totalReal >= 3
      ? [
          {
            id: "total-da-lista",
            kind: "metrica",
            title: titulo,
            icon: "hash",
            /* Peso 1 e SOZINHO no topo — a tabela desce para 0,95.
               Contrato da casca: `noTopo.length === 1 && kind === "metrica"`.
               Empate MATA a manchete, e era o empate entre esta tabela e a
               narrativa que apagava o número grande (medido nas capturas
               `01` e `04` de 14/09). */
            weight: 1,
            accent: "lumina",
            /* 🔴 O SUBTÍTULO VAI NO TOPO DO OBJETO, NÃO NO PAYLOAD.
               Achado do gerente da casca em 14/09/2026, horas depois de eu
               escrever esta manchete. O `MetricPayload` do Protocolo 0.3
               aceita SÓ `kind | value | delta | deltaPositive | spark`;
               `subtitle` é campo do OBJETO (`LivingObject.subtitle`).

               É a mesma chave inventada que eu removi do `antecipacao.ts`
               hoje de manhã (`source`) — e desta vez fui eu que a criei, na
               própria manchete que o IP-D-02 mandou o piso emitir. Com
               `rejeitarInvalido` ligado, a casca derruba o objeto inteiro: a
               correção do dia podia não estar chegando à tela.

               Os construtores específicos sempre puseram no topo (a captura
               `02-ranking` prova). O piso é que destoava. */
            subtitle: truncado
              ? `${unidade} — mostrando ${rows.length}`
              : unidade,
            payload: {
              kind: "metrica",
              value: totalReal.toLocaleString("pt-BR"),
            },
          },
        ]
      : [];

  return [
    ...manchete,
    {
      id: "tabela-generica",
      kind: "relacao",
      title: titulo,
      icon: "table",
      /* 0,95: a manchete acima ocupa o topo sozinha. Sem ela (lista curta
         demais para indicador), esta tabela é o objeto de maior peso e o
         turno simplesmente não tem manchete — que é o estado honesto. */
      weight: manchete.length > 0 ? 0.95 : 1,
      accent: "lumina",
      payload: {
        kind: "relacao",
        columns,
        rows,
        totalRows: totalReal,
        displayedRows: rows.length,
        truncated: truncado,
      },
    },
  ];
}
