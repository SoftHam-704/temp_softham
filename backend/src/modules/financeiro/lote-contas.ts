/**
 * LANÇAMENTO DE VÁRIAS CONTAS DISTINTAS DE UMA VEZ (FIN item 3, 03/11/2026) — funcionalidade NOVA do V2.
 *
 * O V1 só tinha "uma conta × N parcelas" (o Lançamento em Lote atual). Aqui cada linha vira UMA conta com 1 parcela,
 * a partir de uma planilha colada ou de um CSV. Sem regra herdada: as decisões abaixo são conservadoras e estão
 * marcadas "a validar pelo Hamilton" no relatório (FIN-item3.md).
 *
 * Regras:
 *  - Cada linha passa pelas MESMAS regras da criação individual: monta o corpo de uma conta de 1 parcela explícita
 *    e chama `validarNovaConta` + checagem de cadastros existentes e ativos (aqui em lote: uma consulta por tabela).
 *  - TUDO OU NADA: qualquer linha com erro = nada é gravado; gravação em UMA transação (rollback total em falha).
 *  - DUPLICATA = AVISO, nunca bloqueio: mesma chave (favorecido + documento + valor + vencimento) de uma conta que já
 *    existe (não cancelada) OU de outra linha anterior do mesmo lote. A tela mostra o aviso e deixa excluir a linha.
 *  - Limite de linhas: MAX_LINHAS_LOTE.
 *  - `simular` = dry-run: devolve o resultado por linha SEM gravar.
 */
import {
  centavosDe,
  validarNovaConta,
  type ContaValidada,
} from "./validar-conta";

/** Limite de linhas por lote (decisão conservadora: 500 contas = ~1000 INSERT numa transação curta). */
export const MAX_LINHAS_LOTE = 500;

export type TipoFin = "pagar" | "receber";

export type Aviso =
  | { tipo: "duplicata_existente"; conta_id: number; mensagem: string }
  | { tipo: "duplicata_lote"; linha_ref: number; mensagem: string };

export type LinhaAnalisada = {
  /** posição na lista enviada, começando em 1 */
  linha: number;
  ok: boolean;
  /** primeira mensagem de erro (português simples) ou null */
  erro: string | null;
  avisos: Aviso[];
  /** dados normalizados (só quando ok) */
  dados: ContaValidada | null;
};

type Consulta = (
  sql: string,
  params: unknown[],
) => Promise<{ rows: Record<string, any>[] }>;

const CFG = {
  pagar: {
    contas: "fin_contas_pagar",
    parcelas: "fin_parcelas_pagar",
    fk: "id_conta_pagar",
    fav: "id_fornecedor",
    favTabela: "fin_fornecedores",
    favRotulo: "O fornecedor",
    favCurto: "fornecedor",
  },
  receber: {
    contas: "fin_contas_receber",
    parcelas: "fin_parcelas_receber",
    fk: "id_conta_receber",
    fav: "id_cliente",
    favTabela: "fin_clientes",
    favRotulo: "O cliente",
    favCurto: "cliente",
  },
} as const;

export const campoFavorecido = (tipo: TipoFin) => CFG[tipo].fav;

/** Documento normalizado para comparar duplicata: sem espaços nas pontas, minúsculo; vazio = vazio. */
const docNorm = (v: unknown) =>
  typeof v === "string" ? v.trim().toLowerCase() : "";

export const chaveDuplicata = (
  fav: number | null,
  doc: unknown,
  centavos: number,
  venc: string,
) => `${fav ?? 0}|${docNorm(doc)}|${centavos}|${venc}`;

/** Corpo de uma conta de 1 parcela explícita — o mesmo formato que o Lançamento em Lote do V2 manda. */
function corpoDaLinha(
  l: Record<string, unknown>,
  tipo: TipoFin,
): Record<string, unknown> {
  const valorOk = centavosDe(l.valor, "Valor");
  return {
    descricao: l.descricao,
    [CFG[tipo].fav]: l.id_favorecido,
    numero_documento: l.numero_documento,
    observacoes: l.observacoes,
    data_emissao: l.data_emissao,
    data_vencimento: l.data_vencimento,
    id_plano_contas: l.id_plano_contas,
    id_centro_custo: l.id_centro_custo,
    // sem `valor_total`: vale a soma da única parcela. A parcela leva o `valor` cru: se for inválido,
    // a mensagem sai da própria validação ("Parcela 1: ..."), trocada abaixo para "Valor: ...".
    parcelas: [
      {
        numero_parcela: 1,
        valor: valorOk.ok ? valorOk.centavos / 100 : l.valor,
        data_vencimento: l.data_vencimento,
      },
    ],
  };
}

/** A mensagem da parcela vira mensagem da linha: "Parcela 1: o valor deve ser…" → "Valor: o valor deve ser…". */
const msgLinha = (m: string) =>
  m
    .replace(
      /^Parcela 1: o vencimento é inválido\./,
      "O vencimento é inválido.",
    )
    .replace(/^Parcela 1: /, "Valor: ");

/**
 * Valida cada linha com as regras do servidor, confere cadastros (existentes e ativos) e marca duplicatas.
 * Não grava nada. `linhas` já tem o tamanho conferido pelo chamador.
 */
export async function analisarLote(
  consulta: Consulta,
  tipo: TipoFin,
  linhas: unknown[],
): Promise<LinhaAnalisada[]> {
  const cfg = CFG[tipo];
  const out: LinhaAnalisada[] = linhas.map((raw, i) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      return {
        linha: i + 1,
        ok: false,
        erro: "Linha com dados inválidos.",
        avisos: [],
        dados: null,
      };
    const v = validarNovaConta(
      corpoDaLinha(raw as Record<string, unknown>, tipo),
      cfg.fav,
    );
    if (!v.ok)
      return {
        linha: i + 1,
        ok: false,
        erro: msgLinha(v.message),
        avisos: [],
        dados: null,
      };
    return { linha: i + 1, ok: true, erro: null, avisos: [], dados: v.dados };
  });

  // ——— cadastros existentes e ativos: UMA consulta por tabela (não uma por linha) ———
  const cadastros: [
    string,
    (d: ContaValidada) => number | null,
    string,
    string,
  ][] = [
    [cfg.favTabela, (d) => d.id_favorecido, cfg.favRotulo, cfg.favCurto],
    [
      "fin_plano_contas",
      (d) => d.id_plano_contas,
      "O plano de contas",
      "plano de contas",
    ],
    [
      "fin_centro_custo",
      (d) => d.id_centro_custo,
      "O centro de custo",
      "centro de custo",
    ],
  ];
  for (const [tabela, pega, rotulo, curto] of cadastros) {
    const ids = [
      ...new Set(
        out.filter((l) => l.ok).map((l) => pega(l.dados as ContaValidada)),
      ),
    ].filter((x): x is number => x != null);
    if (!ids.length) continue;
    const r = await consulta(
      `SELECT id, ativo FROM ${tabela} WHERE id = ANY($1::int[])`,
      [ids],
    );
    const achados = new Map<number, boolean | null>(
      r.rows.map((x) => [Number(x.id), x.ativo as boolean | null]),
    );
    for (const l of out) {
      if (!l.ok) continue;
      const id = pega(l.dados as ContaValidada);
      if (id == null) continue;
      if (!achados.has(id)) {
        l.ok = false;
        l.erro = `${rotulo} escolhido não existe mais. Atualize a lista e escolha de novo (${curto}).`;
      } else if (achados.get(id) === false) {
        l.ok = false;
        l.erro = `${rotulo} escolhido está inativo. Escolha outro ou reative o cadastro.`;
      }
    }
  }

  // ——— duplicatas ———
  const validas = out.filter((l) => l.ok);
  // (1) dentro do próprio lote: a 2ª em diante aponta para a 1ª
  const primeira = new Map<string, number>();
  for (const l of validas) {
    const d = l.dados as ContaValidada;
    const p = (d.parcelas as NonNullable<ContaValidada["parcelas"]>)[0];
    const k = chaveDuplicata(
      d.id_favorecido,
      d.numero_documento,
      p.centavos,
      p.data_vencimento,
    );
    const ref = primeira.get(k);
    if (ref == null) primeira.set(k, l.linha);
    else
      l.avisos.push({
        tipo: "duplicata_lote",
        linha_ref: ref,
        mensagem: `Repete a linha ${ref} (mesmo favorecido, documento, valor e vencimento).`,
      });
  }
  // (2) contra contas que já existem (não canceladas): só com favorecido informado
  const favs = [
    ...new Set(validas.map((l) => (l.dados as ContaValidada).id_favorecido)),
  ].filter((x): x is number => x != null);
  if (favs.length) {
    const vencs = [
      ...new Set(
        validas.map(
          (l) =>
            (l.dados as ContaValidada).parcelas![0].data_vencimento as string,
        ),
      ),
    ];
    const r = await consulta(
      `SELECT c.id, c.${cfg.fav} AS fav, COALESCE(c.numero_documento, '') AS doc,
              p.valor, to_char(p.data_vencimento, 'YYYY-MM-DD') AS venc
         FROM ${cfg.contas} c
         JOIN ${cfg.parcelas} p ON p.${cfg.fk} = c.id
        WHERE c.${cfg.fav} = ANY($1::int[])
          AND p.data_vencimento = ANY($2::date[])
          AND c.status IS DISTINCT FROM 'CANCELADO'`,
      [favs, vencs],
    );
    const existentes = new Map<string, number>();
    for (const x of r.rows)
      existentes.set(
        chaveDuplicata(
          Number(x.fav),
          x.doc,
          Math.round(Number(x.valor) * 100),
          String(x.venc),
        ),
        Number(x.id),
      );
    for (const l of validas) {
      const d = l.dados as ContaValidada;
      if (d.id_favorecido == null) continue;
      const p = (d.parcelas as NonNullable<ContaValidada["parcelas"]>)[0];
      const id = existentes.get(
        chaveDuplicata(
          d.id_favorecido,
          d.numero_documento,
          p.centavos,
          p.data_vencimento,
        ),
      );
      if (id != null)
        l.avisos.push({
          tipo: "duplicata_existente",
          conta_id: id,
          mensagem: `Já existe uma conta igual (nº ${id}) com o mesmo favorecido, documento, valor e vencimento.`,
        });
    }
  }
  return out;
}

export function resumoDoLote(linhas: LinhaAnalisada[]) {
  const comErro = linhas.filter((l) => !l.ok).length;
  const totalCentavos = linhas.reduce(
    (s, l) => s + (l.dados ? l.dados.valorTotalCentavos : 0),
    0,
  );
  return {
    total_linhas: linhas.length,
    linhas_com_erro: comErro,
    linhas_com_aviso: linhas.filter((l) => l.avisos.length > 0).length,
    total_centavos: totalCentavos,
    /** só se todas as linhas estão válidas */
    pode_gravar: linhas.length > 0 && comErro === 0,
  };
}

/**
 * Grava TODAS as linhas na transação que o chamador abriu (uma conta + uma parcela por linha).
 * O SQL é o mesmo da criação individual de 1 parcela explícita. Qualquer exceção sobe e o chamador faz rollback.
 */
export async function gravarLinhas(
  client: { query: Consulta },
  tipo: TipoFin,
  linhas: LinhaAnalisada[],
  criadoPor: number | null,
): Promise<number[]> {
  const cfg = CFG[tipo];
  const ids: number[] = [];
  for (const l of linhas) {
    const d = l.dados as ContaValidada;
    const r = await client.query(
      `INSERT INTO ${cfg.contas} (descricao,${cfg.fav},numero_documento,valor_total,data_emissao,data_vencimento,observacoes,id_plano_contas,id_centro_custo,criado_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        d.descricao,
        d.id_favorecido,
        d.numero_documento,
        d.valorTotalCentavos / 100,
        d.data_emissao,
        d.data_vencimento,
        d.observacoes,
        d.id_plano_contas,
        d.id_centro_custo,
        criadoPor,
      ],
    );
    const contaId = r.rows[0].id as number;
    const p = (d.parcelas as NonNullable<ContaValidada["parcelas"]>)[0];
    await client.query(
      `INSERT INTO ${cfg.parcelas} (${cfg.fk},numero_parcela,valor,data_vencimento) VALUES ($1,$2,$3,$4)`,
      [contaId, p.numero_parcela, p.centavos / 100, p.data_vencimento],
    );
    ids.push(contaId);
  }
  return ids;
}
