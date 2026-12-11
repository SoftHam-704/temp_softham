/**
 * ASSUNTOS COM FERRAMENTA MEDIDORA DESIGNADA (guarda de medição, 27/10/2026).
 *
 * ── O defeito que isto fecha ──────────────────────────────────────────────
 * "Quem está comprando menos do que o ciclo normal dele?" não bate na regra
 * de roteamento de risco; o cardápio saiu sem `clientes_em_risco`; o modelo
 * usou a ferramenta mais próxima (ocultos nas estatísticas), recebeu 5 filiais
 * de rede e escreveu "não tenho clientes…" com o selo de fato. NINGUÉM mediu
 * aquele "nenhum".
 *
 * Aqui mora a REDE AMPLA (recall alto) que reconhece o ASSUNTO da pergunta —
 * não a regra de roteamento, que continua sendo `INTENCAO_RISCO_RE`. Quando o
 * assunto tem medidora designada e ela não foi chamada, a IRIS não conclui.
 *
 * Puro: sem banco, sem rede, sem modelo.
 */

export type Assunto = "risco";

/** Assunto → a ferramenta medidora e o que sugerir ao REP quando não mediu. */
export const ASSUNTOS: Record<
  Assunto,
  { ferramenta: string; sugestao: string }
> = {
  risco: {
    ferramenta: "clientes_em_risco",
    sugestao: "quais clientes estão em risco?",
  },
};

/**
 * Tool → assuntos que ela MEDE. `clientes_que_sumiram` mede risco só em parte,
 * mas conta como medidora para efeito do selo. `clientes_ocultos_estatisticas`
 * fala de cadastro, não de comportamento de compra: NÃO mede risco.
 */
export const MEDE: Record<string, Assunto[]> = {
  clientes_em_risco: ["risco"],
  clientes_que_sumiram: ["risco"],
  clientes_ocultos_estatisticas: [],
};

export function medeAssunto(tool: string, assunto: Assunto): boolean {
  return (MEDE[tool] ?? []).includes(assunto);
}

export function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/* Fala de ESCRITA (inativar, cadastrar…): é comando, não pergunta de risco. */
const ESCRITA_RE =
  /\b(?:inativ(?:a|e|ar)|cadastr(?:a|e|ar)|atualiz(?:a|e|ar)|remov(?:a|e|er)|mescl(?:a|e|ar)|exclu(?:i|a|ir)|apag(?:a|ue|ar)|registr(?:a|e|ar))\b/u;

/* O SUJEITO do assunto tem de ser CLIENTE: o substantivo (cliente, loja,
   lojista, PDV, conta, comprador), "quem"/"alguém", ou o verbo na 3ª pessoa do
   plural sem sujeito explícito ("pararam de comprar a marca X").
   Sem isso, "pedido atrasado", "produto inativo" e "risco de não bater a meta"
   viravam pergunta de risco de cliente. Na dúvida, não intervém. */
const SUJEITO_CLIENTE_RE =
  /\b(?:clientes?|lojas?|lojistas?|pdvs?|contas?|compradores?|quem(?!\s+(?:e|sao|foi)\b)|alguem|(?:pararam|deixaram)\s+de\s+(?:comprar|pedir))\b/u;

/* FALSOS AMIGOS DUROS: temas que usam as mesmas palavras ("atrasado",
   "inativo", "perdido", "parou de comprar") sobre outra coisa. Valem mesmo NÃO
   adjacentes e nunca são anulados. */
const FALSO_AMIGO_DURO_RE = new RegExp(
  [
    String.raw`\b(?:produtos?|itens?|sku|catalogo|cotac\w+|orcamentos?|entregas?|estoque|titulos?|boletos?|parcelas?|faturas?|notas?\s+fiscais?|financeiro|comissa\w+)\b`,
    String.raw`\b(?:credito|dinheiro|descontos?|margem|receita|equipe|vendedores?|time)\b`,
    String.raw`\bperdendo\s+(?:\w+\s+){0,2}(?:vendas?|faturamento)\b`,
    String.raw`\bcontas?\s+a\s+(?:pagar|receber)\b`,
    String.raw`\bpedidos?\s+minimos?\b`,
    String.raw`\bpedidos?\b.{0,40}\b(?:atrasad\w*|perdid\w*|inativ\w*)`,
    String.raw`\b(?:atrasad\w*|perdid\w*|inativ\w*)\b.{0,40}\bpedidos?\b`,
    String.raw`\bciclo\s+de\s+vida\b`,
    String.raw`\brisco\s+de\s+nao\b`,
    String.raw`\b(?:relatorios?|listas?|sistema|portal|carrinho|tela|planilha)\b`,
    String.raw`\bpedidos?\b.{0,40}\brisco\b`,
    String.raw`\brisco\s+(?:de\s+)?atraso\b`,
    String.raw`\bquanto\b.{0,40}\bdeixou\s+de\b`,
    String.raw`\b(?:voltaram|voltou|voltando|retornaram|retomaram)\b`,
    String.raw`\bcadastr\w*`,
  ].join("|"),
  "u",
);

/* FALSOS AMIGOS SUAVES (meta, marca, indústria, preço, rota…): só valem se a
   frase NÃO traz um sinal forte de risco de cliente ("clientes em risco que
   comprometem minha meta", "pararam de comprar a marca X"). */
const FALSO_AMIGO_SUAVE_RE =
  /\b(?:industrias?|marcas?|fornecedor\w*|metas?|precos?|rotas?|viajar|ranking)\b/u;

const SINAL_FORTE_RE =
  /\bem\s+risco\b|\bem\s+perigo\b|\bchurn\b|\b(?:parou|pararam|parando|deixou|deixaram|deixando)\s+de\s+(?:comprar|pedir)\b|\bperdendo\b/u;

/* GATILHOS de ALTA PRECISÃO: só frases claras de risco de cliente. Fora daqui
   (comparar anos, "compraram menos de N", queda de faturamento, "pedido
   parado", "N dias sem comprar", "abaixo da média") NÃO é assunto de risco:
   tem tool própria. */
const GATILHOS: RegExp[] = [
  /\bem\s+risco\b/u,
  /\bem\s+perigo\b/u,
  /\bchurn\b/u,
  /\besfri\w*/u,
  /\bsangr\w*/u,
  /\bencolh\w*/u,
  /\b(?:parou|pararam|parando|parar|deixou|deixaram|deixando|deixar)\s+de\s+(?:comprar|pedir)\b/u,
  /\bperdendo\b/u,
  /\b(?:eu\s+)?(?:perdi|perdemos)\b/u,
  /\b(?:fora|alem|atrasad\w+|atrasando|estourou)\s+(?:d[oa]|n[oa])\s+ciclo\b/u,
  /\bciclo\s+(?:normal|habitual|usual|dele|dela)\b/u,
  /\b(?:compra|compram|comprando|pede|pedem|pedindo)\s+(?:bem\s+|muito\s+|bastante\s+)?menos\s+(?:do\s+|de\s+)?(?:que\s+)?(?:o\s+)?(?:de\s+)?(?:normal|habitual|usual|costume|costuma)\b/u,
  /\b(?:abaixo|fora)\s+d[oa]\s+ritmo\b/u,
  /\b(?:compras?|comprando|pedindo)\s+(?:esta(?:o|ndo)?\s+)?abaixo\s+d[oa]\s+(?:normal|habitual|usual)\b/u,
  /\b(?:estao|ficaram|ficando)\s+fri[oa]s?\b/u,
  /\bdemorando\s+(?:mais\s+)?(?:para|pra)\s+(?:comprar|pedir)\b/u,
  /\b(?:pedindo|comprando)\s+com\s+menos\s+frequencia\b/u,
  /\bespacando\b/u,
  /\bdiminu\w*\s+(?:o\s+)?ritmo\b/u,
];

/* Valem só SEM número na frase ("intervalo de 60 dias" é consulta de prazo). */
const GATILHOS_SEM_NUMERO: RegExp[] = [
  /\bbaixa\s+frequencia\s+de\s+(?:compra|pedido)s?\b/u,
  /\bintervalo\s+(?:maior|longo|crescente)\s+entre\b/u,
];

/* Gatilhos que confundem com PEDIDO/coisa ("o pedido sumiu", "recuperar o
   pedido"): valem só sem a palavra "pedido(s)" na frase. Sujeito cliente. */
const GATILHOS_SEM_PEDIDO: RegExp[] = [
  /\bsum(?:iram|indo|iu|id[oa]s?)\b/u,
  /\bclientes?\s+(?:\w+\s+){0,3}recuperar\b/u,
  /\brecuperar\s+(?:\w+\s+){0,2}clientes?\b/u,
  /\b(?:resgatar|reativar)\b/u,
  /\b(?:clientes?|contas?|lojas?|pdvs?|lojistas?)\s+(?:\w+\s+)?parad[oa]s?\b/u,
  /\b(?:abandon\w*|desaparec\w*|esquecid[oa]s?)\b/u,
];

/**
 * Detecta o assunto da pergunta (ALTA PRECISÃO). Três condições, todas necessárias:
 *   1. um GATILHO de comportamento de compra no tempo;
 *   2. o sujeito é CLIENTE;
 *   3. nenhum FALSO AMIGO duro; os suaves (meta, marca…) só valem sem sinal
 *      forte de risco.
 * Na dúvida devolve null (a guarda não intervém). "Voltar a comprar" NÃO é
 * risco: é a boa notícia.
 */
export function assuntoDaPergunta(texto: string): Assunto | null {
  const n = normalizar(texto);
  if (!n.trim()) return null;
  if (ESCRITA_RE.test(n)) return null;
  if (FALSO_AMIGO_DURO_RE.test(n)) return null;
  if (FALSO_AMIGO_SUAVE_RE.test(n) && !SINAL_FORTE_RE.test(n)) return null;
  if (!SUJEITO_CLIENTE_RE.test(n) && !/\bchurn\b/u.test(n)) return null;
  if (GATILHOS.some((re) => re.test(n))) return "risco";
  if (!/\d/u.test(n) && GATILHOS_SEM_NUMERO.some((re) => re.test(n)))
    return "risco";
  if (/\bpedidos?\b/u.test(n)) return null;
  return GATILHOS_SEM_PEDIDO.some((re) => re.test(n)) ? "risco" : null;
}
