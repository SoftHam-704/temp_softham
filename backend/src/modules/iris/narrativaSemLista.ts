/* ============================================================================
   A LEITURA, SEM A LISTA — quando a tabela já mostra os itens.

   ── Por que existe (2026-08-28, medido três vezes) ───────────────────────
   Com a tabela desenhada em cima, a IRIS AINDA enumerava os mesmos itens no
   texto embaixo:

     "Os 5 itens mais vendidos em agosto de 2026 foram: 1. MB4053B - KIT DO
      AMORTECEDOR SUSPENSÃO DIANTEIRA - 01 LADO - PARCIAL (VEÍCULOS SEM AR
      CONDICIONADO) - Quantidade: 815 peças - Valor: R$ 29.264,64 2. MB462 …"

   O REP lê a mesma coisa duas vezes e fica sem saber qual das duas vale.

   Três tentativas pelo prompt falharam, e vale registrar porque é a lição:

     1. "não desenhe tabela no texto"        → tabulou (45 pipes medidos);
     2. "nem lista numerada de números"      → fez lista numerada;
     3. "a tela SEMPRE desenha a tabela,     → repetiu a lista assim mesmo.
         não repita a lista"

   **Instrução de formato não governa esse comportamento.** Enumerar o que
   acabou de ler é o reflexo mais forte que um LLM tem, e ele volta assim que
   a pergunta fica interessante. O que funciona é não depender dele: a tabela
   é montada a partir da TOOL (ver `ambienteGenerico.ts`), e aqui o texto
   perde a parte que a tabela já cobre.

   ── O que ela corta, e o que ela PRESERVA ────────────────────────────────
   Corta só a ENUMERAÇÃO — o trecho que lista itens com número/valor. Preserva
   a leitura: a frase de abertura e qualquer análise ("os dois primeiros
   respondem por metade do mês"). Se depois do corte não sobra nada além da
   abertura, o card some e a manchete responde sozinha — o que é o certo:
   o dado está na tabela.

   ⚠️ Só roda quando existe tabela na tela. Sem tabela, o texto é a única
   resposta que o REP tem, e cortá-lo seria esconder informação.
   ============================================================================ */

/**
 * Um trecho é "enumeração" quando abre com marcador de item (`1.`, `2)`, `-`)
 * e carrega número de dado (moeda, quantidade) no meio.
 *
 * Os dois sinais juntos: só o marcador pegaria uma lista de recomendações
 * ("1. ligar para o cliente"), que é leitura legítima e deve ficar.
 */
const MARCADOR = /(?:^|\s)(?:\d{1,2}\s*[.)]\s|[-•]\s)/;
const NUMERO_DE_DADO = /R\$\s?[\d.,]+|\b\d{1,3}(?:\.\d{3})+\b|\b\d{3,}\b/;

/**
 * Tira a enumeração de itens do texto, mantendo a leitura.
 *
 * Conservadora por desenho: se não reconhecer com clareza onde a lista começa,
 * devolve o texto inteiro. Texto repetido é feio; texto cortado no lugar
 * errado esconde a resposta — e o segundo é pior.
 */
export function semListaEnumerada(texto: string): string {
  if (!texto.trim()) return texto;

  /* A enumeração começa no PRIMEIRO marcador que vem acompanhado de número
     de dado depois dele. Antes disso é a abertura, que fica. */
  const m = MARCADOR.exec(texto);
  if (!m || m.index === undefined) return texto;

  const inicio = m.index;
  const depois = texto.slice(inicio);

  /* Sem número de dado na parte enumerada, é lista de recomendação — fica. */
  if (!NUMERO_DE_DADO.test(depois)) return texto;

  /* Precisa haver pelo menos DOIS marcadores: um item só ("1. veja o
     MB4053B") é uma frase, não uma lista repetida. */
  const marcadores = depois.match(/(?:^|\s)(?:\d{1,2}\s*[.)]\s|[-•]\s)/g);
  if (!marcadores || marcadores.length < 2) return texto;

  const antes = texto.slice(0, inicio).trim();

  /* 🔴 A abertura é um ANÚNCIO, não uma informação: "Os 5 itens mais vendidos
     em agosto de 2026 são:". Tirada a lista, ela fica pendurada apontando
     para o nada — visto na tela em 2026-08-28, depois do primeiro corte.

     Ela SÓ existe para introduzir a enumeração, e a tabela já faz isso melhor
     (tem título, colunas e o total honesto). Então some junto, a menos que
     traga informação além do anúncio. */
  /* Título de seção ("## Comparativo Mensal") nunca é abertura: é o rótulo da
     estrutura que está saindo. Sai antes de julgar se o resto é anúncio —
     senão o título faz a abertura parecer ter conteúdo e ela sobrevive. */
  const semTitulos = antes.replace(/^#{1,6}\s+.*$/gm, "").trim();
  const abertura = ehSoAnuncio(semTitulos)
    ? ""
    : semTitulos.replace(/[:\s]+$/, "");

  /* Depois da enumeração pode vir a análise ("Se precisar de mais detalhes…",
     "Note que os dois primeiros…"). Recupera o que vier após o último número
     de dado, se for frase de verdade. */
  const cauda = recuperarCauda(depois);

  const junto = [abertura, cauda].filter((s) => s.length > 0).join(" ");
  return junto.trim();
}

/**
 * Recupera a análise que vier DEPOIS da enumeração.
 *
 * 🔴 A primeira versão cortava no OFFSET do último número e emendava o resto.
 * Isso produziu, na tela em 2026-08-29:
 *
 *   "## Comparativo Mensal 4% especialmente nos meses de julho e agosto"
 *
 * Ela partiu `357,4%` ao meio (ficou o "4%") e colou o pedaço num título de
 * seção órfão. O REP lia uma frase que não existe.
 *
 * A correção é trabalhar por FRASE INTEIRA, nunca por offset: quebra o trecho
 * em frases, descarta as que são item de lista ou título de seção, e devolve
 * as que sobraram. Cortar no meio de um número é pior que não recuperar nada.
 */
function recuperarCauda(trecho: string): string {
  /* A análise, quando existe, vem DEPOIS do último item. Então o ponto de
     partida é o ÚLTIMO marcador, não o primeiro.

     ⚠️ Não dá para separar por pontuação e por marcador ao mesmo tempo: o
     "1." de um item TERMINA em ponto, então o `(?<=[.!?])` fatia bem ali e
     produz pedaços como `"1."` + `"MB4053B - ..."`. Medido enquanto
     escrevia isto. Um corte só, no último marcador, evita a briga. */
  const marcadores = [
    ...trecho.matchAll(/(?:^|\s)(?:\d{1,2}\s*[.)]\s|[-•]\s)/g),
  ];
  if (marcadores.length === 0) return "";
  const ultimo = marcadores[marcadores.length - 1];
  let depoisDoUltimoItem = trecho.slice(ultimo.index + ultimo[0].length);

  /* 🔴 Quando a IRIS usa CABEÇALHOS ("## Resumo Geral"), a análise vem DEPOIS
     do título — e o título pode vir depois do último item. Cortar só no item
     deixaria o título órfão colado na análise, que foi o defeito visto na
     tela ("## Comparativo Mensal 4% especialmente nos meses...").

     O último cabeçalho é a fronteira melhor quando existe: tudo antes dele é
     estrutura que a tabela já cobre; o que vem depois é a leitura. */
  const titulos = [...depoisDoUltimoItem.matchAll(/^#{1,6}\s+.*$/gm)];
  if (titulos.length > 0) {
    const t = titulos[titulos.length - 1];
    depoisDoUltimoItem = depoisDoUltimoItem.slice(t.index! + t[0].length);
  }

  /* Agora sim, frases por PONTUAÇÃO — dentro de um trecho que já não tem
     marcador de item competindo. */
  const frases = depoisDoUltimoItem
    .split(/(?<=[.!?])\s+/)
    .map((f) => f.replace(/\s+/g, " ").trim())
    .filter((f) => f.length > 0);

  const analise = frases.filter((f) => {
    /* Título de seção markdown ("## Resumo Geral") não é análise: é rótulo
       de uma estrutura que acabou de ser removida. */
    if (/^#{1,6}\s/.test(f)) return false;
    /* Item de lista — o que a tabela já mostra. */
    if (MARCADOR_NO_INICIO.test(f)) return false;
    /* Fragmento: começa em minúscula ou em símbolo, sinal de que a frase
       nasceu de um corte no meio de outra. */
    if (!/^[A-ZÀ-ÖØ-Þ"'(]/.test(f)) return false;
    /* Curta demais é resto de item ("peças."), não leitura. */
    if (f.length < 25) return false;
    /* 🔴 A enumeração nem sempre tem quebra de linha: quando a IRIS escreve
       tudo corrido, uma "frase" pode conter VÁRIOS itens ("2. MB462 - ... 3.
       MB6452 - ..."). Se ainda há marcador de item DENTRO dela, é
       enumeração, não leitura. */
    if (MARCADOR_INTERNO.test(f)) return false;
    return true;
  });

  return analise.join(" ").trim();
}

/** Marcador de item em QUALQUER lugar da frase — pega enumeração corrida. */
const MARCADOR_INTERNO = /(?:^|\s)(?:\d{1,2}\s*[.)]\s|[-•]\s)/;

/** Marcador de item no INÍCIO da frase (`1. `, `2) `, `- `, `• `). */
const MARCADOR_NO_INICIO = /^(?:\d{1,2}\s*[.)]\s|[-•]\s)/;

/**
 * A frase é só um ANÚNCIO da lista que vinha em seguida?
 *
 * "Os 5 itens mais vendidos em agosto de 2026 são:" → sim, some.
 * "Agosto foi o melhor mês do ano. Os itens foram:" → não: a primeira frase
 *  é leitura de verdade, e leitura fica.
 *
 * O teste é sobre a ÚLTIMA frase (a que introduz a lista) e sobre haver ou
 * não conteúdo antes dela.
 */
function ehSoAnuncio(antes: string): boolean {
  const t = antes.trim();
  if (!t) return true;

  /* Tem mais de uma frase? Então o que veio antes é leitura — preserva. */
  const frases = t.split(/(?<=[.!?])\s+/).filter((f) => f.trim().length > 0);
  if (frases.length > 1) return false;

  /* Frase única terminando em ":" é anúncio por construção. */
  if (/:\s*$/.test(t)) return true;

  /* Sem ":", ainda é anúncio quando termina em verbo de apresentação
     ("... são", "... foram", "... segue"): a lista era o complemento. */
  return /\b(são|foram|é|seguem|segue|listo|abaixo)\s*$/i.test(t);
}

/**
 * O texto é LEITURA de verdade, ou só um rótulo com número?
 *
 * 🔴 Visto em produção (2026-08-28): com a tabela desenhada, a IRIS respondeu
 * apenas **"Pedidos: 5"** no card. É pior que card vazio — tem cara de
 * resposta, ocupa o lugar da análise, e repete um número que a tabela já
 * mostra na coluna própria.
 *
 * Leitura é frase: tem verbo, diz o que o número SIGNIFICA. `Rótulo: número`
 * é legenda de célula, e legenda de célula pertence à tabela.
 */
export function ehLeituraDeVerdade(texto: string): boolean {
  const t = texto.trim();
  if (t.length < 25) return false;

  /* Tira os pares `rótulo: valor` (inclusive encadeados com · , ; ou -) e vê
     se sobra prosa. Se o texto INTEIRO era isso, não sobra nada. */
  const semPares = t
    .replace(/[A-Za-zÀ-ÿ ]{2,20}:\s*R?\$?\s?[\d.,]+\s*[a-zç]{0,8}/g, "")
    .replace(/[·,;|-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  /* Sobrou pouco = era só legenda. O corte é generoso: na dúvida, MOSTRA —
     esconder leitura legítima é pior que deixar passar uma legenda. */
  return semPares.length >= 20;
}

/**
 * O texto FALA DOS DADOS, ou só fala do atendimento?
 *
 * ── Por que existe (14/09/2026, apontado pelo gerente da casca) ──────────
 * Um card intitulado **"Leitura da IRIS"**, com peso 0,9 e o carimbo
 * *"Consultei o banco para responder"*, cujo conteúdo inteiro era:
 *
 *     "Se precisar de mais detalhes sobre essas vendas, é só me avisar!"
 *
 * Não lê nada. É uma afirmação sobre o PROCESSO ocupando o lugar da análise —
 * e com um selo de procedência embaixo, o que é pior: o card promete origem
 * no banco para uma frase que não diz um fato sequer.
 *
 * ── Por que `ehLeituraDeVerdade` não pega, e não é defeito dela ──────────
 * Medido: ela deixa passar as quatro cortesias e corta só legenda de célula
 * (`Itens: 5 · Valor: R$ 29.264,64`). Ela mira OUTRO alvo — "sobrou prosa
 * depois de tirar os pares rótulo:valor?" — e acerta nele. A conferência que
 * faltava é outra, e **nunca existiu**: é família A do STD-002, inventar a
 * medição, não consertar a que havia.
 *
 * ── O critério ───────────────────────────────────────────────────────────
 * Leitura de dado **cita o dado**: um número de grandeza (não "10 primeiros"
 * nem um ano), um nome próprio em caixa alta (cliente, indústria, produto) ou
 * um mês. Cortesia não cita nada — é justamente o que a torna intercambiável
 * entre turnos.
 *
 * Na dúvida, MOSTRA: esconder leitura legítima é pior que deixar passar uma
 * gentileza. Por isso um único sinal basta.
 */
export function falaDosDados(texto: string): boolean {
  const t = texto.trim();
  if (t.length < 25) return false;

  /* 1. Número de grandeza: 4+ dígitos, ou decimal, ou com separador de
        milhar. O piso existe para o ano ("2026") e para a contagem de
        cortesia ("os 10 primeiros") não contarem como fato. */
  const temNumeroDeDado =
    /\d{1,3}(\.\d{3})+([,.]\d+)?/.test(t) || // 2.978 · 6.231.288,21
    /\d+,\d+/.test(t) || // 9,2 · 49,4
    /R\$\s?\d/.test(t) || // R$ 573.377,50
    /\d+\s?%/.test(t); // 42%

  /* 2. Nome próprio do domínio: palavra de 3+ letras toda em caixa alta
        (REDE ANCORA, MOBENSANI, MB4053B). O legado grava assim, e é o que
        distingue "essas vendas" de "a REDE ANCORA BH".

        ⚠️ Desconta só a PRIMEIRA LETRA da frase, não a primeira palavra: a
        primeira versão fazia `replace(/^[A-ZÀ-Þ]+/, "")` para neutralizar a
        maiúscula de abertura, e comia o nome inteiro quando a frase ABRIA com
        ele — "MOBENSANI puxou a maior parte" era recusada. O detector
        apagava justamente o sinal que existia para achar. */
  const semAbertura = t.slice(1);
  const temNomeProprio =
    /* nome do legado: 3+ letras em caixa alta (REDE, ANCORA, MOBENSANI) */
    /\b[A-ZÀ-Þ]{3,}\b/.test(semAbertura) ||
    /* código de produto: letra+dígito misturados, 4+ caracteres — `MB4053B`,
       `MB462`. Medido no turno 04: o legado grava assim, e a regra de 3
       letras seguidas nunca alcança `MB` antes do número. */
    /\b(?=[A-ZÀ-Þ0-9]{4,}\b)[A-ZÀ-Þ]+\d[A-ZÀ-Þ0-9]*\b/.test(semAbertura);

  /* 3. Mês por extenso — "em agosto você vendeu" é leitura, mesmo sem número
        na mesma frase. */
  const temMes =
    /\b(janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/i.test(
      t,
    );

  return temNumeroDeDado || temNomeProprio || temMes;
}

/**
 * Tira o RÓTULO ÓRFÃO do começo da leitura.
 *
 * 🔴 Visto na tela em 2026-08-29, com a tabela já desenhada acima:
 *
 *   "Última Compra: 16/09/2025 Ao todo, você teve 17 clientes que compraram
 *    em 2025, dos quais 16 sumiram em 2026…"
 *
 * O "Última Compra: 16/09/2025" é sobra de uma estrutura que a tabela já
 * mostra — e ficou grudado no início da frase real, sem pontuação separando.
 * O REP lê um pedaço de célula antes da análise.
 *
 * `semListaEnumerada` não pega este caso: não há marcador de lista, é rótulo
 * solto. Aqui a regra é outra — se o texto ABRE com `Rótulo: valor` e o que
 * vem depois já é frase de verdade (maiúscula, tamanho de leitura), o rótulo
 * sai e a frase fica.
 *
 * Conservador: só remove quando SOBRA leitura. Um texto que é só
 * `Rótulo: valor` do começo ao fim é barrado por `ehLeituraDeVerdade`, que é
 * o lugar certo para isso.
 */
export function semRotuloOrfao(texto: string): string {
  const t = texto.trim();

  /* `Rótulo: valor` no começo — o valor sendo data, dinheiro ou número, que
     é o que vaza de célula. Para no primeiro caractere maiúsculo que abre
     palavra, porque ali começa a frase de verdade. */
  const m =
    /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s]{2,24}:\s*(?:R\$\s*)?[\d./,%-]+\s+(?=[A-ZÀ-ÖØ-Þ])/.exec(
      t,
    );
  if (!m) return texto;

  const resto = t.slice(m[0].length).trim();
  /* Sobrou frase de leitura? Se não, devolve o original — cortar tudo seria
     esconder a resposta, que é pior que mostrar o rótulo. */
  return resto.length >= 30 ? semRotuloNoMeio(resto) : semRotuloNoMeio(texto);
}

/**
 * O rótulo órfão que sobra no MEIO da frase.
 *
 * Medido em produção: *"…os valores Pedidos: 1 Se precisar de mais detalhes…"*
 * — a tabela já mostra a coluna Pedidos, e a célula vazou para dentro do
 * parágrafo. O `semRotuloOrfao` só cortava no INÍCIO (`^`), então este caso
 * atravessava intacto e ficou de resíduo aberto o dia todo.
 *
 * O corte é estreito de propósito, porque o risco aqui é o inverso do outro:
 * lá, cortar demais some com a abertura da frase; aqui, cortar demais rasga a
 * frase ao meio. Três guardas:
 *
 *   1. exige a marca do vazamento — `Rótulo: número` seguido de MAIÚSCULA,
 *      que é onde a frase real recomeça (texto corrido não faz isso: ninguém
 *      escreve "os valores Pedidos: 1 Se precisar");
 *   2. o rótulo tem que ser curto (≤ 24 chars) e sem pontuação interna;
 *   3. o que vier antes precisa ter frase de verdade (≥ 12 chars), senão o
 *      caso é o do início e já foi tratado acima.
 *
 * Não mexe em dois-pontos legítimos ("a razão é simples: ninguém ligou"),
 * porque ali não há NÚMERO entre o rótulo e a maiúscula seguinte.
 */
export function semRotuloNoMeio(texto: string): string {
  return texto.replace(
    /([a-zà-ÿ,]\s+)[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s]{2,24}:\s*(?:R\$\s*)?[\d./,%-]+\s+(?=[A-ZÀ-ÖØ-Þ])/g,
    (todo: string, antes: string, pos: number) =>
      /* A guarda 3: só corta se já houver frase antes. */
      pos + antes.length >= 12 ? antes.trimEnd() + " " : todo,
  );
}
