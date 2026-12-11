/**
 * VALIDAÇÃO NO SERVIDOR da criação de contas a pagar/receber (FIN itens 1-2, 03/11/2026).
 *
 * Antes, a proteção vivia só no cliente: a rota aceitava valor ≤ 0, data inexistente (31/02), ano 0001 ou 9999,
 * mais de 120 parcelas e a soma das parcelas diferente do valor da conta. Aqui tudo vira 400 com frase em português
 * simples, ANTES de abrir a transação: falha de validação nunca grava nada.
 *
 * Lei (cada limite tem motivo):
 *  - VALOR: número finito > 0, no máximo 2 casas, teto R$ 999.999.999,99 por conta e por parcela. O teto é deliberado:
 *    a coluna (numeric(15,2)) aceitaria ~R$ 10 trilhões, e é justamente aí que mora o erro de digitação (vírgula no
 *    lugar errado, número colado). Nenhum escritório de representação lança R$ 1 bilhão numa conta; se um dia precisar,
 *    sobe-se este número por decisão registrada, não por acidente.
 *  - DATA: AAAA-MM-DD que EXISTE no calendário (31/02 não passa), ano entre 2000 e 2100.
 *  - PARCELAS: inteiro de 1 a 120 (o mesmo limite do cliente e do V1); número da parcela inteiro, único.
 *  - SOMA: com parcelas explícitas, a soma delas (em centavos inteiros) tem que ser IGUAL ao valor da conta informado.
 *    MUDANÇA DE COMPORTAMENTO: antes o servidor ignorava o `valor_total` enviado e gravava a soma, sem avisar quando
 *    divergiam (a gaveta mostrava "difere" e deixava salvar). Se o `valor_total` não vier, vale a soma, como sempre.
 *  - TEXTO: descrição obrigatória (≤ 200, colunas varchar(200)), documento ≤ 50, observações ≤ 2000; sem caractere de
 *    controle (nulo, ESC, etc.; observações aceitam quebra de linha e tab).
 *  - VENCIMENTO × EMISSÃO: no caminho de parcelas GERADAS pelo servidor (numero_parcelas + intervalo), o 1º vencimento
 *    não pode ser anterior à emissão. NÃO se aplica às parcelas explícitas: o Lançamento em Lote do V2 grava
 *    emissão = hoje e aceita 1º vencimento no passado (aviso, não bloqueio — decisão da parte B), e bloquear aqui
 *    quebraria um payload legítimo.
 */
export const MAX_PARCELAS = 120;
/** R$ 999.999.999,99 por conta e por parcela. */
export const TETO_VALOR = 999_999_999.99;

export type Resultado<T> =
  { ok: true; dados: T } | { ok: false; message: string };

const falha = (message: string): { ok: false; message: string } => ({
  ok: false,
  message,
});
const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/* ————————————————— primitivas ————————————————— */

/** Centavos inteiros de um valor monetário válido (>0, ≤ teto, 2 casas); `null` com motivo se não for. */
export function centavosDe(
  v: unknown,
  rotulo: string,
): { ok: true; centavos: number } | { ok: false; message: string } {
  let n: number;
  if (typeof v === "number") n = v;
  else if (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim()))
    n = Number(v.trim());
  else return falha(`${rotulo}: informe um valor numérico.`);
  if (!Number.isFinite(n))
    return falha(`${rotulo}: informe um valor numérico.`);
  if (n <= 0) return falha(`${rotulo}: o valor deve ser maior que zero.`);
  if (Math.abs(Math.round(n * 100) / 100 - n) > 1e-9)
    return falha(`${rotulo}: use no máximo 2 casas decimais (centavos).`);
  if (n > TETO_VALOR)
    return falha(
      `${rotulo}: o valor passa do limite de ${brl(TETO_VALOR)}. Confira a vírgula.`,
    );
  return { ok: true, centavos: Math.round(n * 100) };
}

/** Data AAAA-MM-DD que existe no calendário, ano 2000..2100. */
export function dataIsoValida(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const [a, me, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (a < 2000 || a > 2100) return false;
  const dt = new Date(Date.UTC(a, me - 1, d));
  return (
    dt.getUTCFullYear() === a &&
    dt.getUTCMonth() === me - 1 &&
    dt.getUTCDate() === d
  );
}

const CONTROLE_LINHA = /[\u0000-\u001F\u007F]/;
const CONTROLE_TEXTO = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/; // deixa \t \n \r

function texto(
  v: unknown,
  max: number,
  rotulo: string,
  opts: { obrigatorio?: boolean; multilinha?: boolean },
): { ok: true; valor: string | null } | { ok: false; message: string } {
  if (v == null || (typeof v === "string" && v.trim() === "")) {
    return opts.obrigatorio
      ? falha(`Informe ${rotulo}.`)
      : { ok: true, valor: null };
  }
  if (typeof v !== "string")
    return falha(
      `${rotulo[0].toUpperCase() + rotulo.slice(1)} deve ser um texto.`,
    );
  const t = v.trim();
  if ((opts.multilinha ? CONTROLE_TEXTO : CONTROLE_LINHA).test(t))
    return falha(
      `${rotulo[0].toUpperCase() + rotulo.slice(1)} tem caracteres inválidos.`,
    );
  if (t.length > max)
    return falha(
      `${rotulo[0].toUpperCase() + rotulo.slice(1)} passa de ${max} caracteres.`,
    );
  return { ok: true, valor: t };
}

/** id opcional: vazio/0/null → null (como o `|| null` de sempre); senão inteiro positivo. */
function idOpcional(
  v: unknown,
  rotulo: string,
): { ok: true; id: number | null } | { ok: false; message: string } {
  if (v == null || v === "" || v === 0 || v === "0" || v === false)
    return { ok: true, id: null };
  const n =
    typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n <= 0 || n > 2147483647)
    return falha(`${rotulo} inválido.`);
  return { ok: true, id: n };
}

function inteiroEntre(
  v: unknown,
  min: number,
  max: number,
): { ok: true; n: number } | { ok: false } {
  const n =
    typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max)
    return { ok: false };
  return { ok: true, n };
}

/* ————————————————— a conta ————————————————— */

export type ContaValidada = {
  descricao: string;
  numero_documento: string | null;
  observacoes: string | null;
  data_emissao: string;
  data_vencimento: string;
  id_favorecido: number | null;
  id_plano_contas: number | null;
  id_centro_custo: number | null;
  valorTotalCentavos: number;
  /** parcelas explícitas (editor/lote), em centavos; `null` = o servidor gera a partir de numero_parcelas + intervalo */
  parcelas:
    | { numero_parcela: number; centavos: number; data_vencimento: string }[]
    | null;
  numeroParcelas: number;
  intervaloDias: number;
};

/**
 * Valida o corpo de POST /contas-pagar|receber. `campoFav` = "id_fornecedor" | "id_cliente".
 * Devolve os dados já normalizados (texto aparado, centavos inteiros) ou a primeira mensagem de erro.
 */
export function validarNovaConta(
  body: Record<string, unknown> | undefined,
  campoFav: "id_fornecedor" | "id_cliente",
): Resultado<ContaValidada> {
  const b = body ?? {};

  const descricao = texto(b.descricao, 200, "a descrição", {
    obrigatorio: true,
  });
  if (!descricao.ok) return descricao;
  const documento = texto(b.numero_documento, 50, "o número do documento", {});
  if (!documento.ok) return documento;
  const obs = texto(b.observacoes, 2000, "as observações", {
    multilinha: true,
  });
  if (!obs.ok) return obs;

  if (b.data_emissao == null || b.data_emissao === "")
    return falha("Informe a data de emissão.");
  if (!dataIsoValida(b.data_emissao))
    return falha(
      "A data de emissão é inválida. Use uma data real entre 2000 e 2100.",
    );
  const emissao = b.data_emissao as string;

  const rotuloFav = campoFav === "id_fornecedor" ? "Fornecedor" : "Cliente";
  const fav = idOpcional(b[campoFav], rotuloFav);
  if (!fav.ok) return fav;
  const plano = idOpcional(b.id_plano_contas, "Plano de contas");
  if (!plano.ok) return plano;
  const centro = idOpcional(b.id_centro_custo, "Centro de custo");
  if (!centro.ok) return centro;

  const comum = {
    descricao: descricao.valor as string,
    numero_documento: documento.valor,
    observacoes: obs.valor,
    data_emissao: emissao,
    id_favorecido: fav.id,
    id_plano_contas: plano.id,
    id_centro_custo: centro.id,
  };

  /* ——— parcelas explícitas (Nova conta com ParcelasEditor, Lançamento em Lote) ——— */
  if (Array.isArray(b.parcelas) && b.parcelas.length > 0) {
    const lista = b.parcelas as unknown[];
    if (lista.length > MAX_PARCELAS)
      return falha(
        `Uma conta pode ter no máximo ${MAX_PARCELAS} parcelas (vieram ${lista.length}).`,
      );
    const vistos = new Set<number>();
    const parcelas: NonNullable<ContaValidada["parcelas"]> = [];
    let soma = 0;
    for (let i = 0; i < lista.length; i++) {
      const it = lista[i];
      const rot = `Parcela ${i + 1}`;
      if (!it || typeof it !== "object" || Array.isArray(it))
        return falha(`${rot}: dados inválidos.`);
      const o = it as Record<string, unknown>;
      const num = inteiroEntre(o.numero_parcela, 1, MAX_PARCELAS);
      if (!num.ok)
        return falha(
          `${rot}: o número da parcela deve ser um inteiro de 1 a ${MAX_PARCELAS}.`,
        );
      if (vistos.has(num.n))
        return falha(`${rot}: o número ${num.n} aparece mais de uma vez.`);
      vistos.add(num.n);
      const c = centavosDe(o.valor, rot);
      if (!c.ok) return c;
      if (!dataIsoValida(o.data_vencimento))
        return falha(
          `${rot}: o vencimento é inválido. Use uma data real entre 2000 e 2100.`,
        );
      soma += c.centavos;
      parcelas.push({
        numero_parcela: num.n,
        centavos: c.centavos,
        data_vencimento: o.data_vencimento as string,
      });
    }
    if (soma / 100 > TETO_VALOR)
      return falha(
        `O total da conta passa do limite de ${brl(TETO_VALOR)}. Confira os valores.`,
      );

    // soma × valor da conta (se o cliente informou um)
    if (b.valor_total != null && b.valor_total !== "") {
      const vt = centavosDe(b.valor_total, "Valor da conta");
      if (!vt.ok) return vt;
      if (vt.centavos !== soma)
        return falha(
          `A soma das parcelas (${brl(soma / 100)}) é diferente do valor da conta (${brl(vt.centavos / 100)}). Ajuste as parcelas ou o valor.`,
        );
    }

    let venc: string;
    if (b.data_vencimento != null && b.data_vencimento !== "") {
      if (!dataIsoValida(b.data_vencimento))
        return falha(
          "A data de vencimento é inválida. Use uma data real entre 2000 e 2100.",
        );
      venc = b.data_vencimento as string;
    } else {
      venc = parcelas.map((p) => p.data_vencimento).sort()[0]; // sem cabeçalho: a menor das parcelas
    }
    return {
      ok: true,
      dados: {
        ...comum,
        data_vencimento: venc,
        valorTotalCentavos: soma,
        parcelas,
        numeroParcelas: parcelas.length,
        intervaloDias: 30,
      },
    };
  }

  /* ——— parcelas geradas pelo servidor ——— */
  const vt = centavosDe(b.valor_total, "Valor da conta");
  if (!vt.ok) return vt;
  if (b.data_vencimento == null || b.data_vencimento === "")
    return falha("Informe a data de vencimento.");
  if (!dataIsoValida(b.data_vencimento))
    return falha(
      "A data de vencimento é inválida. Use uma data real entre 2000 e 2100.",
    );
  const venc = b.data_vencimento as string;
  if (venc < emissao)
    return falha("O vencimento não pode ser anterior à data de emissão.");
  const np =
    b.numero_parcelas == null || b.numero_parcelas === ""
      ? { ok: true as const, n: 1 }
      : inteiroEntre(b.numero_parcelas, 1, MAX_PARCELAS);
  if (!np.ok)
    return falha(
      `O número de parcelas deve ser um inteiro de 1 a ${MAX_PARCELAS}.`,
    );
  const iv =
    b.intervalo_dias == null || b.intervalo_dias === ""
      ? { ok: true as const, n: 30 }
      : inteiroEntre(b.intervalo_dias, 1, 365);
  if (!iv.ok)
    return falha(
      "O intervalo entre parcelas deve ser um inteiro de 1 a 365 dias.",
    );
  return {
    ok: true,
    dados: {
      ...comum,
      data_vencimento: venc,
      valorTotalCentavos: vt.centavos,
      parcelas: null,
      numeroParcelas: np.n,
      intervaloDias: iv.n,
    },
  };
}

/* ————————————————— cadastros existentes e ativos ————————————————— */

type Consulta = (
  sql: string,
  params: unknown[],
) => Promise<{ rows: { ativo: boolean | null }[] }>;

/**
 * Favorecido, plano de contas e centro de custo escolhidos têm que EXISTIR e estar ATIVOS neste tenant
 * (`ativo` nulo conta como ativo, como no resto do módulo). A FK do banco só pega "não existe", e só no INSERT,
 * como erro 500 em inglês; inativo passava calado. Devolve a mensagem ou `null` se tudo certo.
 */
export async function checarCadastros(
  consulta: Consulta,
  campoFav: "id_fornecedor" | "id_cliente",
  d: Pick<
    ContaValidada,
    "id_favorecido" | "id_plano_contas" | "id_centro_custo"
  >,
): Promise<string | null> {
  const itens: [number | null, string, string, string][] = [
    [
      d.id_favorecido,
      campoFav === "id_fornecedor" ? "fin_fornecedores" : "fin_clientes",
      campoFav === "id_fornecedor" ? "O fornecedor" : "O cliente",
      campoFav === "id_fornecedor" ? "fornecedor" : "cliente",
    ],
    [
      d.id_plano_contas,
      "fin_plano_contas",
      "O plano de contas",
      "plano de contas",
    ],
    [
      d.id_centro_custo,
      "fin_centro_custo",
      "O centro de custo",
      "centro de custo",
    ],
  ];
  for (const [id, tabela, rotulo, curto] of itens) {
    if (id == null) continue;
    const r = await consulta(`SELECT ativo FROM ${tabela} WHERE id = $1`, [id]);
    if (!r.rows.length)
      return `${rotulo} escolhido não existe mais. Atualize a lista e escolha de novo (${curto}).`;
    if (r.rows[0].ativo === false)
      return `${rotulo} escolhido está inativo. Escolha outro ou reative o cadastro.`;
  }
  return null;
}

/* ————————————————— baixa: o mesmo tipo de brecha, só o trivial ————————————————— */

/**
 * Validação MÍNIMA da baixa (pagamento/recebimento): data real e juros/desconto numéricos, finitos e ≥ 0.
 * (valor > 0 já era validado no handler.) NÃO muda nenhuma regra de baixa/estorno/saldo.
 */
export function validarBaixaBasico(
  data: unknown,
  rotuloData: string,
  juros: unknown,
  desconto: unknown,
): string | null {
  if (!dataIsoValida(data))
    return `${rotuloData} é inválida. Use uma data real entre 2000 e 2100.`;
  for (const [v, rot] of [
    [juros, "Os juros"],
    [desconto, "O desconto"],
  ] as const) {
    if (v == null || v === "") continue;
    const n =
      typeof v === "number"
        ? v
        : typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim())
          ? Number(v)
          : NaN;
    if (!Number.isFinite(n) || n < 0)
      return `${rot} deve ser um número maior ou igual a zero.`;
    if (n > TETO_VALOR)
      return `${rot} passa do limite de ${brl(TETO_VALOR)}. Confira a vírgula.`;
  }
  return null;
}
