/**
 * O que o REP pediu quando fala em TEMPO: uma série (evolução, mês a mês) e, às vezes, o tipo de
 * gráfico por nome ("gráfico de linha"). Funções puras — o roteamento do painel
 * (`ehPerguntaDaCarteira`) e a montagem do gráfico (`ambientePanorama`) usam as MESMAS regras.
 *
 * Nasceu de dois defeitos medidos em 02/10/2026 na tabela da sombra do Jev:
 *   · "Mostre a evolução do faturamento mensal da minha carteira nos últimos seis meses" caiu no
 *     painel de ESTADO da carteira (589 ativos, 298 nunca compraram) — nada a ver com a pergunta;
 *   · "Faça um gráfico de linha com a evolução do meu faturamento mês a mês" voltou como BARRAS.
 *
 * O texto chega em minúsculas e COM acento (é o `alvo` do controlador); aqui se aceitam as duas
 * grafias, porque o REP escreve dos dois jeitos.
 */

const SERIE_FORTE: RegExp[] = [
  /evolu[cç][aã]o|evoluiu|evoluindo/,
  /m[eê]s a m[eê]s/,
  /\bmensal\b|\bmensais\b/,
  /s[eé]rie (hist[oó]rica|temporal|mensal)/,
  /tend[eê]ncia/,
  /ao longo d[oe]/,
];

/** "últimos seis meses" sozinho não basta ("clientes ativos nos últimos 12 meses" é estado):
 *  só vira série quando acompanha uma MEDIDA (faturamento, vendas, pedidos…). */
const JANELA_DE_TEMPO =
  /[uú]ltimos? (\d+|um|dois|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze) (meses|trimestres|anos|semanas)/;
const MEDIDA = /fatur|vend|compr|pedido|receita|ticket|volume/;

/** A pergunta pede uma SÉRIE NO TEMPO? Se sim, o painel de estado (que responde o presente) não serve. */
export function pedeSerieNoTempo(alvo: string): boolean {
  const t = alvo.toLowerCase();
  if (SERIE_FORTE.some((re) => re.test(t))) return true;
  return JANELA_DE_TEMPO.test(t) && MEDIDA.test(t);
}

/** O tipo de gráfico que o REP pediu pelo NOME — só quando a frase é inequívoca.
 *  "linha" solta não conta ("a linha de produtos X" não é gráfico). */
export function tipoDeGraficoPedido(pergunta: string): "line" | "bar" | null {
  const t = pergunta.toLowerCase();
  const linha =
    /gr[aá]fico (de|em) linhas?|(em|de) linhas?\b.*\bgr[aá]fico|linha do tempo|\bcurva\b/.test(
      t,
    );
  const barra =
    /gr[aá]fico (de|em) (barras?|colunas?)|(em|de) (barras?|colunas?)\b.*\bgr[aá]fico/.test(
      t,
    );
  /* Se a frase cita os DOIS tipos ("de linha ou de barras?"), ela não escolheu nenhum. */
  const citaLinha = /\blinhas?\b|\bcurva\b/.test(t);
  const citaBarra = /\bbarras?\b|\bcolunas?\b/.test(t);
  if (linha && !citaBarra) return "line";
  if (barra && !citaLinha) return "bar";
  return null;
}

/**
 * A pergunta pede um GRÁFICO, uma CURVA ou um CRUZAMENTO entre duas coisas? Isso nunca é o painel de
 * ESTADO da carteira (quantos, quem nunca comprou), que é uma fotografia.
 *
 * Nasceu em 10/11/2026: "preciso de uma curva sobreposta, mostrando as vendas gerais de uma fábrica
 * curzado com a relação de compras de um cliente específico" recebeu o painel da carteira (593
 * ativos, 299 que nunca compraram). Duas palavras foram o bastante: "relação" casava o sinal de
 * LISTA do painel e "cliente" casava o assunto; "curva", "sobreposta" e o erro de digitação
 * "curzado" não eram reconhecidos por nenhuma guarda. Mesma família do caso "em relação à meta".
 * O texto chega em minúsculas, com ou sem acento.
 */
export function pedeGraficoOuCruzamento(alvo: string): boolean {
  /* "clientes ativos vs inativos" compara ESTADOS da carteira (quantos, quem): é o painel da carteira, não
     um cruzamento no tempo. Só essa dupla é isentada; "top 10 clientes vs ano passado" continua saindo. */
  const t = alvo
    .toLowerCase()
    .replace(
      /\b(?:ativ|inativ)[oa]s?\s+(?:vs\.?|versus)\s+(?:ativ|inativ)[oa]s?\b/g,
      " ",
    );
  return /\bcurvas?\b|sobrepost|sobrepor|sobrepon|gr[aá]fico|cruz(a|e|ad|am)|curzad|\bversus\b|\bvs\.?(\s|$)/.test(
    t,
  );
}
