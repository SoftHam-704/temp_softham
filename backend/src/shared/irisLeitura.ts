/**
 * Leitura curta da IRIS sobre FATOS já medidos — o motor compartilhado pelos mapas (Oportunidades, Comparativo…).
 *
 * Princípio-mãe da casa: os detectores são determinísticos (os OLHOS; ficam em cada mapa) e o LLM é a VOZ e o JUÍZO — ele
 * escolhe o que importa e redige; NUNCA calcula e NUNCA inventa. Este arquivo só chama o modelo e devolve `{leitura, acao}`.
 *
 * Modelo BARATO (Haiku 5.5, `MODEL_HAIKU`): redação curta sobre fatos prontos. Nunca lança: qualquer falha (sem chave, rede,
 * 4xx/5xx, resposta fora do formato) vira `fallback: true` e a tela mostra só os números — a promessa não é IA infalível, é
 * nunca fingir que é IA sendo template. Cache em memória por 30 min (mesma pergunta, mesma resposta: não paga de novo a cada
 * abertura da janela).
 *
 * As LEIS DA CASA vão em todo prompt (`LEIS_DA_IRIS`): nunca "comissão" (é sigilo), nada de preço/margem/desconto como coisa
 * do REP (ele vende PELA indústria), nenhum número ou nome que não esteja nos fatos.
 */
import { moduloAberto } from "./moduloAberto";
import { tenantDoContexto } from "../config/tenantContexto";
import { MODEL_HAIKU } from "../modules/iris/router";

const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const MAX_TOKENS = 700;
const CACHE_MS = 30 * 60_000;

export const LEIS_DA_IRIS = `Leis inegociáveis: NUNCA diga 'comissão' (é sigilo) — fale em vendas, faturamento, positivação, oportunidade. O REP vende PELA indústria; nunca fale de preço, margem ou desconto como coisa dele. Só use os fatos dados — NUNCA invente número, nome ou item. Qualquer valor chamado 'regua' ou 'referencia' é uma RÉGUA de priorização, NÃO uma previsão: se citar, diga 'em jogo' ou 'de referência', nunca 'você vai vender'.
Seja específica: cite os nomes, 1 ou 2 itens ou a família, e o número que sustenta. Termine com UMA ação clara. Sem listas, sem markdown, sem emoji.
Responda SOMENTE um JSON válido: {"leitura":"...","acao":"..."}`;

export interface LeituraIris {
  leitura: string | null;
  acao: string | null;
  /** true = a IRIS não pôde escrever agora: a tela fica só com os números. */
  fallback: boolean;
}

function extrairJson(
  texto: string,
): { leitura?: unknown; acao?: unknown } | null {
  try {
    return JSON.parse(texto);
  } catch {
    const a = texto.indexOf("{");
    const b = texto.lastIndexOf("}");
    if (a === -1 || b <= a) return null;
    try {
      return JSON.parse(texto.slice(a, b + 1));
    } catch {
      return null;
    }
  }
}

const cache = new Map<string, { em: number; v: LeituraIris }>();

/**
 * @param etiqueta nome curto do mapa, para o log ("OPORTUNIDADES", "COMPARATIVO")
 * @param systemPrompt a alma do mapa + `LEIS_DA_IRIS`
 * @param chave chave do cache (mesmos parâmetros do mapa)
 * @param fatos só fatos medidos
 */
export async function lerComIris(
  etiqueta: string,
  systemPrompt: string,
  chave: string,
  fatos: Record<string, unknown>,
): Promise<LeituraIris> {
  /* Empresa nova entra sem IRIS: os mapas mostram só os números. */
  const empresa = tenantDoContexto();
  if (empresa && !(await moduloAberto(empresa, "iris"))) {
    return { leitura: null, acao: null, fallback: true };
  }
  /* A empresa faz parte da chave: indústria e cliente são numerados por empresa. */
  const k = `${empresa ?? "-"}|${etiqueta}|${chave}`;
  const quente = cache.get(k);
  if (quente && Date.now() - quente.em < CACHE_MS) return quente.v;

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error(
      `❌ [IRIS-${etiqueta}] ANTHROPIC_API_KEY ausente — leitura desligada.`,
    );
    return { leitura: null, acao: null, fallback: true };
  }
  try {
    const resp = await fetch(ANTHROPIC_MESSAGES_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: MODEL_HAIKU,
        max_tokens: MAX_TOKENS,
        thinking: { type: "disabled" },
        system: systemPrompt,
        messages: [
          { role: "user", content: `FATOS DO MAPA:\n${JSON.stringify(fatos)}` },
        ],
      }),
    });
    if (!resp.ok) {
      console.error(
        `❌ [IRIS-${etiqueta}] Anthropic respondeu ${resp.status}:`,
        (await resp.text().catch(() => "")).slice(0, 300),
      );
      return { leitura: null, acao: null, fallback: true };
    }
    const data: any = await resp.json();
    const texto: string | undefined = (
      Array.isArray(data?.content) ? data.content : []
    ).find((b: any) => b?.type === "text")?.text;
    const j = texto ? extrairJson(texto) : null;
    if (!j || typeof j.leitura !== "string" || !j.leitura.trim()) {
      console.error(
        `❌ [IRIS-${etiqueta}] resposta fora do formato:`,
        (texto ?? "").slice(0, 200),
      );
      return { leitura: null, acao: null, fallback: true };
    }
    const v: LeituraIris = {
      leitura: j.leitura.trim(),
      acao: typeof j.acao === "string" && j.acao.trim() ? j.acao.trim() : null,
      fallback: false,
    };
    cache.set(k, { em: Date.now(), v });
    return v;
  } catch (e) {
    console.error(
      `❌ [IRIS-${etiqueta}] falhou:`,
      e instanceof Error ? e.message : e,
    );
    return { leitura: null, acao: null, fallback: true };
  }
}
