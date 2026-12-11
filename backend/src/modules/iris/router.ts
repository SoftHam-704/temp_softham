// Roteador de modelo da IRIS-de-chat (Opção A / D-02, aprovado por Hamilton 2026-07-12).
// Classifica a pergunta com um Haiku BARATO (prompt minúsculo, SEM corpus) e escolhe o
// modelo que responde: SIMPLES → Haiku (cabe numa tool nomeada); COMPLEXA → Sonnet
// (precisa de consulta custom, onde o Haiku erra a seleção de tool — ver comparativo).
// NA DÚVIDA (ou erro na classificação) → Sonnet: precisão > custo.
//
// NÃO toca segurança nem escopo — só decide o `model` que o `runIrisTurnLoop` recebe.
// A classificação é uma chamada SEPARADA (prompt próprio, sem corpus) → não mexe no
// prefixo de cache do prompt principal.
import { streamAnthropicTurn, AnthropicContentBlock } from "./anthropicStream";

export const MODEL_HAIKU = "claude-haiku-5-5";
export const MODEL_SONNET = "claude-sonnet-5";

/** Sinais canônicos de pergunta que exige recorte/cruzamento customizado.
 * Mantidos aqui para que o seletor de contexto e o roteador não tenham listas
 * léxicas independentes (a divergência anterior deixou o dicionário de fora). */
export const COMPLEX_QUESTION_PATTERNS: RegExp[] = [
  /clientes?\s+que\s+nunca\s+compraram/,
  /quem\s+parou\s+de\s+comprar/,
  /clientes?\s+sem\s+pedido(?:\s+h[aá]\s+\d+\s+dias)?/,
  /cruz(?:e|ar|amento)/,
  /ranking|faixa|abc/,
  /risco|churn|inativ/,
  /compare|comparar|analise|analisar|evolucao|tendencia|relatorio|sql|detalh|por que/,
];

/**
 * Pergunta de META — reconhecida por REGRA, não por julgamento de modelo.
 *
 * ── Por que existe (2026-08-29) ───────────────────────────────────────────
 * *"Como está a IMA em relação à meta?"* foi respondida com a CARTEIRA de
 * clientes: 582 ativos, 298 que nunca compraram. Números reais, consultados no
 * banco, e resposta de outra pergunta. A tool `meta_da_industria` respondia
 * certo quando chamada direto (IMA: 93,1%) — o modelo é que não a chamou.
 *
 * Duas causas somadas, e nenhuma era da tool:
 *   1. o classificador ainda listava "meta do REP" — conceito aposentado hoje;
 *   2. no mapa de intenção, "meta" tinha DUAS palavras numa linha dividida com
 *      catálogo e pedidos, enquanto "carteira" tinha uma linha inteira com três
 *      tools. Com `IMA` + `meta` na frase, o modelo pegou a rota mais gorda.
 *
 * Reforcei os dois textos — e texto é instrução, que é exatamente o que falhou
 * o dia inteiro hoje. Por isso esta função: um detector determinístico que não
 * depende de nenhum modelo ler com atenção. Quem consome decide o que fazer com
 * o sinal; ele apenas não some.
 */
const PADROES_META: RegExp[] = [
  /\bmetas?\b/,
  /\batingimento\b/,
  /\bbater\s+(a\s+)?metas?\b/,
  /\bestamos?\s+batendo\b/,
];

export function ehPerguntaDeMeta(message: string): boolean {
  const n = message
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase("pt-BR");
  /* "metade", "metalurgica", "metrica" não são meta — `\b` sozinho deixaria
     passar só as duas últimas, então a primeira precisa de exclusão explícita. */
  if (/\bmetade\b/.test(n) && !/\bmetas?\b/.test(n.replace(/\bmetade\b/g, "")))
    return false;
  return PADROES_META.some((p) => p.test(n));
}

export function isPerguntaComplexa(message: string): boolean {
  const normalizada = message
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
  return COMPLEX_QUESTION_PATTERNS.some((pattern) => pattern.test(normalizada));
}

const CLASSIFIER_SYSTEM = `Você classifica a pergunta de um representante comercial (REP) em SIMPLES ou COMPLEXA — pra decidir qual modelo de IA responde. NÃO responda a pergunta; só classifique.

SIMPLES = cabe DIRETO numa destas consultas prontas do sistema:
- contagem ou lista da carteira de clientes (podendo filtrar por cidade, rede de lojas ou "tem telefone")
- pedidos do REP (por cliente ou situação)
- vendas somadas/agrupadas por período (por mês, indústria, cliente, UF)
- último preço praticado de um produto
- meta da INDÚSTRIA e o atingimento dela ("qual a meta de agosto", "estamos batendo a
  meta", "como está a IMA em relação à meta", "quanto falta pra bater") — inclusive
  quando a pergunta nomeia uma indústria ou vem no possessivo ("minha meta")
- catálogo de produtos ou de indústrias
- pergunta sobre comissão (que a IRIS recusa)

COMPLEXA = precisa de um cruzamento ou recorte CUSTOM que as consultas prontas não fazem, por exemplo:
- "clientes que NUNCA compraram", "quem parou de comprar", "clientes sem pedido há X dias"
- cruzar duas condições ("clientes da cidade X que compraram da indústria Y")
- ranking/faixa/ABC, ou qualquer recorte que exija um SELECT sob medida

Responda com UMA palavra só, sem pontuação: SIMPLES ou COMPLEXA. Na dúvida, responda COMPLEXA.`;

export interface Roteamento {
  model: string;
  classe: "simples" | "complexa" | "erro";
}

/**
 * Escolhe o modelo pra responder a pergunta. Chama o Haiku (barato) só pra classificar
 * — max_tokens curtíssimo, sem corpus, sem tools. Falha na classificação → Sonnet.
 */
export async function escolheModelo(
  apiKey: string,
  message: string,
): Promise<Roteamento> {
  /* 🔴 META vai para o Sonnet SEM passar pelo classificador (2026-08-29).
     A pergunta "como está a IMA em relação à meta?" foi respondida com a
     CARTEIRA de clientes — o modelo pequeno viu o nome de uma indústria e uma
     palavra ambígua, e pegou a rota mais familiar. Não é falha de prompt que se
     conserte só escrevendo melhor: `meta` divide vocabulário com metade da
     ferramenta, e o Haiku decide isso em 8 tokens.

     Meta é onde o REP compara a resposta com o número do painel na mesma tela —
     errar aqui não vira dúvida, vira desconfiança no sistema inteiro. Vale a
     diferença de custo, e ainda economiza a chamada de classificação. */
  if (ehPerguntaDeMeta(message)) {
    return { model: MODEL_SONNET, classe: "complexa" };
  }

  try {
    const r = await streamAnthropicTurn(
      {
        apiKey,
        model: MODEL_HAIKU,
        maxTokens: 8,
        system: [{ type: "text", text: CLASSIFIER_SYSTEM }],
        tools: [],
        messages: [{ role: "user", content: message }],
      },
      {},
    );
    const txt = (
      r.content.find(
        (b): b is Extract<AnthropicContentBlock, { type: "text" }> =>
          b.type === "text",
      )?.text ?? ""
    ).toLowerCase();

    // "simples" só vence se aparecer E "complexa" não aparecer — na dúvida, Sonnet.
    if (txt.includes("simples") && !txt.includes("complexa")) {
      return { model: MODEL_HAIKU, classe: "simples" };
    }
    return { model: MODEL_SONNET, classe: "complexa" };
  } catch (e: unknown) {
    console.error(
      "⚠️ [iris/router] classificação falhou → Sonnet:",
      e instanceof Error ? e.message : e,
    );
    return { model: MODEL_SONNET, classe: "erro" };
  }
}
