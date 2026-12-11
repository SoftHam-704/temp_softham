/**
 * PISOS do motor de descobertas — todos num lugar só, com o porquê. Sem dado suficiente, a descoberta NÃO aparece
 * (melhor calar do que afirmar sobre amostra pequena). Estimativa vem sempre marcada "piso".
 */

/** Período de comparação com menos pedidos que isto não serve de base: uma variação sobre 3 pedidos é ruído. */
export const PEDIDOS_MINIMOS_NA_BASE = 5;
/** Variação a partir da qual o tom deixa de ser "info": queda > 10% alerta, alta > 10% celebra. */
export const LIMIAR_DE_TOM = 0.1;
/** Um contribuinte só conta se mexeu pelo menos 1% do faturamento da BASE (abaixo disso é poeira). */
export const CONTRIBUINTE_MINIMO = 0.01;
/** Dependência de clientes só faz sentido com pelo menos 5 clientes no recorte. */
export const CLIENTES_MINIMOS = 5;
/** Janela do "usual": 12 meses; a variação típica exige pelo menos 6 pares de meses comparáveis. */
export const MESES_DO_USUAL = 12;
export const PARES_MINIMOS_DO_USUAL = 6;
/** Sem histórico para medir o usual, assume-se 10% de variação mensal (o mesmo limiar do tom). */
export const VARIACAO_TIPICA_PADRAO = 0.1;
/** Períodos maiores que 24 meses não são comparados (a base cairia fora do histórico confiável). */
export const MESES_MAXIMOS_DO_PERIODO = 24;
/** Concentração que merece aparecer: 3 maiores ≥ 50% ou 5 maiores ≥ 70% do faturamento do período. */
export const TOP3_NOTAVEL = 0.5;
export const TOP5_NOTAVEL = 0.7;
/** Positivação notável: clientes do mês ≤ 80% do melhor mês dos últimos 12 (mesmo recorte de dias). */
export const POSITIVACAO_NOTAVEL = 0.8;
/** Abaixo deste peso a descoberta não vira cartão complementar; vai para `explorar`. */
export const PESO_MINIMO_DO_CARTAO = 0.15;
/** Quantos cartões complementares sobem com a resposta. */
export const CARTOES_MAXIMOS = 3;
/** Tempo total para o conjunto das lentes: estourou, devolve o que já tiver (cada lente espera só a sua consulta). */
export const ORCAMENTO_MS = 4000;
/**
 * Grupo de produto só entra na decomposição de períodos de até 3 meses: ele exige a junção com o cadastro de produtos
 * na view (≈ +3 s num período de 12 meses, medido em 22/10/2026). Acima disso ficam indústria, cliente e UF.
 */
export const MESES_MAXIMOS_PARA_GRUPO = 3;

/* ── Lentes de "agir agora" (L4 encolhendo em silêncio, L5 largou marcas, L6 relógio de recompra) ─────────────────────
 * Só enxergam cliente ATIVO e indústria ATIVA (`cliente_ativo and industria_ativa` na view): quem o REP não pode mais
 * trabalhar não entra na fila de HOJE. O histórico de dinheiro (as lentes L1–L3) continua sem esse filtro.
 * A unidade de análise é a REDE (`coalesce(nullif(rede,''), 'CLI:'||cliente)`): rede de lojas compra como UM organismo
 * (23 filiais do mesmo grupo viravam 23 avisos idênticos); quando o pedido fixa um cliente, a unidade é esse cliente.
 * "Hoje" é o último dia com venda realizada (o "dados até"), como no estudo de origem.
 */
/** Série lida: 18 meses de calendário até o mês do "dados até". Menos que isso não dá base de 6 meses ativos + 90 dias. */
export const MESES_DA_SERIE_AGIR_AGORA = 18;
/** Lentes de janela PRÓPRIA (agir agora): não acompanham o período do filtro global; dimensão vale e o cartão declara o selo. */
export const LENTES_DE_JANELA_FIXA: ReadonlyArray<string> = [
  "encolhendo_em_silencio",
  "largou_marcas",
  "relogio_de_recompra",
];
/** Um "mês" do ritmo mensal tem 30 dias (mesma convenção do estudo; torna base e últimos 90 dias comparáveis). */
export const DIAS_DO_MES_DO_RITMO = 30;
/** Janela recente do ritmo: os últimos 90 dias; a base é tudo o que veio antes, desde a 1ª compra da série. */
export const JANELA_RECENTE_DIAS = 90;
/** "Ainda compra" = última compra há no máximo 45 dias (mais que isso o alerta certo é o de inatividade, não de ritmo). */
export const AINDA_COMPRA_DIAS = 45;
/** L4: queda mínima do ritmo mensal contra a base (25%: abaixo disso a oscilação normal de carteira confunde). */
export const QUEDA_MINIMA_DO_RITMO = 0.25;
/** L4: base com pelo menos 6 meses de calendário com compra e 5 dias de compra, senão a "média" é de poucos pedidos. */
export const MESES_ATIVOS_NA_BASE = 6;
export const DIAS_DE_COMPRA_NA_BASE = 5;
/** Linhas por cartão de agir agora. */
export const LINHAS_ENCOLHENDO = 5;
export const LINHAS_LARGOU = 5;
export const LINHAS_RELOGIO = 8;
/** L5: marca "com regularidade" = pelo menos 3 dias de compra nos 12 meses até a última compra dela. */
export const COMPRAS_MINIMAS_DA_MARCA = 3;
/** L5: "12 meses" até a última compra da marca = 365 dias. */
export const DIAS_ANTES_DO_SILENCIO = 365;
/** L5: silêncio mínimo de max(90 dias, 3 ciclos da própria marca naquela unidade) — o ciclo é a mediana dos intervalos. */
export const SILENCIO_MINIMO_DIAS = 90;
export const SILENCIO_EM_CICLOS = 3;
/** L5: sem filtro, só vale largar 2 marcas ou mais (uma marca parada isolada é ruído de carteira). */
export const MARCAS_LARGADAS_MINIMAS = 2;
/** L5: paradas com a última compra dentro de 14 dias entre si são "na mesma janela". */
export const JANELA_DA_MESMA_SEMANA_DIAS = 14;
/** L6: ciclo medido = pelo menos 5 recompras (5 intervalos) e desvio padrão dos intervalos ≤ ciclo mediano (regular). */
export const RECOMPRAS_MINIMAS = 5;
/**
 * L6: compra vencida = dias sem de 1,5× o ciclo (inclusive) até onde a L5 "largou" começa, EXCLUSIVE: max(90 dias, 3 ciclos).
 * Regra contígua: sem sobreposição (o mesmo par nunca está nas duas lentes) e sem lacuna (atraso real nunca fica sem lente).
 * Um ciclo curto continua "no relógio" até completar 90 dias; um ciclo longo, até 3 ciclos.
 */
export const RAZAO_MINIMA_DO_RELOGIO = 1.5;

/* ── Aba Equipe (carteira de clientes e ranking de vendedores) ─────────────────────────────────────────────────────── */
/**
 * Inativo = cliente da base que está há MAIS de 180 dias (dois trimestres) sem comprar até o "dados até": 180 ainda é ativo,
 * 181 já é inativo. Critério da casa (Hamilton, 27/10/2026); antes era 60+ dias (regra do V1).
 */
export const DIAS_PARA_INATIVO = 180;
/** Base da carteira = clientes que compraram nos últimos 12 meses até o "dados até" (Hamilton, 27/10/2026; antes 24). */
export const MESES_DA_BASE_DA_CARTEIRA = 12;
/**
 * Com menos de 10 clientes na base (do total ou da carteira que o título cita) a porcentagem é de poucos clientes: um
 * cliente a mais ou a menos mexe 10 pontos. Abaixo disso o título volta ao descritivo (o número continua na tela).
 */
export const CLIENTES_MINIMOS_NA_CARTEIRA = 10;
