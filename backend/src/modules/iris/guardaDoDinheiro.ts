/**
 * Valor em reais que não veio de consulta nenhuma não chega à tela.
 *
 * Em 11/12/2026 o modelo escreveu seis meses de vendas «aproximadamente», porque a consulta não trazia o detalhe.
 * Prompt não segura isso. Aqui cada frase (ou linha) só sai depois de conferida: todo valor em reais dela precisa
 * existir no resultado de uma ferramenta do turno, na pergunta ou numa resposta anterior, com o arredondamento da
 * casa escrita (`dinheiroConfere`).
 *
 * Soma e diferença de dois valores também valem, em duas condições: os dois já citados nesta resposta (aí com
 * arredondamento), ou dois quaisquer consultados com o resultado escrito até o centavo. Folga livre sobre todos os
 * pares da consulta deixaria passar quase qualquer número. Outra conta (média, percentual do valor) cai.
 */
import { chave, dinheiroConfere, ESCALA, paraNumero } from "./guardaDaSerie";

export const AVISO_VALOR_RETIRADO =
  "\n\n(Retirei do texto valores em reais que não vieram da consulta.)";

const ESCRITO = String.raw`\d+(?:[.,]\d+)*`;
const GRANDEZA = "mil|milh[ãa]o|milh[õo]es|bilh[ãa]o|bilh[õo]es|mi|bi";
/** `R$ 1,2 milhão`, `R$ 30.896.814` */
const COM_CIFRAO = new RegExp(
  String.raw`R\$\s*-?\s*(${ESCRITO})(?:\s*(${GRANDEZA})(?!\p{L}))?`,
  "giu",
);
/** `9 milhões de reais`, `500 mil reais`, `1.200 reais` */
const EM_REAIS = new RegExp(
  String.raw`(?<![\p{L}\d.,$])(?<!\$\s)(${ESCRITO})\s*(?:(${GRANDEZA})\s+(?:de\s+)?)?reais(?!\p{L})`,
  "giu",
);
/** Fim de frase ou de linha: o que vem até aqui pode ser julgado e solto. */
const CORTE = /\n|[.!?;](?=\s)/;

/* «cerca de R$ 6 milhões» para 5,93 é arredondar; a casa exige 2 algarismos, aqui 1 passa se ficar a até 2%. */
const FOLGA_DE_UM_ALGARISMO = 0.02;
const umAlgarismo = (permitidos: Set<string>, escrito: string, alvo: number) =>
  escrito.length === 1 &&
  [...permitidos].some(
    (k) => Math.abs(Number(k) - alvo) <= Number(k) * FOLGA_DE_UM_ALGARISMO,
  );

/* Parcela menor que isto é contagem ou código, não dinheiro. */
const MENOR_PARCELA = 1000;

/** Somas e diferenças dos pares de valores já citados na resposta. */
function contas(citados: readonly number[]): Set<string> {
  const saida = new Set<string>();
  citados.forEach((a, i) =>
    citados
      .slice(i + 1)
      .forEach((b) => saida.add(chave(a + b)).add(chave(a - b))),
  );
  return saida;
}

/** `alvo` é a soma ou a diferença de dois valores consultados, ao centavo. */
const contaAoCentavo = (permitidos: Set<string>, alvo: number) =>
  [...permitidos].some((k) => {
    const outro = Math.abs(Number(k) - alvo);
    return (
      Number(k) >= MENOR_PARCELA &&
      outro >= MENOR_PARCELA &&
      permitidos.has(chave(outro))
    );
  });

const multiplicador = (grandeza: string | undefined) =>
  grandeza
    ? (ESCALA.find(([re]) => re.test(grandeza.toLowerCase()))?.[1] ?? 1)
    : 1;

function guardar(fonte: unknown, permitidos: Set<string>, fundo = 0): void {
  if (fundo > 8) return;
  if (typeof fonte === "number") {
    if (Number.isFinite(fonte)) permitidos.add(chave(fonte));
  } else if (typeof fonte === "string") {
    for (const m of fonte.matchAll(
      new RegExp(String.raw`(${ESCRITO})(?:\s*(${GRANDEZA})(?!\p{L}))?`, "giu"),
    )) {
      const n = paraNumero(m[1]!);
      if (Number.isFinite(n))
        permitidos.add(chave(n * multiplicador(m[2]))).add(chave(n));
    }
  } else if (fonte && typeof fonte === "object") {
    for (const v of Object.values(fonte)) guardar(v, permitidos, fundo + 1);
  }
}

export function criarGuardaDoDinheiro(
  enviar: (texto: string) => void,
  conversa: readonly unknown[],
) {
  const permitidos = new Set<string>([chave(0)]);
  guardar(conversa, permitidos);
  let pendente = "";
  let retiradas = 0;

  const citados: number[] = [];
  const bate = (
    valores: Set<string>,
    escrito: string,
    n: number,
    vezes: number,
  ) =>
    dinheiroConfere(valores, escrito, n, vezes) ||
    (vezes > 1 && umAlgarismo(valores, escrito, n * vezes));
  const derivado = (escrito: string, n: number, vezes: number) =>
    bate(contas(citados), escrito, n, vezes) ||
    (vezes === 1 && /,\d{2}$/.test(escrito) && contaAoCentavo(permitidos, n));

  const confere = (frase: string) =>
    [COM_CIFRAO, EM_REAIS].every((re) =>
      [...frase.matchAll(re)].every((m) => {
        const n = paraNumero(m[1]!);
        const vezes = multiplicador(m[2]);
        if (!Number.isFinite(n)) return false;
        if (bate(permitidos, m[1]!, n, vezes)) {
          /* só o valor consultado vira parcela: conta sobre conta não encadeia */
          citados.push(n * vezes);
          return true;
        }
        return derivado(m[1]!, n, vezes);
      }),
    );

  const julgar = (frase: string, enviarAgora: boolean) => {
    if (!confere(frase)) retiradas += 1;
    else if (enviarAgora && frase !== "") enviar(frase);
  };

  return {
    /** Resultado de ferramenta: os valores dele passam a valer. */
    permitir(dados: unknown): void {
      guardar(dados, permitidos);
    },
    onTexto(texto: string): void {
      pendente += texto;
      for (let m = CORTE.exec(pendente); m; m = CORTE.exec(pendente)) {
        const fim = m.index + 1;
        julgar(pendente.slice(0, fim), true);
        pendente = pendente.slice(fim);
      }
    },
    /** Solta o que ficou sem fim de frase (fim do turno, ou antes de uma ferramenta). Idempotente. */
    finalizar({ enviar: enviarAgora = true } = {}): { retiradas: number } {
      julgar(pendente, enviarAgora);
      pendente = "";
      return { retiradas };
    },
  };
}
