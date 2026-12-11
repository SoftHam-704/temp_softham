import { Request, Response } from "express";
import { db } from "../../shared/db";
import { carteiraClienteClause } from "../../shared/carteira";
import { buildIndustryScope } from "../../shared/orderScope";

/**
 * GET /agenda/aniversariantes-periodo?data_inicial=AAAA-MM-DD&data_final=AAAA-MM-DD — Raspa R1 (30/11/2026).
 *
 * Porte do V1 (`RepOne/backend/src/modules/agenda/agenda.controller.ts:305`, o modal «Aniversariantes por período» da
 * home, com Excel): contatos de CLIENTE (`cli_aniv`, dia/mês) e de INDÚSTRIA (`contato_for.con_dtnasc`) cujo dia/mês
 * cai no período; período que vira o ano (20/12 a 10/02) funciona; o mesmo contato repetido nas lojas de uma REDE
 * aparece uma vez (a regra de dedup do V1).
 *
 * Ajustes do Rito (estranheza do V1 não entra sem ajuste):
 *  1. O V1 filtrava a carteira só num tenant, por `if (req.schema === 'borcatorep')`. Aqui vale a regra da CASA para
 *     todos: `carteiraClienteClause` (operador restrito vê os contatos dos clientes DELE; sem vínculo = nenhum) e o
 *     escopo de indústria (`buildIndustryScope`) nos contatos de indústria — o V1 mostrava contato de qualquer
 *     indústria a qualquer um.
 *  2. Indústria INATIVA sai (filtro de ativos nas análises de "agir agora"); o V1 listava contato de indústria inativa.
 *  3. Período de um ano ou mais = o ano inteiro. No V1, 01/01/2026 a 01/06/2027 virava «janeiro a junho».
 *  4. Datas inválidas ou fim antes do início = 400 com frase (o V1 só checava o formato).
 *  5. Erro de banco = 500 honesto. O V1 engolia (`.catch → []`) e a tela dizia «ninguém faz aniversário».
 *  6. Traz telefone e e-mail do contato: é para o REP ligar ou mandar a mensagem (dado que já está na linha).
 */

export interface Aniversariante {
  origem: "cliente" | "industria";
  nome: string;
  empresa: string;
  rede: string;
  dia: number;
  mes: number;
  /** DD/MM — o mesmo texto que o V1 punha na coluna Data */
  data_aniv: string;
  funcao: string;
  telefone: string;
  email: string;
  /** cli_codigo (cliente) ou for_codigo (indústria) */
  codigo: number | null;
}

const RE_DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "AAAA-MM-DD" válido → Date UTC; senão `null` (31/02 não passa). */
export function dataDoPeriodo(s: unknown): Date | null {
  const m = RE_DATA.exec(String(s ?? "").trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])
    ? d
    : null;
}

/** Faixa de MMDD do período. `todos` = período de 365 dias ou mais (o ano inteiro cabe). */
export function faixaMmdd(
  ini: Date,
  fim: Date,
): { inicio: number; fim: number; todos: boolean } {
  const dias = Math.round((fim.getTime() - ini.getTime()) / 86_400_000);
  return {
    inicio: (ini.getUTCMonth() + 1) * 100 + ini.getUTCDate(),
    fim: (fim.getUTCMonth() + 1) * 100 + fim.getUTCDate(),
    todos: dias >= 365,
  };
}

/** Ordem do V1 (mês, dia, nome) a partir do INÍCIO do período quando ele vira o ano; dedup por origem+nome+rede/empresa. */
export function consolidarAniversariantes(
  linhas: Aniversariante[],
  inicioMmdd = 101,
): Aniversariante[] {
  const pos = (a: Aniversariante) => {
    const mmdd = a.mes * 100 + a.dia;
    return mmdd >= inicioMmdd ? mmdd : mmdd + 1300; // depois do 31/12 vem o 01/01
  };
  const visto = new Set<string>();
  return [...linhas]
    .sort((a, b) => pos(a) - pos(b) || a.nome.localeCompare(b.nome, "pt-BR"))
    .filter((a) => {
      const chave = `${a.origem}|${a.nome.trim().toUpperCase()}|${(a.rede || a.empresa).trim().toUpperCase()}`;
      if (visto.has(chave)) return false;
      visto.add(chave);
      return true;
    });
}

/** Condição SQL do MMDD no período (`$i`/`$f` = início/fim; vira o ano quando início > fim). */
const NO_PERIODO = (mmdd: string, i: number, f: number) =>
  `(CASE WHEN $${i}::int <= $${f}::int THEN ${mmdd} BETWEEN $${i}::int AND $${f}::int
         ELSE ${mmdd} >= $${i}::int OR ${mmdd} <= $${f}::int END)`;

export async function aniversariantesPeriodoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const ini = dataDoPeriodo(req.query.data_inicial);
  const fim = dataDoPeriodo(req.query.data_final);
  if (!ini || !fim) {
    res.status(400).json({
      success: false,
      message: "Informe a data inicial e a data final (AAAA-MM-DD).",
    });
    return;
  }
  if (fim.getTime() < ini.getTime()) {
    res
      .status(400)
      .json({ success: false, message: "A data final vem antes da inicial." });
    return;
  }
  const faixa = faixaMmdd(ini, fim);
  try {
    /* Clientes: contato de cliente ATIVO, na carteira de quem pergunta. */
    /* ano inteiro = sem filtro de faixa e SEM os binds dela (o oráculo pegou: binds a mais = erro do Postgres) */
    const faixaParams = (): unknown[] =>
      faixa.todos ? [] : [faixa.inicio, faixa.fim];
    const pCli: unknown[] = faixaParams();
    const mmddCli = "(ca.ani_mes::int * 100 + ca.ani_diaaniv::int)";
    const carteira = await carteiraClienteClause(req, pCli, "c.cli_vendedor");
    const cli = await db(req).query(
      `SELECT ca.ani_nome AS nome, COALESCE(c.cli_nomred, c.cli_nome, '') AS empresa,
              COALESCE(c.cli_redeloja, '') AS rede, ca.ani_diaaniv::int AS dia, ca.ani_mes::int AS mes,
              COALESCE(ca.ani_funcao, '') AS funcao, COALESCE(ca.ani_fone, '') AS telefone,
              COALESCE(ca.ani_email, '') AS email, c.cli_codigo AS codigo
         FROM cli_aniv ca
         JOIN clientes c ON c.cli_codigo = ca.ani_cliente AND c.cli_tipopes = 'A'
        WHERE ca.ani_diaaniv BETWEEN 1 AND 31 AND ca.ani_mes BETWEEN 1 AND 12
          AND COALESCE(TRIM(ca.ani_nome), '') <> ''
          ${faixa.todos ? "" : `AND ${NO_PERIODO(mmddCli, 1, 2)}`}${carteira}`,
      pCli,
    );

    /* Indústrias: contato de indústria ATIVA, dentro do escopo de indústria de quem pergunta. */
    const pInd: unknown[] = faixaParams();
    const mmddInd =
      "(EXTRACT(MONTH FROM cf.con_dtnasc)::int * 100 + EXTRACT(DAY FROM cf.con_dtnasc)::int)";
    const escopo = await buildIndustryScope(req, "f.for_codigo", pInd);
    const ind = await db(req).query(
      `SELECT cf.con_nome AS nome, COALESCE(f.for_nomered, '') AS empresa, '' AS rede,
              EXTRACT(DAY FROM cf.con_dtnasc)::int AS dia, EXTRACT(MONTH FROM cf.con_dtnasc)::int AS mes,
              COALESCE(cf.con_cargo, '') AS funcao,
              COALESCE(NULLIF(cf.con_celular, ''), cf.con_telefone, '') AS telefone,
              COALESCE(cf.con_email, '') AS email, f.for_codigo AS codigo
         FROM contato_for cf
         JOIN fornecedores f ON f.for_codigo = cf.con_fornec AND COALESCE(f.for_tipo2, 'A') <> 'I'
        WHERE cf.con_dtnasc IS NOT NULL AND COALESCE(TRIM(cf.con_nome), '') <> ''
          ${faixa.todos ? "" : `AND ${NO_PERIODO(mmddInd, 1, 2)}`}${escopo.clause}`,
      escopo.params,
    );

    const linhas: Aniversariante[] = [
      ...cli.rows.map((r) => linha(r, "cliente")),
      ...ind.rows.map((r) => linha(r, "industria")),
    ];
    const data = consolidarAniversariantes(
      linhas,
      faixa.todos ? 101 : faixa.inicio,
    );
    res.json({ success: true, data, total: data.length });
  } catch (error: any) {
    console.error("❌ [AGENDA] aniversariantes-periodo:", error.message);
    res.status(500).json({
      success: false,
      message: "Não foi possível ler os aniversariantes agora.",
    });
  }
}

function linha(
  r: Record<string, unknown>,
  origem: Aniversariante["origem"],
): Aniversariante {
  const dia = Number(r.dia);
  const mes = Number(r.mes);
  return {
    origem,
    nome: String(r.nome ?? "").trim(),
    empresa: String(r.empresa ?? "").trim(),
    rede: String(r.rede ?? "").trim(),
    dia,
    mes,
    data_aniv: `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}`,
    funcao: String(r.funcao ?? "").trim(),
    telefone: String(r.telefone ?? "").trim(),
    email: String(r.email ?? "").trim(),
    codigo: r.codigo == null ? null : Number(r.codigo),
  };
}
