/**
 * CAMADAS 2, 3 e 4 (a TRAVA em si) da TRAVA DE ORÇAMENTO DE IA — Hamilton,
 * 2026-07-31: "35 reps, 18M tokens/mês e capaz de dobrar; precisamos de algum
 * tipo de bloqueio pra não extrapolar o orçamento".
 *
 * PRINCÍPIO Nº1 (não negociável, dito pelo Hamilton na missão): NUNCA cortar
 * o REP no meio do trabalho. Por isso `avaliarOrcamento` roda uma vez SÓ, no
 * INÍCIO do turno (`modules/iris/chat.controller.ts`, antes do loop de
 * tool-use) — nunca no meio de uma resposta em streaming. E por isso o
 * vocabulário dos níveis é DEGRADAÇÃO, não morte: "ok" → "aviso" → modelo mais
 * barato → tools mais baratas → só o último degrau vira bloqueio, e sempre
 * com uma mensagem HONESTA em PT-BR (nunca erro técnico, nunca silêncio).
 *
 * Cada camada lê o consumo já convertido em R$ (`iris-uso.ts` mede em USD via
 * `iris-custo.ts`; aqui convertemos com `usdParaBrl` porque os limites abaixo
 * são pensados em R$ — é o que o Hamilton vai calibrar olhando fatura).
 *
 * ── DEFAULTS DE ENV (chute inicial — Hamilton pediu a trava, não deu os
 * números exatos; calibrar com dado real depois que a telemetria rodar
 * algumas semanas) ──────────────────────────────────────────────────────────
 *   IRIS_TETO_MES_TENANT_BRL  = 500   (teto do TENANT inteiro no mês)
 *   IRIS_LIMITE_DIA_REP_BRL   = 15    (cota de CADA REP por dia)
 *   IRIS_DISJUNTOR_PISO_BRL   = 5     (piso absoluto do disjuntor — ver camada 4)
 *   IRIS_USD_BRL              = 6.0   (câmbio; vive em `iris-custo.ts`)
 *
 * ⚠️ Teto/cota AUSENTE do env → usa o default acima (a trava fica ligada por
 * padrão, não desligada por esquecimento). Teto/cota configurado EXPLICITAMENTE
 * como 0 → SEM limite naquela camada (`nivel` nunca fecha por ela) — é a via de
 * escape intencional pra alguém desligar uma camada sem editar código; ver
 * `envNumero` abaixo pra como essa distinção (ausente × zero) é feita.
 */
import {
  consumoDoRepHoje,
  consumoDoTenantNoMes,
  consumoDoRepUltimaHora,
  medianaPorRepUltimaHora,
} from "./iris-uso";
import { usdParaBrl } from "./iris-custo";

export type NivelOrcamento =
  "ok" | "aviso" | "haiku_only" | "tools_only" | "bloqueado";

export interface VeredictoOrcamento {
  nivel: NivelOrcamento;
  /** Texto HONESTO pro REP, em PT-BR, sem jargão técnico — é o que
   * `chat.controller.ts` manda como resposta quando `nivel === "bloqueado"`,
   * e o que a UI pode mostrar nos outros níveis. Vazio quando `nivel === "ok"`
   * (nada a avisar). */
  motivo: string;
  consumoRepHojeBrl: number;
  consumoTenantMesBrl: number;
  limiteRepDiaBrl: number;
  tetoTenantMesBrl: number;
  /** % do TETO DO TENANT consumido no mês (0 quando não há teto configurado). */
  percentualTeto: number;
}

/**
 * Lê um número de env distinguindo 3 casos: AUSENTE (string vazia/undefined)
 * → usa `def`; valor inválido (não-numérico ou negativo) → usa `def` (config
 * quebrada não pode travar ninguém); valor válido, INCLUSIVE 0 → usa o valor
 * literal (0 é o escape intencional de "sem limite nessa camada", ver
 * cabeçalho do arquivo — por isso não dá pra tratar "0" como ausente).
 */
function envNumero(nome: string, def: number): number {
  const raw = process.env[nome];
  if (raw === undefined || raw.trim() === "") return def;
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 ? v : def;
}

/** Doutrina fail-open (mesma de `iris-uso.ts`, reforçada aqui): mesmo que o
 * módulo de telemetria um dia deixe de obedecer o próprio contrato (ex.: um
 * mock de teste que rejeita a Promise em vez de resolver com fallback), a
 * TRAVA em si nunca pode travar por causa disso — na dúvida, "ok". */
async function seguro<T>(
  label: string,
  fallback: T,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    console.error(
      `⚠️ [iris-orcamento] telemetria falhou (${label}) — fail-open:`,
      e instanceof Error ? e.message : e,
    );
    return fallback;
  }
}

/**
 * Avalia o orçamento de IA pro turno que está prestes a começar. Ordem de
 * precedência — O MAIS RESTRITIVO VENCE:
 *   4. DISJUNTOR      — consumo atípico do REP na última hora → bloqueado.
 *   3. TETO DO TENANT — % do orçamento mensal da empresa.
 *   2. COTA DO REP    — % da cota diária deste REP.
 * (a numeração 2→3→4 é a da spec/roadmap da trava; aqui é AVALIADA na ordem
 * inversa — 4 primeiro — porque é a mais restritiva e não depende das outras).
 */
export async function avaliarOrcamento(
  empresaId: number | undefined,
  userId: number | undefined,
): Promise<VeredictoOrcamento> {
  // ── DEFAULTS: TETO E COTA NASCEM DESLIGADOS (0 = sem limite) ────────────────
  // Contraponto do `dba` ao criar a tabela, ACEITO por mim e por Hamilton
  // (2026-07-31): *"travar por chute derruba a IRIS na cara dos REPs que a estão
  // adorando; cota/teto só depois de 2-4 semanas de dado real pra calibrar"*.
  // R$ 500/mês e R$ 15/dia eram PALPITE meu — palpite não bloqueia ninguém.
  // A máquina fica pronta e MEDINDO; Hamilton liga por env quando o histórico
  // disser onde é o normal. Config esquecida NUNCA bloqueia (falha pro lado de servir).
  const tetoTenantMesBrl = envNumero("IRIS_TETO_MES_TENANT_BRL", 0);
  const limiteRepDiaBrl = envNumero("IRIS_LIMITE_DIA_REP_BRL", 0);
  // ⚠️ O DISJUNTOR (camada 4) NASCE LIGADO, de propósito: ele é RELATIVO (10× a
  // mediana da própria equipe), então NÃO precisa de calibração — protege contra
  // loop/bug/abuso desde o dia 1, que é o cenário que realmente assusta. O piso
  // existe só pra "10× de quase-zero" não disparar.
  const disjuntorPisoBrl = envNumero("IRIS_DISJUNTOR_PISO_BRL", 5);

  const repHoje = userId
    ? await seguro("consumoDoRepHoje", { custoUsd: 0, consultas: 0 }, () =>
        consumoDoRepHoje(userId, empresaId),
      )
    : { custoUsd: 0, consultas: 0 };
  const tenantMes = empresaId
    ? await seguro("consumoDoTenantNoMes", { custoUsd: 0, consultas: 0 }, () =>
        consumoDoTenantNoMes(empresaId),
      )
    : { custoUsd: 0, consultas: 0 };

  const consumoRepHojeBrl = usdParaBrl(repHoje.custoUsd);
  const consumoTenantMesBrl = usdParaBrl(tenantMes.custoUsd);
  const percentualTeto =
    tetoTenantMesBrl > 0 ? (consumoTenantMesBrl / tetoTenantMesBrl) * 100 : 0;

  const base = {
    consumoRepHojeBrl,
    consumoTenantMesBrl,
    limiteRepDiaBrl,
    tetoTenantMesBrl,
    percentualTeto,
  };

  // ── CAMADA 4 — DISJUNTOR. Consumo do REP na última 1h ≥ 10× a mediana dos
  // REPs do tenant na MESMA hora, E acima de um piso absoluto (pra não
  // disparar com números minúsculos — "10× de quase-zero" ainda é
  // quase-zero). É o que evita a conta de 10× num fim de semana sem ninguém
  // olhando. Checada PRIMEIRO: se disparar, vence mesmo com teto/cota folgados. ──
  if (userId && empresaId) {
    const repUltimaHoraUsd = await seguro("consumoDoRepUltimaHora", 0, () =>
      consumoDoRepUltimaHora(userId, empresaId),
    );
    const medianaUsd = await seguro("medianaPorRepUltimaHora", 0, () =>
      medianaPorRepUltimaHora(empresaId),
    );
    const repUltimaHoraBrl = usdParaBrl(repUltimaHoraUsd);
    const medianaBrl = usdParaBrl(medianaUsd);

    if (
      repUltimaHoraBrl >= disjuntorPisoBrl &&
      repUltimaHoraBrl >= medianaBrl * 10
    ) {
      return {
        ...base,
        nivel: "bloqueado",
        motivo:
          "Detectei um consumo de IA bem fora do padrão da sua equipe na última hora " +
          "e bloqueei por segurança — o suporte já foi avisado. Isso costuma ser rápido " +
          "de resolver; se for urgente, fale com o suporte.",
      };
    }
  }

  // ── CAMADA 3 — TETO DO TENANT. Ausente/0 → SEM limite (config esquecida
  // nunca pode travar a empresa inteira). ─────────────────────────────────
  if (tetoTenantMesBrl > 0) {
    if (percentualTeto >= 100) {
      return {
        ...base,
        nivel: "bloqueado",
        motivo:
          `A empresa atingiu o orçamento de IA deste mês (R$ ${tetoTenantMesBrl.toFixed(2)}). ` +
          "A IRIS volta a responder no início do próximo mês — ou peça ao seu ADM pra rever o teto.",
      };
    }
    if (percentualTeto >= 90) {
      return {
        ...base,
        nivel: "tools_only",
        motivo:
          "A empresa já usou 90% do orçamento de IA deste mês. Por ora a IRIS só responde " +
          "com as consultas prontas do sistema (sem SQL livre), pra esticar o que resta até o fim do mês.",
      };
    }
    if (percentualTeto >= 80) {
      return {
        ...base,
        nivel: "haiku_only",
        motivo:
          "A empresa já usou 80% do orçamento de IA deste mês. Por ora a IRIS está respondendo " +
          "com um modelo mais econômico, pra esticar o orçamento até o fim do mês.",
      };
    }
  }

  // ── CAMADA 2 — COTA DIÁRIA DO REP. Ausente/0 → SEM limite. Só restringe
  // ESTE REP (nunca o tenant inteiro). ────────────────────────────────────
  if (limiteRepDiaBrl > 0) {
    const percentualRep = (consumoRepHojeBrl / limiteRepDiaBrl) * 100;
    if (percentualRep >= 100) {
      return {
        ...base,
        nivel: "bloqueado",
        motivo:
          `Você atingiu sua cota diária de IA de hoje (R$ ${limiteRepDiaBrl.toFixed(2)}) — ` +
          "ela renova amanhã. Se precisar continuar hoje, fale com seu gestor.",
      };
    }
    if (percentualRep >= 80) {
      return {
        ...base,
        nivel: "aviso",
        motivo:
          `Você já usou ${percentualRep.toFixed(0)}% da sua cota diária de IA de hoje — ` +
          "sem restrição por enquanto, é só um aviso.",
      };
    }
  }

  return { ...base, nivel: "ok", motivo: "" };
}
