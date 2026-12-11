/**
 * PORTA SOMBRA — Fase 1: o ARQUIVO ÚNICO.
 *
 * É o único lugar onde moram: o endpoint e o modelo do Jev, o timeout, as
 * dimensões que a sombra pergunta, os textos das perguntas, os limiares, a
 * allowlist de tenants, os tetos de custo e a lista de usuários internos.
 * Mudou um número aqui, mudou a `config_versao` — e o placar recusa misturar
 * versões (R-08).
 *
 * ── O QUE ESTE ARQUIVO NÃO FAZ ───────────────────────────────────────────────
 * Não lê variável de ambiente, não chama rede, não é importado por nada que
 * rode no caminho do REP (a Fase 1 não liga nada nos handlers). O NOME da
 * variável que guarda a chave do Jev entra na Fase 3, junto com o código que a
 * lê — declará-lo aqui antes só faria o teste de chaves órfãs achar que ela já
 * é consumida.
 *
 * ── AS DECISÕES QUE ELE CARREGA ──────────────────────────────────────────────
 * D-03 (Hamilton): API direta da TypeSafe, modelo `jev-1.13.0` FIXADO. Nada de OpenRouter no V2
 *      (a observação de gráfico via OpenRouter, de 01/10, foi substituída pelo plano visual na
 *      mesma chamada direta — `planoVisualAtivo.ts`).
 * D-04 (a): dimensões rota_env, julgamento, risco, escrita, tool; `meta` só
 *      como canário. Modo e complexidade ficam de fora (sem consumidor).
 * D-07 (a): τ = 0,70 para Choice, 0,50 para Noul — fixos.
 * D-10 (a): 300 chamadas/dia/processo, US$ 0,10/dia, 20/usuário/min, 8 em
 *      voo, ZERO retry.
 * D-11 (a): só o tenant de laboratório (`softhamdev`) — qualquer outro tenant
 *      é recusado antes de chamada ou escrita.
 * D-12 (a): os critérios da Choice de tool NÃO são escritos aqui — derivam de
 *      `catalogoAtivo()` em execução, e o hash deles entra na `config_versao`.
 *      Um conceito, uma casa.
 *
 * 🔴 Todo texto abaixo vai a um LLM EXTERNO. Nome real de cliente ou indústria
 * aqui atravessaria tenants, e documento (CNPJ, telefone…) seria vazamento.
 * `prove:sem-nome-real` lê estes textos (via `textosDaConfig`) e barra o deploy.
 */
import { createHash } from "node:crypto";
import type { AnthropicToolDef } from "../anthropicStream";

export type DimensaoDaPorta = "rota_env" | "julgamento" | "risco" | "escrita" | "tool" | "meta";

interface DimensaoChoice {
  readonly tipo: "choice";
  readonly instrucao: string;
  /** Para `tool` as opções vêm do catálogo, não daqui. */
  readonly opcoes: readonly { readonly id: string; readonly criterio: string }[] | "catalogo";
}
interface DimensaoNoul {
  readonly tipo: "noul";
  readonly instrucao: string;
  /** O que significa "sim" — escrito à parte para o teste de texto olhar. */
  readonly criterioSim: string;
}
type Dimensao = DimensaoChoice | DimensaoNoul;

export const PORTA_CONFIG = {
  /* ── D-03 ── */
  endpoint: "https://api.typesafe.ai/v1/systemone",
  modelo: "jev-1.13.0",
  /* 1.500 ms (recomendação do war game, F3): a medição do Supervisor deu
     247–445 ms por esta rota. O número definitivo vem da F6, medido DO
     SERVIDOR. Falhar ABERTO é a regra — estourou, a IRIS segue como sempre. */
  timeoutMs: 1_500,

  /* ── D-07 ── */
  limiar: { choice: 0.7, noul: 0.5 },

  /* ── D-10 ── */
  tetos: {
    chamadasPorDiaPorProcesso: 300,
    custoUsdPorDia: 0.1,
    chamadasPorUsuarioPorMinuto: 20,
    emVoo: 8,
    retentativas: 0,
  },

  /* O PREÇO DO JEV (D-10), em USD por 1 milhão de tokens.
     Fonte: rodapé da página Usage do console da TypeSafe, lido pelo Hamilton em 01/10/2026:
     "Estimated at $0.042/MTok input · Free output" — só a ENTRADA é cobrada (o Jev devolve
     probabilidades). É uma ESTIMATIVA do console ("See billing for more details"): confira
     contra o gasto real quando os gráficos atualizarem (as 200 chamadas de medição de 01/10
     = 863.000 tokens de entrada ≈ US$ 0,0362).
     Com ~4.315 tokens de entrada por chamada, 1 chamada ≈ US$ 0,00018 e as 300 chamadas/dia
     ≈ US$ 0,054: o teto de CUSTO (US$ 0,10) não é o que limita — o de chamadas é.
     `null` aqui faria a sombra NÃO rodar (um teto que não se pode calcular não é teto). */
  precoUsdPorMilhaoDeTokens: { entrada: 0.042, saida: 0 } as { entrada: number; saida: number } | null,

  /* ── D-11: SÓ o tenant de laboratório ──
     O banco `repone` tem UM tenant: o schema `softhamdev` (medido em 01/10/2026: os únicos
     schemas são `public` e `softhamdev`; 856 clientes, 6.894 pedidos — os dados da R.O Consult,
     segundo o Hamilton). É também o nome que o login entrega (`req.user.schema`, da tabela de
     roteamento do master) e o que `iris_uso` grava. Quando houver um 2º tenant de verdade,
     este é o lugar de decidir, explicitamente. */
  tenantsPermitidos: ["softhamdev"] as readonly string[],
  /** Usuários internos (nossos), no formato `<tenant_schema>:<user_id>` — `user_id` é o código
   *  DENTRO do tenant, então o par é a identidade. O placar separa o tráfego de teste. */
  usuariosInternos: [] as readonly string[],

  /* ── D-04 ── */
  dimensoes: {
    rota_env: {
      tipo: "choice",
      instrucao:
        "Escolha o caminho que a tela principal do representante deve tomar para esta pergunta.",
      opcoes: [
        { id: "roteiro", criterio: "A pergunta é sobre rota, viagem, visitas ou deslocamento entre clientes." },
        { id: "estado_da_carteira", criterio: "A pergunta pede o estado ATUAL da carteira: como está, quem comprou, quanto vendeu agora. Não inclui evolução no tempo, série mensal ou histórico de faturamento: isso é outra." },
        { id: "outra", criterio: "Qualquer outro assunto." },
      ],
    },
    julgamento: {
      tipo: "noul",
      instrucao: "A pergunta pede uma opinião, uma recomendação ou um julgamento, e não apenas um dado?",
      criterioSim: "O representante quer saber o que fazer, o que priorizar ou se algo é bom ou ruim.",
    },
    risco: {
      tipo: "noul",
      instrucao: "A pergunta é sobre clientes que compram menos, pararam de comprar ou estão em risco de sumir?",
      criterioSim: "O assunto é queda de compra, atraso no ritmo, cliente esfriando ou perdido.",
    },
    escrita: {
      tipo: "noul",
      instrucao: "A pergunta pede para alterar, cadastrar, apagar ou enviar alguma coisa, e não apenas consultar?",
      criterioSim: "O representante quer que o sistema faça uma mudança: criar, atualizar, inativar ou mandar mensagem.",
    },
    tool: {
      tipo: "choice",
      instrucao:
        "Escolha a ferramenta do catálogo que melhor responde a pergunta. Se faltar informação para escolher, peça esclarecimento. Se nenhuma serve, diga nenhuma.",
      opcoes: "catalogo",
    },
    /* CANÁRIO, não dimensão de decisão: serve para provar que a sombra está
       ligada e olhando (R-06). Sem consumidor. */
    meta: {
      tipo: "noul",
      instrucao: "A pergunta é sobre a meta de vendas de uma indústria?",
      criterioSim: "O representante pergunta como está, quanto falta ou qual é a meta.",
    },
  } satisfies Record<DimensaoDaPorta, Dimensao>,

  /** Opções fixas que a Choice de tool ganha além do catálogo. */
  opcoesFixasDaTool: [
    { id: "pedir_esclarecimento", criterio: "A pergunta é vaga demais ou falta um dado essencial (por exemplo, de qual cliente ou indústria se trata)." },
    { id: "nenhuma", criterio: "Nenhuma ferramenta do catálogo serve para esta pergunta." },
  ],
} as const;

/* ────────────────────────────────────────────────────────────────────────────
   D-12 — critérios da Choice de tool, DERIVADOS do catálogo em execução
   ──────────────────────────────────────────────────────────────────────────── */

export interface CriterioDeTool {
  readonly id: string;
  readonly criterio: string;
}

/** As opções da Choice de tool: o catálogo ativo + as duas fixas. Ordem estável. */
export function criteriosDaTool(catalogo: readonly Pick<AnthropicToolDef, "name" | "description">[]): CriterioDeTool[] {
  const doCatalogo = catalogo
    .map((t) => ({ id: t.name, criterio: t.description ?? "" }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return [...doCatalogo, ...PORTA_CONFIG.opcoesFixasDaTool];
}

function sha256(texto: string): string {
  return createHash("sha256").update(texto).digest("hex");
}

/** JSON com chaves ordenadas: o mesmo conteúdo dá sempre o mesmo texto. */
function estavel(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(estavel).join(",")}]`;
  if (valor && typeof valor === "object") {
    const o = valor as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${estavel(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(valor);
}

/** `config_versao` = sha256(conteúdo deste arquivo + critérios derivados do catálogo). */
export function configVersao(catalogo: readonly Pick<AnthropicToolDef, "name" | "description">[]): string {
  return sha256(estavel(PORTA_CONFIG) + "\n" + estavel(criteriosDaTool(catalogo)));
}

/* ────────────────────────────────────────────────────────────────────────────
   Os textos que VÃO ao Jev — para a trava de deploy olhar
   ──────────────────────────────────────────────────────────────────────────── */

/** Todo texto fixo deste arquivo que sai para o fornecedor. Não inclui o
 *  catálogo: a trava já lê as descrições de tool por conta própria. */
export function textosDaConfig(): { onde: string; texto: string }[] {
  const saida: { onde: string; texto: string }[] = [];
  for (const [nome, d] of Object.entries(PORTA_CONFIG.dimensoes) as [string, Dimensao][]) {
    saida.push({ onde: `porta.config · ${nome} · instrucao`, texto: d.instrucao });
    if (d.tipo === "noul") {
      saida.push({ onde: `porta.config · ${nome} · criterioSim`, texto: d.criterioSim });
    } else if (d.opcoes !== "catalogo") {
      for (const o of d.opcoes) saida.push({ onde: `porta.config · ${nome} · opcao ${o.id}`, texto: o.criterio });
    }
  }
  for (const o of PORTA_CONFIG.opcoesFixasDaTool) {
    saida.push({ onde: `porta.config · tool · opcao fixa ${o.id}`, texto: o.criterio });
  }
  return saida;
}
