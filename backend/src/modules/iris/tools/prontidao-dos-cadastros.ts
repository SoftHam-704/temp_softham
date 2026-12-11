/**
 * prontidao_dos_cadastros — o check-list dos cadastros, para a IRIS avisar o que falta e ajudar a resolver
 * (Hamilton, 04/12/2026: «para que a Iris, ao perceber algo faltando, avise o usuário sobre as faltas e ajude-o a sanar
 * a pendência»; «agora vamos transformar a Iris em um funcionário do rep»).
 *
 * A IRIS NÃO calcula nada aqui: lê o MESMO `calcularProntidao` da janela «Check-list dos cadastros» (Utilitários). Só
 * agregados — nenhum nome de cliente, telefone ou CNPJ vai ao modelo. Leitura pura.
 *
 * Escopo: o gestor vê a empresa (a sessão sem o rebaixamento pessoal, `requestDaEmpresa`); o REP, a própria carteira.
 */
import {
  calcularProntidao,
  type Prontidao,
} from "../../prontidao/prontidao.service";
import { checkContext, type ToolContext } from "./ctx";

export const PRONTIDAO_DOS_CADASTROS_TOOL = {
  name: "prontidao_dos_cadastros",
  description:
    "O CHECK-LIST DOS CADASTROS: o que falta preencher para o RepOne e a IRIS funcionarem por inteiro (o mesmo da " +
    "janela «Check-list dos cadastros», em Utilitários). Use quando perguntarem 'o que falta no meu cadastro', 'meus " +
    "cadastros estão completos?', 'por que tal cliente não aparece no roteiro/na IRIS', 'o que eu preciso preencher', " +
    "'o sistema está pronto?', ou quando uma resposta sua depender de um dado que pode estar faltando (cidade, " +
    "telefone, tabela de preço, meta, vendedor). Devolve cada condição em AGREGADO (ex.: 575 de 584 clientes ativos " +
    "com cidade), o nível ('essencial' = sem isso algo para ou some da análise; 'plenitude' = deixa tudo mais " +
    "completo), o que o dado destrava HOJE, onde se corrige e a janela que abre o cadastro. Não traz a lista de " +
    "registros: para corrigir, oriente a abrir a janela indicada. Comece pelos itens essenciais com mais falta; diga o " +
    "que cada falta impede e onde resolver, com as palavras devolvidas. Não prometa o que 'destrava' não diz.",
  input_schema: {
    type: "object",
    properties: {},
    required: [],
    additionalProperties: false,
  },
} as const;

const DICA =
  "Use prontidao_dos_cadastros para saber o que falta nos cadastros; as contas são do servidor.";

/** O retorno, recortado para o modelo: os itens que faltam primeiro (essenciais antes), e os completos só contados. */
export function paraOModelo(p: Prontidao) {
  const pendentes = p.itens
    .filter((i) => i.estado === "parcial" || i.estado === "vazio")
    .sort(
      (a, b) =>
        (a.nivel === b.nivel ? 0 : a.nivel === "essencial" ? -1 : 1) ||
        b.falta / Math.max(b.base, 1) - a.falta / Math.max(a.base, 1),
    );
  return {
    regra: "prontidao_dos_cadastros_v1" as const,
    escopo: p.escopo,
    resumo: p.resumo,
    pendentes: pendentes.map((i) => ({
      item: i.titulo,
      nivel: i.nivel,
      faltam: i.falta,
      de: i.base,
      unidade: i.unidade,
      destrava: i.destrava,
      comoResolver: i.comoResolver,
      janela: i.janela,
      ...(i.nota ? { nota: i.nota } : {}),
    })),
    completos: p.itens
      .filter((i) => i.estado === "completo")
      .map((i) => i.titulo),
    ondeVer: "Utilitários › Check-list dos cadastros",
  };
}

export type ProntidaoResult =
  | ReturnType<typeof paraOModelo>
  | { erro: string; mensagem: string; dica: string };

export async function prontidaoDosCadastros(
  _input: unknown,
  ctx: ToolContext,
): Promise<ProntidaoResult> {
  const ctxErr = checkContext(ctx, DICA, { aceitaEmpresa: true });
  if (ctxErr) return ctxErr;
  const req = ctx.requestDaEmpresa ?? ctx.request;
  if (!req) {
    return {
      erro: "sem_request_autenticada",
      mensagem: "O check-list dos cadastros exige a sessão autenticada.",
      dica: DICA,
    };
  }
  return paraOModelo(await calcularProntidao(req));
}
