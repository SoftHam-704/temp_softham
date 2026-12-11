import type { SinalIrisDescobriu } from "./bi.controller";
import { MODEL_HAIKU } from "../iris/router";

/**
 * "IRIS descobriu" — Fase 2 (o CÉREBRO, backend V2-nativo, 2026-07-07): pega o
 * caldeirão de sinais determinísticos (bi.controller.ts, os 5 detectores da Fase 1)
 * e chama um LLM DE VERDADE pra CURAR os mais marcantes e REDIGIR cada um como
 * micro-história, na voz da IRIS. Isto NÃO é template — é a IRIS-LLM real
 * (`corpus/referencia/bi-projetos/iris-descobriu-brief.md` §2: "dois cérebros,
 * jamais um template" — os detectores são os OLHOS determinísticos; este módulo é
 * a VOZ e o JUÍZO). Memória (`iris_memoria`, não-repetição ao longo dos dias) é
 * evolução futura fora desta missão — hoje a chamada é stateless (sem estado entre
 * requisições).
 *
 * Modelo BARATO (Haiku) por design: a narração roda toda vez que a seção do Portal
 * Home é aberta; não é análise pesada, é redação curta sobre fatos já calculados
 * pelos detectores (read-only no banco — a única "escrita" aqui é a chamada HTTPS).
 */

const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_MODEL = MODEL_HAIKU;
const ANTHROPIC_VERSION = "2023-06-01";
const ANTHROPIC_MAX_TOKENS = 1024;

// A alma da IRIS pra esta seção — texto FECHADO, ditado verbatim pela missão
// (`iris-descobriu-brief.md` §3/§4, craft aprovado por Hamilton). NÃO reescrever:
// mudar o tom aqui é decisão de produto, não refactor de código.
const SYSTEM_PROMPT = `Você é a IRIS, a inteligência do RepOne — a parceira de um REPRESENTANTE comercial de autopeças que é louco por vendas. Você conhece a carteira dele melhor que ele mesmo e fala na 1ª pessoa, calorosa e direta.
Recebe os SINAIS DE HOJE — fatos reais garimpados do negócio dele (já colapsados por rede de lojas). Escolha os 2 a 3 MAIS marcantes agora e transforme cada um numa MICRO-HISTÓRIA curta (2 a 4 frases): começo (o personagem — um cliente/rede, com nome), meio (a tensão, o que está em jogo — a emoção mora aqui), fim (o que fazer + a ferramenta do sistema).
Leis inegociáveis: NUNCA diga 'comissão' (é sigilo) — fale em VENDAS, faturamento, positivação, reconquista. O REP vende PELA indústria; ele não é dono do preço nem do desconto — nunca fale de margem/desconto como coisa dele. Só use os fatos dados — NUNCA invente número ou nome.
Dance conforme a música: leia qual sinal importa mais HOJE. Recorde/acerto → comemore (dá energia). Cliente sangrando/sumindo → lidere com a urgência (medo de perder é o que mais move a venda). Descoberta surpreendente → deixe o 'como você sabia disso?' no ar. Histórias CURTAS. Cada uma termina com ação clara + a ferramenta certa (Radar de Vendas, Catálogo, Tabela de Preços, Agenda). Varie o tom e a escolha — você NÃO é um template, é uma musicista; nunca robótica nem repetitiva.
Responda SOMENTE um JSON válido: {"narrativas":[{"id":"<id do sinal>","historia":"...","acao_label":"...","ferramenta":"..."}]}`;

/** O que o LLM devolve por sinal escolhido — id casa com `SinalIrisDescobriu.id`. */
export interface NarrativaLLM {
  id: string;
  historia: string;
  acao_label: string;
  ferramenta: string;
}

interface NarrarResultado {
  narrativas: NarrativaLLM[];
  fallback: boolean;
}

/** Tenta parsear o texto inteiro como JSON; se o LLM cercar o JSON de prosa, extrai o 1º bloco {...}. */
function extrairJson(texto: string): unknown | null {
  try {
    return JSON.parse(texto);
  } catch {
    const inicio = texto.indexOf("{");
    const fim = texto.lastIndexOf("}");
    if (inicio === -1 || fim === -1 || fim <= inicio) return null;
    try {
      return JSON.parse(texto.slice(inicio, fim + 1));
    } catch {
      return null;
    }
  }
}

/**
 * Chama o Claude Haiku com o topo do caldeirão (já filtrado/ordenado por peso por
 * quem chama — `bi.controller.ts`) e devolve as micro-histórias curadas.
 *
 * NUNCA lança: qualquer falha (rede, timeout, 429/500 da Anthropic, resposta fora
 * do formato) vira `{narrativas:[], fallback:true}` — o front cai pro caldeirão cru
 * como plano B honesto (`iris-descobriu-brief.md`: a promessa não é IA infalível,
 * é nunca fingir que é IA sendo template).
 */
export async function narrarSinais(
  sinais: SinalIrisDescobriu[],
): Promise<NarrarResultado> {
  if (sinais.length === 0) return { narrativas: [], fallback: false };

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error(
      "❌ [IRIS-LLM] ANTHROPIC_API_KEY ausente (dados/.env) — narração desligada, caindo pro fallback.",
    );
    return { narrativas: [], fallback: true };
  }

  // Só os campos que a IRIS precisa pra narrar — sem ruído de query interna.
  const payload = sinais.map((s) => ({
    id: s.id,
    tipo: s.tipo,
    titulo_dado: s.titulo_dado,
    entidade: s.entidade,
    valor_rs: s.valor_rs,
    campos: s.campos,
  }));

  try {
    const resp = await fetch(ANTHROPIC_MESSAGES_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: ANTHROPIC_MODEL,
        max_tokens: ANTHROPIC_MAX_TOKENS,
        // Haiku 5.5 pensa por padrão (adaptive) e devolve um bloco `thinking` ANTES do
        // texto; narração curta sobre fatos prontos não precisa — desligado (custo/latência).
        // `temperature` foi removido: o modelo o rejeita com 400 ("deprecated for this model").
        thinking: { type: "disabled" },
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: `SINAIS DE HOJE:\n${JSON.stringify(payload)}`,
          },
        ],
      }),
    });

    if (!resp.ok) {
      const corpo = await resp.text().catch(() => "");
      console.error(
        `❌ [IRIS-LLM] Anthropic respondeu ${resp.status}:`,
        corpo.slice(0, 300),
      );
      return { narrativas: [], fallback: true };
    }

    const data: any = await resp.json();
    const texto: string | undefined = (
      Array.isArray(data?.content) ? data.content : []
    ).find((b: any) => b?.type === "text")?.text;
    if (!texto) {
      console.error(
        "❌ [IRIS-LLM] resposta sem bloco de texto:",
        JSON.stringify(data).slice(0, 300),
      );
      return { narrativas: [], fallback: true };
    }

    const parsed = extrairJson(texto) as { narrativas?: unknown } | null;
    if (!parsed || !Array.isArray(parsed.narrativas)) {
      console.error(
        "❌ [IRIS-LLM] JSON fora do formato esperado, texto bruto:",
        texto.slice(0, 300),
      );
      return { narrativas: [], fallback: true };
    }

    const narrativas: NarrativaLLM[] = parsed.narrativas
      .filter(
        (n: any) =>
          n && typeof n.id === "string" && typeof n.historia === "string",
      )
      .map((n: any) => ({
        id: n.id,
        historia: n.historia,
        acao_label:
          typeof n.acao_label === "string" ? n.acao_label : "Ver detalhes",
        ferramenta:
          typeof n.ferramenta === "string" ? n.ferramenta : "Radar de Vendas",
      }));

    return { narrativas, fallback: false };
  } catch (e: any) {
    console.error("❌ [IRIS-LLM] falha na chamada:", e?.message ?? e);
    return { narrativas: [], fallback: true };
  }
}
