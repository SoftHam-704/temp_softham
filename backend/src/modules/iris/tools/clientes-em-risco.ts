/**
 * clientes_em_risco — capability tipada para a análise de churn da carteira.
 *
 * A IRIS não escolhe janela, limiar, situação de pedido ou vendedor. Esta
 * capability chama a fonte única do módulo churn, que já mede ritmo individual,
 * queda de volume, histórico mínimo e data de referência. O modelo apenas
 * solicita o resultado e redige a resposta a partir dos fatos devolvidos.
 */
import { analisarChurn } from "../../churn/churn.service";
import { db } from "../../../shared/db";
import { lerIndustria } from "../industriaCitada";
import { checkContext, ToolContext } from "./ctx";

export const CLIENTES_EM_RISCO_TOOL = {
  name: "clientes_em_risco",
  description:
    "Analisa quem está em risco na carteira do REP usando a regra oficial de churn do sistema. " +
    "Use somente para risco, churn, clientes que pararam, estão esfriando ou sangrando. " +
    /* 🔴 Vocabulário acrescentado em 29/09, medido com o Jev (typesafe/jev-1.13):
       "quem está comprando menos do que o ciclo normal dele" — pergunta real de
       REP (salazarrep, 02/09) — tinha a escolha certa com confiança 0,39–0,65,
       e quem disputava era `nenhuma_tool`: a descrição falava em "esfriando" e
       "sangrando", nunca em RITMO. E ritmo é exatamente o que esta tool mede
       (atraso relativo 1,5×/3× e queda de volume 20%/50%, por cliente). */
    "Mede o RITMO DE COMPRA de cada cliente contra o dele mesmo: responde " +
    "'quem está comprando menos do que o normal dele', 'quem está atrasado em " +
    "relação ao ciclo de compra dele', 'quem está encolhendo'. É relativo ao " +
    "próprio cliente — para um prazo fixo em dias ('não compra há 90 dias'), " +
    "use clientes_que_sumiram. " +
    "Para pergunta sobre UMA indústria/marca ('quem esfriou na X'), passe `industria`: a mesma régua " +
    "é aplicada só às compras dela. " +
    "Não use para clientes que nunca compraram, ranking ABC ou comparação de vendas. " +
    "A janela e os critérios são fixos no servidor; não tente montar essa análise " +
    "com outras ferramentas nem inventar limiares.",
  input_schema: {
    type: "object",
    properties: {
      industria: {
        type: "string",
        description:
          "Nome reduzido da indústria, quando a pergunta é sobre uma só. Omita para a carteira toda.",
      },
    },
    required: [],
    additionalProperties: false,
  },
} as const;

export type ClientesEmRiscoResult =
  | {
      regra: "churn_relativo_v1";
      /** Presente quando quem pergunta não tem carteira: os números são da empresa. */
      alcance?: "empresa toda";
      /** Presente quando a análise foi de UMA indústria: diga os dois na resposta. */
      recorte?: { industria: string; alcance: "empresa toda" | "sua carteira" };
      criterio: {
        janelaDias: 180;
        comprasMinimasParaRitmo: 3;
        atrasoRelativoAlerta: 1.5;
        atrasoRelativoPerda: 3;
        inativoAcimaDeDias: 180;
        quedaVolumeLeve: 0.2;
        quedaVolumeGrave: 0.5;
      };
      referencia: ReturnType<typeof normalizarReferencia>;
      resumo: Awaited<ReturnType<typeof analisarChurn>>["resumo"];
      emRisco: Awaited<ReturnType<typeof analisarChurn>>["emRisco"];
      redes: Awaited<ReturnType<typeof analisarChurn>>["redes"];
    }
  | { erro: string; mensagem: string; dica: string };

function normalizarReferencia(
  referencia: Awaited<ReturnType<typeof analisarChurn>>["referencia"],
) {
  return {
    ...referencia,
    asOf: referencia.hoje,
  };
}

const DICA =
  "Use clientes_em_risco para risco/churn; a regra e o período são definidos pelo sistema.";

export async function clientesEmRisco(
  input: unknown,
  ctx: ToolContext,
): Promise<ClientesEmRiscoResult> {
  const ctxErr = checkContext(ctx, DICA, { aceitaEmpresa: true });
  if (ctxErr) return ctxErr;
  if (!ctx.request) {
    return {
      erro: "sem_request_autenticada",
      mensagem: "A análise de risco exige a sessão autenticada do REP.",
      dica: DICA,
    };
  }

  const pedida = String(
    (input as { industria?: unknown } | null | undefined)?.industria ?? "",
  ).trim();
  /* Sem carteira (D-17) a sessão pessoal é carteira VAZIA: a análise sem indústria também olha a empresa. */
  let request =
    ctx.semCarteira && ctx.requestDaEmpresa
      ? ctx.requestDaEmpresa
      : ctx.request;
  let recorte:
    { industria: string; alcance: "empresa toda" | "sua carteira" } | undefined;
  let industriaId: number | undefined;
  if (pedida) {
    request = ctx.requestDaEmpresa ?? ctx.request;
    const industria = await lerIndustria(db(request), pedida);
    if (!industria)
      return {
        erro: "industria_nao_encontrada",
        mensagem: `Não achei uma única indústria chamada "${pedida}" no cadastro.`,
        dica: "Peça ao representante o nome reduzido da indústria.",
      };
    industriaId = industria.id;
    recorte = {
      industria: industria.nome,
      alcance: ctx.requestDaEmpresa ? "empresa toda" : "sua carteira",
    };
  }

  const analise = await analisarChurn(request, {
    janelaDias: 180,
    limite: 100,
    ...(industriaId !== undefined ? { industriaId } : {}),
  });

  return {
    regra: "churn_relativo_v1",
    ...(recorte ? { recorte } : {}),
    ...(ctx.semCarteira ? { alcance: "empresa toda" as const } : {}),
    criterio: {
      janelaDias: 180,
      comprasMinimasParaRitmo: 3,
      atrasoRelativoAlerta: 1.5,
      atrasoRelativoPerda: 3,
      inativoAcimaDeDias: 180,
      quedaVolumeLeve: 0.2,
      quedaVolumeGrave: 0.5,
    },
    referencia: normalizarReferencia(analise.referencia),
    resumo: analise.resumo,
    emRisco: analise.emRisco,
    redes: analise.redes,
  };
}
