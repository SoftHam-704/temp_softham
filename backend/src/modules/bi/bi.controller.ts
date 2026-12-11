import {
  pedidoTemItensSQL,
  ultimaDataDeVendaSQL,
} from "../../shared/pedidoComItens";
import { Request, Response } from "express";
import { query } from "../../config/db";
import {
  carteiraClienteClause,
  escopoDeTela,
  pedidoAutoriaClause,
} from "../../shared/carteira";
import {
  excluiInativoSQL,
  clienteAtivoSQL,
  industriaAtivaSQL,
} from "../../shared/clienteAtivo";
import { mesesFechadosDoAno } from "../../shared/mesesFechados";
import { podeVerMeta } from "../../shared/meta";
import { narrarSinais } from "./iris-llm";
import { lembrar } from "./painel/comum";
import {
  corridaDoAno,
  corridaDoMes,
} from "./home.derivados";
import { derivadosDoRadar } from "./radarVendas.derivados";
import {
  DIAS_PARA_INATIVO,
  MESES_DA_BASE_DA_CARTEIRA,
} from "./motor/descobertas/pisos";

/**
 * Radar de Vendas — Estação 04 da Fábrica de BI (bi-designer), lado backend. Fila de
 * pares (cliente, indústria-que-ele-largou) ordenada por SCORE (R$ em jogo). Fórmula
 * VALIDADA pela Estação 03 (bi-analista) em
 * corpus/referencia/bi-projetos/radar-de-vendas-analise.md §1.5 (a query canônica do
 * SCORE, provada contra o dado real: 49 pares, topo Otacilio/MOBENSANI ~R$97,6k) — não
 * reinventar aqui; qualquer ajuste de negócio volta pra Estação 03.
 *
 * Fato canônico `vendas` (bi-faxineiro, radar-de-vendas-faxina.md §3, ainda uma
 * view lógica — CTE de leitura, nenhuma migration rodou):
 *   - junção pedido↔item pela chave COMPOSTA (ite_pedido,ite_industria)=(ped_pedido,ped_industria);
 *   - valor = SUM(ite_totliquido) (itens líquidos — 5,4% maior que o cabeçalho, decisão de Hamilton);
 *   - só ped_situacao IN ('P','F') (cancelado/devolução fora);
 *   - grão/recência via ped_data (ite_data e ped_datafat são lixo no clone — faxina §Achado 4).
 */

// Limiares de elegibilidade — defaults validados na faxina/análise (49 pares no lab).
// Constantes nomeadas pra ficarem configuráveis quando o tenant precisar de outra régua.
const CLIENTE_ATIVO_DIAS = 90; // cliente ainda compra em algum lugar (MAX(ped_data) do cliente)
const MARCA_LARGADA_DIAS = 120; // mas parou ESTA indústria há mais que isso
const CAP_CICLOS = 3; // teto de ciclos pulados — evita o artefato de compra-em-rajada
// (freq_dias baixo por campanha/carga única infla ciclos; ver
// análise §1.3/§3 — ex. APAIL×ZUPAN: 8 ciclos brutos → cap 3)

// ── Home do Portal (Portal Executivo) — os "vitais" do gestor/REP no mês corrente ──
//
// Missão 2026-07-06 (backend V2-nativo, /bi/home/*). Mesmo fato canônico `vendas`
// (radar-de-vendas-faxina.md §3): junção pedido↔item pela chave COMPOSTA, valor =
// SUM(ite_totliquido), só ped_situacao IN ('P','F'), grão/recência via ped_data.
//
// COMPARATIVO — YOY (mesmo mês do ano anterior), não mês-a-mês. Segue o padrão que a
// planta do BI do gestor recomienda como default («Período/comparativo padrão»,
// bi-gestor.md) e evita comparar mês cheio × mês parcial (MoM sempre penaliza o mês
// corrente incompleto). Delta null quando não há base de comparação (divisor 0) —
// número ausente, nunca 0%/∞ fingido de honesto.
const DELTA_EXTREMO_ABS = 999; // acima disso o delta vira ruído (mesma régua do V1/planta: corta >999%)

function calcDeltaPct(atual: number, anterior: number): number | null {
  if (!anterior) return null; // sem base de comparação — honesto, não 0/∞
  const delta = ((atual - anterior) / anterior) * 100;
  if (!Number.isFinite(delta) || Math.abs(delta) > DELTA_EXTREMO_ABS)
    return null;
  return Math.round(delta * 10) / 10;
}

// Coluna met_<mes> de `ind_metas` (ind_metas: PK (met_ano, met_industria), SEM coluna de
// vendedor — é meta OFICIAL por INDÚSTRIA/mês, não por REP; ver decisão no relatório).
const MET_COL_POR_MES = [
  "met_jan",
  "met_fev",
  "met_mar",
  "met_abr",
  "met_mai",
  "met_jun",
  "met_jul",
  "met_ago",
  "met_set",
  "met_out",
  "met_nov",
  "met_dez",
] as const;

export interface MetaDaCasa {
  /** Meta das indústrias ATIVAS que têm meta no ano, nos meses do período. */
  alvo: number;
  /** Venda P/F dessas mesmas indústrias, nos mesmos meses. */
  realizado: number;
  /** Venda do período FORA da meta (indústria sem meta no ano ou inativa): fica à parte, não entra no %. */
  foraDaMeta: number;
}

/**
 * UMA definição de meta para a home (F5 P-3), a mesma do BI/aba Metas: só indústrias ATIVAS com meta cadastrada no
 * ano entram, no alvo E no realizado; o vendido fora delas fica à parte. Mês = o mês inteiro. Ano = só os meses
 * FECHADOS até o "dados até" (não divide jan–out pela meta dos 12 meses). Devolve `null` sem meses a medir.
 */
export async function metaDaCasa(
  periodo: PeriodoResolvido,
  dadosAte: string | null,
): Promise<MetaDaCasa | null> {
  let colunas: string[];
  let iniReal: string;
  let fimRealExcl: string;
  if (periodo.tipo === "mes") {
    colunas = [MET_COL_POR_MES[periodo.mes! - 1]];
    iniReal = periodo.ini;
    fimRealExcl = periodo.fimExcl;
  } else {
    const n = mesesFechadosDoAno(periodo.ano, dadosAte);
    if (n === 0) return null;
    colunas = MET_COL_POR_MES.slice(0, n) as unknown as string[];
    iniReal = periodo.ini;
    fimRealExcl = n === 12 ? periodo.fimExcl : iniMes(periodo.ano, n + 1);
  }
  const soma = colunas.map((c) => `COALESCE(m.${c}, 0)`).join(" + ");
  const r = await query<{
    alvo: string | null;
    realizado: string | null;
    fora: string | null;
  }>(
    `
    WITH ativas AS (
      SELECT m.met_industria ind, (${soma}) meta
        FROM ind_metas m
        JOIN fornecedores f ON f.for_codigo = m.met_industria AND ${industriaAtivaSQL("f")}
       WHERE m.met_ano = $1
    ),
    venda AS (
      SELECT (a.ind IS NOT NULL) AS na_meta, i.ite_totliquido val
        FROM pedidos p
        JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
        LEFT JOIN ativas a ON a.ind = p.ped_industria
       WHERE p.ped_situacao IN ('P','F') AND p.ped_data >= $2::date AND p.ped_data < $3::date
    )
    SELECT (SELECT SUM(meta) FROM ativas)::numeric AS alvo,
           COALESCE(SUM(val) FILTER (WHERE na_meta), 0)::numeric AS realizado,
           COALESCE(SUM(val) FILTER (WHERE NOT na_meta), 0)::numeric AS fora
      FROM venda
  `,
    [periodo.ano, iniReal, fimRealExcl],
  );
  const row = r.rows[0];
  if (!row || row.alvo == null) return null;
  return {
    alvo: Number(row.alvo),
    realizado: Number(row.realizado ?? 0),
    foraDaMeta: Number(row.fora ?? 0),
  };
}

interface MesReferencia {
  ano: number;
  mes: number;
  ini: string;
  fimExcl: string; // faixa do mês de referência [ini, fimExcl)
  iniAnoAnt: string;
  fimAnoAntExcl: string; // mesma faixa, ano anterior (comparativo YOY)
}

/**
 * Mês de referência do Portal Home — TENANT-WIDE (não por escopo de vendedor) e o
 * MESMO pros 3 endpoints `/bi/home/*`. Ajuste 2026-07-06 (Fable): antes cada handler
 * ancorava em MAX(ped_data) do seu PRÓPRIO escopo — master e REP podiam responder
 * meses DIFERENTES (ex.: a empresa tinha 2 pedidos residuais em junho, mas o REP só
 * tinha até maio), e pior: quando o mês do MAX era PARCIAL (o clone-lab congela em
 * 2026-06-17, junho pela metade), "vendas do mês" saía ridículo (R$435,98, delta -100%).
 *
 * Regra ("último mês calendário COMPLETO", tenant-wide, sem filtro de vendedor):
 *   1. Acha MAX(ped_data) de TODO o fato P/F (não escopado).
 *   2. Se essa data é o ÚLTIMO DIA do mês dela → o mês está cheio, usa ele.
 *   3. Senão (snapshot cortou no meio) → usa o mês ANTERIOR (garantidamente cheio).
 * No lab (max=2026-06-17, não é fim de junho) isso cai em **maio/2026**.
 *
 * ⚠️ EM PRODUÇÃO VIVA isso NÃO é a regra certa pra "mês corrente": com dado fluindo
 * todo dia, MAX(ped_data) É hoje, e hoje só é "fim de mês" nos últimos dias do mês —
 * nos outros dias esta função empurraria sempre pro mês ANTERIOR, quando o produto
 * quer "mês corrente" (MTD, parcial mesmo). Esta função existe SÓ pra sobreviver ao
 * clone/lab congelado. Quando o V2 tiver dado vivo, trocar a chamada em cada handler
 * por `mesReferenciaAtual()` (linha abaixo, já pronta) — é a troca de UMA linha.
 */
async function resolveMesReferencia(): Promise<MesReferencia | null> {
  const r = await query<{
    ano: number;
    mes: number;
    ini: string;
    fim_excl: string;
    ini_ano_ant: string;
    fim_ano_ant_excl: string;
  }>(`
    WITH mx AS (
      SELECT ${ultimaDataDeVendaSQL("p.ped_situacao IN ('P','F') AND p.ped_data <= CURRENT_DATE")} AS d
    ),
    ref AS (
      SELECT CASE
        -- último dia do mês de d é igual a d → mês cheio, usa ele; senão, mês anterior.
        WHEN d = (date_trunc('month', d) + INTERVAL '1 month' - INTERVAL '1 day')::date
          THEN date_trunc('month', d)::date
        ELSE (date_trunc('month', d) - INTERVAL '1 month')::date
      END AS ini_mes
      FROM mx WHERE d IS NOT NULL
    )
    SELECT
      EXTRACT(YEAR FROM ini_mes)::int  AS ano,
      EXTRACT(MONTH FROM ini_mes)::int AS mes,
      ini_mes::text                                                       AS ini,
      (ini_mes + INTERVAL '1 month')::date::text                         AS fim_excl,
      (ini_mes - INTERVAL '1 year')::date::text                          AS ini_ano_ant,
      (ini_mes - INTERVAL '1 year' + INTERVAL '1 month')::date::text     AS fim_ano_ant_excl
    FROM ref
  `);
  const row = r.rows[0];
  if (!row) return null; // fato P/F tenant-wide vazio — nada a ancorar (tenant novo/zerado)
  return {
    ano: row.ano,
    mes: row.mes,
    ini: row.ini,
    fimExcl: row.fim_excl,
    iniAnoAnt: row.ini_ano_ant,
    fimAnoAntExcl: row.fim_ano_ant_excl,
  };
}

// Troca pronta pra produção viva (ver docstring acima): descomentar e usar no lugar de
// `resolveMesReferencia()` quando o V2 tiver dado fluindo em tempo real (mês corrente
// de verdade, MTD, mesmo que parcial). Fica async só pra manter a mesma assinatura.
/**
 * O MÊS CORRENTE — o default de verdade, ativado em 2026-08-28.
 *
 * Hamilton: "nosso app não abre o filtro de mes dentro do mes corrente, esta
 * fixo em julho". Estava: `resolveMesReferencia` (acima) só aceita mês CHEIO,
 * e o último pedido do lab é 28/08 — não é dia 31, então ela voltava para
 * julho. O próprio comentário dela já avisava que isso não sobreviveria a dado
 * vivo, e que a troca seria de uma linha. É esta.
 *
 * O V1 faz exatamente assim (`PortalHome.tsx:1125` — `new Date().getMonth()+1`
 * como estado inicial): mês do relógio, parcial mesmo. Como o V2 é a mesma
 * casa, adotar outra regra criaria duas verdades sobre "este mês".
 *
 * ⚠️ Datas montadas à MÃO, sem `toISOString()`: aquele converte para UTC, e às
 * 21h de Brasília o UTC já virou o dia seguinte — no dia 1º do mês isso jogaria
 * a janela para o mês errado inteiro. `getFullYear/getMonth` são locais.
 */
/** Tem venda na janela? Só decide entre o mês corrente e o fallback — por isso
 *  `LIMIT 1` em vez de contar: a resposta é sim/não, não quanto. */
async function mesTemVenda(ini: string, fimExcl: string): Promise<boolean> {
  const r = await query(
    `SELECT 1 FROM pedidos
      WHERE ped_situacao IN ('P','F')
        AND ped_data >= $1::date AND ped_data < $2::date
        AND ${pedidoTemItensSQL("pedidos")}
      LIMIT 1`,
    [ini, fimExcl],
  );
  return r.rows.length > 0;
}

async function mesReferenciaAtual(): Promise<MesReferencia> {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = hoje.getMonth() + 1; // getMonth é 0-based

  // "AAAA-MM-01" sem passar por Date/UTC. Mês 13 vira janeiro do ano seguinte.
  const primeiroDia = (a: number, m: number) =>
    `${m > 12 ? a + 1 : a}-${String(m > 12 ? 1 : m).padStart(2, "0")}-01`;

  return {
    ano,
    mes,
    ini: primeiroDia(ano, mes),
    fimExcl: primeiroDia(ano, mes + 1),
    iniAnoAnt: primeiroDia(ano - 1, mes),
    fimAnoAntExcl: primeiroDia(ano - 1, mes + 1),
  };
}

// ── Filtro de período (?ano=&mes=) — Portal Home, ajuste 2026-07-06 ──
//
// O portal vai ganhar um seletor de período (ano + mês, igual ao V1). Os 3 endpoints
// `/bi/home/*` continuam funcionando SEM parâmetros (default preexistente, intocado);
// quando `ano`/`mes` vêm na querystring, o período pedido passa a mandar em vez da
// âncora automática. Regras (contrato do coordenador):
//   - ano + mes (1..12)         → aquele mês específico.
//   - ano só (sem mes, ou mes=0/"todo") → o ANO INTEIRO.
//   - nada                       → default de sempre (resolveMesReferencia, acima).
const ANO_MIN = 2000;
const ANO_MAX = 2100;

const MES_NOME = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}
function iniMes(ano: number, mes: number): string {
  return `${ano}-${pad2(mes)}-01`;
}
function fimMesExcl(ano: number, mes: number): string {
  return mes === 12 ? `${ano + 1}-01-01` : `${ano}-${pad2(mes + 1)}-01`;
}
// Mês anterior a (ano,mes) — janeiro vira dezembro do ano ANTERIOR (mesma virada
// de `resolveMesReferencia`, aqui em JS puro pra reusar iniMes/fimMesExcl). Único
// consumidor: homeEvolucaoDiariaHandler (`mes_anterior`).
function mesAnterior(ano: number, mes: number): { ano: number; mes: number } {
  return mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
}
// Último dia calendário do mês (1-indexado) — `Date.UTC(ano, mes, 0)` usa o mês
// SEGUINTE (0-indexado, mesmo valor numérico de `mes`) com dia 0 = "véspera do dia 1
// do mês seguinte" = último dia do mês pedido. Sem drift de timezone (tudo em UTC).
function fimMesInclusive(ano: number, mes: number): string {
  return new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10);
}

// Dias corridos entre duas datas ISO ('YYYY-MM-DD'), ambas tratadas em UTC (sem
// drift de timezone, mesmo espírito de `fimMesInclusive`) — usado pela projeção de
// fechamento (run-rate) do /bi/home/desempenho (§ homeDesempenhoHandler, meta).
function daysBetweenUTC(iniISO: string, fimISO: string): number {
  const [ai, mi, di] = iniISO.split("-").map(Number);
  const [af, mf, df] = fimISO.split("-").map(Number);
  return Math.round(
    (Date.UTC(af, mf - 1, df) - Date.UTC(ai, mi - 1, di)) / 86_400_000,
  );
}

type PeriodoOverride =
  | { tipo: "ano"; ano: number; mes: null }
  | { tipo: "mes"; ano: number; mes: number };

interface PeriodoErro {
  ok: false;
  body: { code: string; message: string };
}

/**
 * Parse + validação PURA (sem banco) de `?ano=&mes=`. `null` (dentro de `override`)
 * significa "nenhum parâmetro pedido — usa o default de cada endpoint".
 */
function parsePeriodoParams(
  req: Request,
): { ok: true; override: PeriodoOverride | null } | PeriodoErro {
  const anoRaw = typeof req.query.ano === "string" ? req.query.ano : undefined;
  if (!anoRaw) return { ok: true, override: null };

  const ano = Number(anoRaw);
  if (!Number.isInteger(ano) || ano < ANO_MIN || ano > ANO_MAX) {
    return {
      ok: false,
      body: {
        code: "INVALID_PERIODO",
        message: `ano deve ser um inteiro entre ${ANO_MIN} e ${ANO_MAX}`,
      },
    };
  }

  const mesRaw = typeof req.query.mes === "string" ? req.query.mes : undefined;
  const semMes = !mesRaw || mesRaw === "0" || mesRaw.toLowerCase() === "todo";
  if (semMes) return { ok: true, override: { tipo: "ano", ano, mes: null } };

  const mes = Number(mesRaw);
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) {
    return {
      ok: false,
      body: {
        code: "INVALID_PERIODO",
        message:
          'mes deve ser um inteiro entre 1 e 12 (ou 0/"todo" pro ano inteiro)',
      },
    };
  }
  return { ok: true, override: { tipo: "mes", ano, mes } };
}

/**
 * `MAX(ped_data)` tenant-wide (sem escopo de vendedor) — o "dados até" da home. NUNCA passa de hoje:
 * um pedido com data futura deslocaria todas as réguas de recência (F5 P-7; o BI já limita assim).
 */
async function tenantMaxPedData(): Promise<string | null> {
  const r = await query<{ d: string | null }>(`
    SELECT (${ultimaDataDeVendaSQL("p.ped_situacao IN ('P','F') AND p.ped_data <= CURRENT_DATE")})::text AS d
  `);
  return r.rows[0]?.d ?? null;
}

export interface PeriodoResolvido {
  tipo: "mes" | "ano";
  ano: number;
  mes: number | null;
  ini: string;
  fimExcl: string; // janela de agregação [ini, fimExcl)
  iniAnoAnt: string;
  fimAnoAntExcl: string; // mesma janela, ano anterior (YOY)
  label: string;
  /** Quando o período é o mês CORRENTE (parcial), este é o dia até onde os dois
   *  lados da comparação foram truncados. `undefined` = período completo. É o
   *  que permite ao card CONFESSAR o recorte ("28 de 31 dias") em vez de
   *  apresentar um delta parcial como se fosse do mês fechado. */
  comparativoParcialAteDia?: number;
  /** Quando o período é o ANO corrente (parcial), o último dia (AAAA-MM-DD, inclusivo) até onde os dois lados
   *  foram comparados: jan–"dados até" contra jan–mesmo dia do ano anterior (F5 P-4). `undefined` = ano completo. */
  comparativoAte?: string;
}

/** Recorte pra resposta — só o que o front precisa pra rotular ("Vendas no mês/ano"). */
function periodoParaResposta(p: PeriodoResolvido | null) {
  return p
    ? {
        tipo: p.tipo,
        ano: p.ano,
        mes: p.mes,
        label: p.label,
        /* Vai para o front SEMPRE que houver truncamento: um delta de período
           parcial sem aviso é o proxy de volta, só que escondido. */
        parcial_ate_dia: p.comparativoParcialAteDia ?? null,
        /* Ano parcial: até que dia os dois anos foram comparados (AAAA-MM-DD). */
        comparativo_ate: p.comparativoAte ?? null,
        dias_no_mes:
          p.tipo === "mes" && p.mes !== null
            ? new Date(p.ano, p.mes, 0).getDate()
            : null,
      }
    : null;
}

/**
 * Só o RÓTULO do período (tipo/ano/mes/label) — sem `refDate`/janela de agregação.
 * Usado pela carteira, que tem sua própria lógica de recência (refDate calculado à
 * parte, ver homeCarteiraHandler) mas precisa do MESMO rótulo pro front mostrar o
 * período consistente em toda a tela do Portal Home — inclusive pro REP sem vínculo
 * (que não tem dado, mas ainda sabe "qual período foi pedido/está em vigor").
 */
async function periodoLabelOnly(override: PeriodoOverride | null): Promise<{
  tipo: "mes" | "ano";
  ano: number;
  mes: number | null;
  label: string;
} | null> {
  if (!override) {
    /* Mesma regra do `resolvePeriodo` — este aqui produz o RÓTULO exibido, e
       rótulo divergente é pior que os dois errados juntos: a tela diria
       "Julho/2026" sobre números de agosto. Os três pontos que decidem período
       (resolvePeriodo, homePeriodosHandler e este) andam juntos. */
    let mesRef: MesReferencia | null = await mesReferenciaAtual();
    if (!(await mesTemVenda(mesRef.ini, mesRef.fimExcl))) {
      mesRef = await resolveMesReferencia();
    }
    return mesRef
      ? {
          tipo: "mes",
          ano: mesRef.ano,
          mes: mesRef.mes,
          label: `${MES_NOME[mesRef.mes - 1]}/${mesRef.ano}`,
        }
      : null;
  }
  const { tipo, ano, mes } = override;
  return {
    tipo,
    ano,
    mes,
    label: tipo === "ano" ? `${ano} (ano todo)` : `${MES_NOME[mes - 1]}/${ano}`,
  };
}

/**
 * Resolve o período de agregação (usado por `desempenho` e `evolucao-vendas`): ou o
 * override explícito (`?ano=&mes=`) ou o default preexistente (último mês calendário
 * completo, tenant-wide — `resolveMesReferencia`). NÃO calcula `refDate` (isso é só
 * da carteira, que tem sua própria lógica de recência — ver homeCarteiraHandler).
 */
/* ============================================================================
   COMPARAÇÃO JUSTA — período parcial só se compara com período parcial igual.

   ── O erro que isto corrige (medido 2026-08-28, método DMAIC etapa M) ──────
   O mês corrente é PARCIAL: no dia 28, agosto tem 28 de 31 dias. Comparar essa
   janela com o mês inteiro do ano anterior é comparar 28 dias com 31 — o que o
   método chama de PROXY: a métrica não mede o que diz medir.

   Medido no lab, agosto/2026:
     ago/2026 (28 dias) vs ago/2025 CHEIO  →  +6,4%   (o que a tela mostrava)
     ago/2026 (28 dias) vs ago/2025 até 28 →  +8,7%   (a comparação justa)
   2,3 pontos de erro — e no sentido pior: SUBESTIMA o REP, mostra crescimento
   menor do que o real.

   No MoM o mesmo erro custa 31,4 pontos (-35,8% contra -4,4% reais) — é por
   isso que este arquivo já tinha trocado MoM por YoY. Mas trocar a base não
   consertou o recorte: YoY parcial×cheio continua sendo proxy, só que menos
   violento. Esta função conserta o recorte.

   ── Por que trunca pelo DIA e não pela proporção ──────────────────────────
   Regra de três sobre o mês cheio ("×31/28") assume venda uniforme, e venda
   não é uniforme: tem pico de fechamento, fim de semana, feriado. Truncar o
   comparativo no mesmo dia usa o dado que existe, sem modelar nada.
   ============================================================================ */
export function truncarComparativoAoMesmoDia(
  periodo: PeriodoResolvido,
  hoje: Date = new Date(),
  /** "Dados até" da base (AAAA-MM-DD, nunca depois de hoje): é o fim do ano parcial. Sem ele, vale hoje. */
  dadosAte: string | null = null,
): PeriodoResolvido {
  /* ANO (F5 P-4): o ano corrente também é parcial. Jan–"dados até" compara-se com jan–mesmo dia do ano
     anterior, como o BI e a IRIS já fazem (contra o ano anterior INTEIRO a home mostrava +53,0% onde o
     comparável é +94,6%). Ano passado e ano que acabou (dados até 31/12) passam intactos. */
  if (periodo.tipo === "ano") {
    const hojeIso = `${hoje.getFullYear()}-${pad2(hoje.getMonth() + 1)}-${pad2(hoje.getDate())}`;
    const ref = dadosAte && dadosAte < hojeIso ? dadosAte : hojeIso;
    const [ay, am, ad] = ref.split("-").map(Number) as [number, number, number];
    if (periodo.ano !== ay || (am === 12 && ad === 31)) return periodo;
    const anoAnt = periodo.ano - 1;
    const ultimoDiaAnoAnt = new Date(anoAnt, am, 0).getDate();
    const diaComp = Math.min(ad, ultimoDiaAnoAnt);
    const fimComp =
      diaComp >= ultimoDiaAnoAnt
        ? fimMesExcl(anoAnt, am)
        : `${anoAnt}-${pad2(am)}-${pad2(diaComp + 1)}`;
    return { ...periodo, fimAnoAntExcl: fimComp, comparativoAte: ref };
  }
  // Só o mês corrente é parcial. Mês passado já está completo.
  if (periodo.tipo !== "mes" || periodo.mes === null) return periodo;
  if (
    periodo.ano !== hoje.getFullYear() ||
    periodo.mes !== hoje.getMonth() + 1
  ) {
    return periodo;
  }

  /* `fimExcl` exclusivo = dia seguinte ao último dia com dado possível. Como a
     janela atual já termina em (hoje+1), o comparativo termina no mesmo dia do
     ano anterior — mesmo número de dias dos dois lados. */
  const dia = hoje.getDate();
  const anoAnt = periodo.ano - 1;
  const mm = String(periodo.mes).padStart(2, "0");

  /* O ano anterior pode ter MENOS dias neste mês (29/02 → 28/02). `Date` com
     dia 30 em fevereiro rola para março e alargaria a janela — por isso o
     limite é o último dia real daquele mês. */
  const ultimoDiaAnoAnt = new Date(anoAnt, periodo.mes, 0).getDate();
  const diaComp = Math.min(dia, ultimoDiaAnoAnt);
  const fimComp =
    diaComp >= ultimoDiaAnoAnt
      ? periodo.fimAnoAntExcl // mês inteiro: mantém o fim original
      : `${anoAnt}-${mm}-${String(diaComp + 1).padStart(2, "0")}`;

  return { ...periodo, fimAnoAntExcl: fimComp, comparativoParcialAteDia: dia };
}

async function resolvePeriodo(
  req: Request,
): Promise<{ ok: true; periodo: PeriodoResolvido | null } | PeriodoErro> {
  const parsed = parsePeriodoParams(req);
  if (!parsed.ok) return parsed;

  if (!parsed.override) {
    /* Sem ?ano=/?mes= → MÊS CORRENTE (o mesmo default do V1). Antes era
       `resolveMesReferencia()` ("último mês CHEIO"), que prendia a tela em
       julho porque o último pedido é dia 28 — Hamilton, 2026-08-28.

       O fallback continua existindo para o caso do mês corrente estar vazio:
       tenant novo (ou o dia 1º de manhã) não pode abrir uma tela zerada quando
       há dado no mês anterior. Ou seja: mês corrente manda, e a âncora antiga
       vira rede de segurança em vez de regra. */
    let mesRef: MesReferencia | null = await mesReferenciaAtual();
    const temFato = await mesTemVenda(mesRef.ini, mesRef.fimExcl);
    if (!temFato) mesRef = await resolveMesReferencia();
    if (!mesRef) return { ok: true, periodo: null };
    return {
      ok: true,
      // Truncado: o default É o mês corrente, logo é sempre parcial.
      periodo: truncarComparativoAoMesmoDia({
        tipo: "mes",
        ano: mesRef.ano,
        mes: mesRef.mes,
        ini: mesRef.ini,
        fimExcl: mesRef.fimExcl,
        iniAnoAnt: mesRef.iniAnoAnt,
        fimAnoAntExcl: mesRef.fimAnoAntExcl,
        label: `${MES_NOME[mesRef.mes - 1]}/${mesRef.ano}`,
      }),
    };
  }

  const { tipo, ano, mes } = parsed.override;
  if (tipo === "ano") {
    return {
      ok: true,
      /* Truncado no "dados até" (F5 P-4): o ano corrente é parcial; ano passado passa intacto. */
      periodo: truncarComparativoAoMesmoDia(
        {
          tipo: "ano",
          ano,
          mes: null,
          ini: `${ano}-01-01`,
          fimExcl: `${ano + 1}-01-01`,
          iniAnoAnt: `${ano - 1}-01-01`,
          fimAnoAntExcl: `${ano}-01-01`,
          label: `${ano} (ano todo)`,
        },
        new Date(),
        await tenantMaxPedData(),
      ),
    };
  }
  return {
    ok: true,
    /* Truncado também aqui: clicar na pílula "Ago" estando em agosto pede o
       MESMO mês parcial que o default. A função só age quando ano+mês são os
       de hoje — mês passado e ano fechado passam intactos. */
    periodo: truncarComparativoAoMesmoDia({
      tipo: "mes",
      ano,
      mes,
      ini: iniMes(ano, mes),
      fimExcl: fimMesExcl(ano, mes),
      iniAnoAnt: iniMes(ano - 1, mes),
      fimAnoAntExcl: fimMesExcl(ano - 1, mes),
      label: `${MES_NOME[mes - 1]}/${ano}`,
    }),
  };
}

// ════════════════════════════════════════════════════════════════════
// GET /bi/home/desempenho
// ════════════════════════════════════════════════════════════════════
async function desempenhoBruto(req: Request, res: Response): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);

    // Período: ?ano=&mes= explícito OU o default preexistente (último mês completo,
    // tenant-wide) quando nada é passado. Validado ANTES do branch de escopo — input
    // ruim é 400 mesmo pra REP sem vínculo.
    const periodoResult = await resolvePeriodo(req);
    if (!periodoResult.ok) {
      res.status(400).json(periodoResult.body);
      return;
    }
    const periodo = periodoResult.periodo;
    const periodoOut = periodoParaResposta(periodo);

    if (!isMaster && venId === null) {
      // REP sem vendedor vinculado — vitais zerados, não é erro (mesmo contrato do Radar).
      res.json({
        success: true,
        vendas_mes: { valor: 0, delta_pct: null },
        ticket_medio: { valor: 0, delta_pct: null },
        pedidos_mes: { qtd: 0, delta_pct: null },
        meta: null,
        periodo: periodoOut,
      });
      return;
    }

    if (!periodo) {
      // Só acontece no caminho DEFAULT (sem ?ano=) quando o fato P/F tenant-wide está
      // vazio (tenant novo/zerado) — nada a ancorar, vitais zerados.
      res.json({
        success: true,
        vendas_mes: { valor: 0, delta_pct: null },
        ticket_medio: { valor: 0, delta_pct: null },
        pedidos_mes: { qtd: 0, delta_pct: null },
        meta: null,
        periodo: null,
      });
      return;
    }

    // params $1-$4 = janela do período (atual + YOY) — igual pra master e REP; só o
    // venWhere (opcional, $5) recorta QUANTO cada um vendeu dentro dessa MESMA janela.
    const params: any[] = [
      periodo.ini,
      periodo.fimExcl,
      periodo.iniAnoAnt,
      periodo.fimAnoAntExcl,
    ];
    let venWhere = "";
    venWhere = await pedidoAutoriaClause(req, params, "p");

    const result = await query<{
      valor_atual: string;
      pedidos_atual: string;
      valor_anterior: string;
      pedidos_anterior: string;
      pecas_atual: string;
      pecas_anterior: string;
    }>(
      `
      WITH base AS (
        SELECT p.ped_data dt, p.ped_pedido ped, p.ped_industria ind, i.ite_totliquido val, i.ite_quant qtd
        FROM pedidos p
        JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
        WHERE p.ped_situacao IN ('P','F') AND p.ped_data IS NOT NULL
        ${venWhere}
      ),
      atual AS (
        SELECT COALESCE(SUM(val), 0) valor, COUNT(DISTINCT (ped, ind)) pedidos, COALESCE(SUM(qtd), 0) pecas
        FROM base WHERE dt >= $1::date AND dt < $2::date
      ),
      anterior AS (
        SELECT COALESCE(SUM(val), 0) valor, COUNT(DISTINCT (ped, ind)) pedidos, COALESCE(SUM(qtd), 0) pecas
        FROM base WHERE dt >= $3::date AND dt < $4::date
      )
      SELECT
        ROUND(atual.valor::numeric, 2)    AS valor_atual,
        atual.pedidos                      AS pedidos_atual,
        ROUND(anterior.valor::numeric, 2) AS valor_anterior,
        anterior.pedidos                   AS pedidos_anterior,
        atual.pecas                        AS pecas_atual,
        anterior.pecas                     AS pecas_anterior
      FROM atual, anterior
    `,
      params,
    );

    // Agregado sem GROUP BY sempre devolve 1 linha (COALESCE cobre o caso "0 pedidos
    // no escopo") — não precisa de guarda de linha ausente aqui.
    const row = result.rows[0];

    const valorAtual = Number(row.valor_atual);
    const valorAnterior = Number(row.valor_anterior);
    const pedidosAtual = Number(row.pedidos_atual);
    const pedidosAnterior = Number(row.pedidos_anterior);
    const pecasAtual = Number(row.pecas_atual);
    const pecasAnterior = Number(row.pecas_anterior);

    const ticketAtual = pedidosAtual > 0 ? valorAtual / pedidosAtual : 0;
    const ticketAnterior =
      pedidosAnterior > 0 ? valorAnterior / pedidosAnterior : 0;

    // Meta — só `ind_metas` (a OFICIAL, confirmada por Hamilton). Tabela é por
    // INDÚSTRIA/mês, sem coluna de vendedor: dá pra somar a meta da empresa toda
    // (master), mas NÃO dá pra alocar uma fatia por REP sem inventar regra de rateio
    // que ninguém pediu. Decisão conservadora: REP escopado → meta:null (honesto,
    // não 0/100%); só o master (carteira toda) recebe a meta oficial agregada.
    //
    // DEFINIÇÃO ÚNICA DA CASA (F5 P-3, aprovada por Hamilton em 02/11/2026) — a mesma do BI/aba Metas:
    // só indústrias ATIVAS com meta no ano, no alvo E no realizado (o vendido fora delas fica à parte,
    // em `fora_da_meta`); mês = o mês inteiro; ano = só os meses FECHADOS até o "dados até". Antes a home
    // somava a meta de indústria inativa, dividia o faturamento inteiro por ela e comparava jan–out com a
    // meta dos 12 meses (93,5% e 89,2% onde o BI diz 98,0% e 110,6%).
    let meta: {
      alvo: number;
      realizado: number;
      pct: number;
      faltam: number;
      projecao_pct: number | null;
      fora_da_meta: number;
      /** Ano: quantos meses fechados entraram na conta (null no período de mês). */
      meses_fechados: number | null;
    } | null = null;
    /* D-17: a meta é de quem tem papel de gestor, não de quem enxerga a carteira inteira. */
    if (await podeVerMeta(req)) {
      const maxTenantWide = await tenantMaxPedData();
      const m = await metaDaCasa(periodo, maxTenantWide);
      if (m && m.alvo > 0) {
        const alvo = m.alvo;
        const realizadoMeta = m.realizado;
        const pct = Math.round((realizadoMeta / alvo) * 1000) / 10;

        // Projeção de fechamento (run-rate) — só no período de MÊS (o ano usa só meses fechados e já é
        // o atingimento deles; projetar o ano é da aba Metas do BI). dias_decorridos capado no "dados
        // até" (nunca no futuro do dado real). Mês fechado → dias_decorridos = dias_periodo →
        // projecao_pct = pct.
        let projecaoPct: number | null = null;
        if (periodo.tipo === "mes") {
          const diasPeriodo = daysBetweenUTC(periodo.ini, periodo.fimExcl);
          const fimPeriodoInclusivo = fimMesInclusive(
            periodo.ano,
            periodo.mes!,
          );
          let diasDecorridos = 0;
          if (maxTenantWide && maxTenantWide >= periodo.ini) {
            const refDate =
              maxTenantWide < fimPeriodoInclusivo
                ? maxTenantWide
                : fimPeriodoInclusivo;
            diasDecorridos = Math.min(
              daysBetweenUTC(periodo.ini, refDate) + 1,
              diasPeriodo,
            );
          }
          // dias_decorridos=0 (período inteiro no futuro, ou tenant sem dado algum) →
          // sem run-rate pra extrapolar; projeção honesta é 0%, nunca NaN/Infinity de 0/0.
          projecaoPct =
            diasDecorridos > 0
              ? Math.round(
                  (((realizadoMeta / diasDecorridos) * diasPeriodo) / alvo) *
                    1000,
                ) / 10
              : 0;
        }

        meta = {
          alvo: Math.round(alvo * 100) / 100,
          realizado: Math.round(realizadoMeta * 100) / 100,
          pct,
          faltam: Math.max(0, Math.round((alvo - realizadoMeta) * 100) / 100),
          projecao_pct: projecaoPct,
          fora_da_meta: Math.round(m.foraDaMeta * 100) / 100,
          meses_fechados:
            periodo.tipo === "ano"
              ? mesesFechadosDoAno(periodo.ano, maxTenantWide)
              : null,
        };
      }
      // alvo null ou 0 → sem linha de meta pro ano/escopo → meta fica null (honesto).
    }

    res.json({
      success: true,
      vendas_mes: {
        valor: Math.round(valorAtual * 100) / 100,
        delta_pct: calcDeltaPct(valorAtual, valorAnterior),
      },
      ticket_medio: {
        valor: Math.round(ticketAtual * 100) / 100,
        delta_pct: calcDeltaPct(ticketAtual, ticketAnterior),
      },
      pedidos_mes: {
        qtd: pedidosAtual,
        delta_pct: calcDeltaPct(pedidosAtual, pedidosAnterior),
        // Aditivo (J1): o anterior, pra janela escolher a coluna sem calcular.
        qtd_anterior: pedidosAnterior,
      },
      // Aditivo (J1): peças pedidas (SUM ite_quant) — a HOME ignora.
      pecas_mes: {
        qtd: pecasAtual,
        qtd_anterior: pecasAnterior,
        delta_pct: calcDeltaPct(pecasAtual, pecasAnterior),
      },
      meta,
      periodo: periodoOut,
    });
  } catch (e: any) {
    console.error("❌ [BI] home/desempenho:", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /bi/home/carteira
// ════════════════════════════════════════════════════════════════════
//
// Recência da carteira — UMA régua só, a da casa (Hamilton, 27/10/2026; aplicada à home em 02/11/2026, F5 P-1/P-2):
//   BASE      = quem comprou nos últimos MESES_DA_BASE_DA_CARTEIRA (12) meses até o "dados até" — cliente E
//               indústria ativos (a regra do "agir agora"); filial e "ignora estatística" ENTRAM, como no BI;
//   ativos    = última compra há até DIAS_PARA_INATIVO (180) dias;
//   atencao   = última compra há ATENCAO_DIAS (90) dias ou mais (inclui os inativos — é uma faixa de alerta, não
//               uma fatia: o REP precisa ver o estoque inteiro de quem esfriou);
//   inativos  = última compra há MAIS de 180 dias.
// Os números fecham com a aba Equipe/Hoje do BI (mesma base, mesma régua). "Dados até" = último pedido P/F da
// casa, nunca depois de hoje (P-7).
const ATENCAO_DIAS = 90;

async function carteiraBruto(req: Request, res: Response): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);

    const parsed = parsePeriodoParams(req);
    if (!parsed.ok) {
      res.status(400).json(parsed.body);
      return;
    }

    // Rótulo do período — resolvido ANTES do branch de escopo, pro REP sem vínculo
    // também saber "qual período foi pedido/está em vigor" (consistente com os outros
    // 2 endpoints), mesmo sem dado nenhum pra mostrar.
    const periodoOut = await periodoLabelOnly(parsed.override);

    if (!isMaster && venId === null) {
      res.json({
        success: true,
        ativos: { qtd: 0, delta_pct: null },
        atencao: { qtd: 0 },
        inativos: { qtd: 0 },
        base: { qtd: 0 },
        dados_ate: null,
        periodo: periodoOut,
      });
      return;
    }

    const params: any[] = [];
    let venWhere = "";
    if (venId) {
      params.push(venId);
      venWhere = `AND p.ped_cliente IN (SELECT cc.cli_codigo FROM clientes cc WHERE cc.cli_vendedor = $${params.length})`; // carteira = cadastro do cliente
    }

    // "Hoje" pra recência = o "dados até" da casa (tenant-wide, nunca no futuro). COM período explícito
    // ele vira o FIM do período pedido, capado no "dados até" — e a base fica restrita a `dt <= hoje`,
    // senão compras posteriores ao período escolhido vazariam pra dentro da recência.
    const dadosAte = await tenantMaxPedData();
    if (!dadosAte) {
      res.json({
        success: true,
        ativos: { qtd: 0, delta_pct: null },
        atencao: { qtd: 0 },
        inativos: { qtd: 0 },
        base: { qtd: 0 },
        dados_ate: null,
        periodo: periodoOut,
      });
      return;
    }
    let refDate = dadosAte;
    if (parsed.override) {
      const { tipo, ano, mes } = parsed.override;
      const fimPeriodo =
        tipo === "ano" ? `${ano}-12-31` : fimMesInclusive(ano, mes);
      if (fimPeriodo < refDate) refDate = fimPeriodo;
    }
    params.push(refDate);
    const idx = params.length;

    const result = await query<{
      base: string;
      ativos: string;
      atencao: string;
      inativos: string;
      ativos_30: string;
    }>(
      `
      WITH mx AS (SELECT $${idx}::date AS d),
      -- Um cliente por linha: a última compra na base de ${MESES_DA_BASE_DA_CARTEIRA} meses até "mx.d" (ult) e a
      -- mesma conta com o relógio voltado 30 dias (ult_30, só enxerga compras até lá — não trapaceia
      -- com compras recentes), pro delta de "ativos".
      base AS (
        SELECT p.ped_cliente cli,
               MAX(p.ped_data) FILTER (WHERE p.ped_data > mx.d - INTERVAL '${MESES_DA_BASE_DA_CARTEIRA} months') AS ult,
               MAX(p.ped_data) FILTER (WHERE p.ped_data <= mx.d - INTERVAL '30 days') AS ult_30
        FROM pedidos p
        JOIN clientes c ON c.cli_codigo = p.ped_cliente
        JOIN fornecedores f ON f.for_codigo = p.ped_industria
        CROSS JOIN mx
        WHERE p.ped_situacao IN ('P','F') AND p.ped_data IS NOT NULL
          AND ${clienteAtivoSQL("c")}
          AND ${industriaAtivaSQL("f")}
          AND p.ped_data <= mx.d
          AND p.ped_data > mx.d - INTERVAL '${MESES_DA_BASE_DA_CARTEIRA} months' - INTERVAL '30 days'
          AND EXISTS (SELECT 1 FROM itens_ped i WHERE i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria)
          ${venWhere}
        GROUP BY p.ped_cliente
      )
      -- date − date = integer em Postgres: compara a DATA contra "mx.d − N dias", nunca INTERVAL.
      SELECT
        COUNT(*) FILTER (WHERE ult IS NOT NULL) AS base,
        COUNT(*) FILTER (WHERE ult >= mx.d - ${DIAS_PARA_INATIVO}) AS ativos,
        COUNT(*) FILTER (WHERE ult <= mx.d - ${ATENCAO_DIAS}) AS atencao,
        COUNT(*) FILTER (WHERE ult < mx.d - ${DIAS_PARA_INATIVO}) AS inativos,
        COUNT(*) FILTER (WHERE ult_30 >= mx.d - 30 - ${DIAS_PARA_INATIVO}) AS ativos_30
      FROM base, mx
    `,
      params,
    );

    const row = result.rows[0];
    const ativos = Number(row?.ativos ?? 0);
    const ativos30 = Number(row?.ativos_30 ?? 0);

    res.json({
      success: true,
      ativos: { qtd: ativos, delta_pct: calcDeltaPct(ativos, ativos30) },
      atencao: { qtd: Number(row?.atencao ?? 0) },
      inativos: { qtd: Number(row?.inativos ?? 0) },
      base: { qtd: Number(row?.base ?? 0) },
      dados_ate: refDate,
      periodo: periodoOut,
    });
  } catch (e: any) {
    console.error("❌ [BI] home/carteira:", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /bi/home/evolucao-vendas
// ════════════════════════════════════════════════════════════════════
export async function homeEvolucaoVendasHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);

    // Mesmo período do /bi/home/desempenho (resolvePeriodo): ?ano=&mes= explícito ou
    // o default preexistente (último mês completo, tenant-wide). O ANO de `periodo`
    // manda nos 12 meses mostrados aqui — com `mes` (se houver) o front destaca esse
    // mês dentro da série; em período "ano todo" não há mês pra destacar (mes:null).
    const periodoResult = await resolvePeriodo(req);
    if (!periodoResult.ok) {
      res.status(400).json(periodoResult.body);
      return;
    }
    const periodo = periodoResult.periodo;
    const periodoOut = periodoParaResposta(periodo);
    // As contas da corrida e da linha de meta saem DAQUI, prontas (20/11/2026): a tela só exibe.
    const vazio = () => {
      const meses = Array.from({ length: 12 }, (_, i) => ({
        mes: i + 1,
        valor: 0,
        valor_ano_anterior: 0,
        pedidos: 0,
        pecas: 0,
        pedidos_ano_anterior: 0,
        pecas_ano_anterior: 0,
      }));
      return {
        success: true,
        meses,
        periodo: periodoOut,
        corrida: corridaDoAno(
          meses,
          periodo?.ano ?? new Date().getFullYear(),
          null,
        ),
        meta_media_mensal: null as number | null,
      };
    };

    if (!isMaster && venId === null) {
      res.json(vazio());
      return;
    }
    if (!periodo) {
      // Só no caminho DEFAULT (sem ?ano=) com fato P/F tenant-wide vazio.
      res.json(vazio());
      return;
    }
    const anoAtual = periodo.ano;

    const params: any[] = [anoAtual];
    let venWhere = "";
    venWhere = await pedidoAutoriaClause(req, params, "p");

    const result = await query<{
      mes: number;
      ano: number;
      valor: string;
      pedidos: number;
      pecas: string;
    }>(
      `
      SELECT EXTRACT(MONTH FROM p.ped_data)::int AS mes, EXTRACT(YEAR FROM p.ped_data)::int AS ano,
             ROUND(SUM(i.ite_totliquido)::numeric, 2) AS valor,
             COUNT(DISTINCT (p.ped_pedido, p.ped_industria))::int AS pedidos,
             COALESCE(SUM(i.ite_quant), 0) AS pecas
      FROM pedidos p
      JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
      WHERE p.ped_situacao IN ('P','F') AND p.ped_data IS NOT NULL
        -- faixa de data (não EXTRACT em WHERE) — dois anos completos, atual e anterior
        AND p.ped_data >= make_date($1::int - 1, 1, 1) AND p.ped_data < make_date($1::int + 1, 1, 1)
        ${venWhere}
      GROUP BY 1, 2
    `,
      params,
    );

    const porMes = new Map<string, number>(); // chave `${ano}-${mes}`
    const pedidosPorMes = new Map<string, number>(); // mesma chave: nº de pedidos (para o ticket médio)
    const pecasPorMes = new Map<string, number>(); // mesma chave: peças pedidas (SUM ite_quant)
    for (const r of result.rows) {
      porMes.set(`${r.ano}-${r.mes}`, Number(r.valor));
      pedidosPorMes.set(`${r.ano}-${r.mes}`, Number(r.pedidos));
      pecasPorMes.set(`${r.ano}-${r.mes}`, Number(r.pecas));
    }

    const meses = Array.from({ length: 12 }, (_, i) => {
      const mes = i + 1;
      return {
        mes,
        valor: porMes.get(`${anoAtual}-${mes}`) ?? 0,
        valor_ano_anterior: porMes.get(`${anoAtual - 1}-${mes}`) ?? 0,
        pedidos: pedidosPorMes.get(`${anoAtual}-${mes}`) ?? 0,
        // Aditivo (J1): peças do ano atual e pedidos/peças do ano anterior.
        pecas: pecasPorMes.get(`${anoAtual}-${mes}`) ?? 0,
        pedidos_ano_anterior: pedidosPorMes.get(`${anoAtual - 1}-${mes}`) ?? 0,
        pecas_ano_anterior: pecasPorMes.get(`${anoAtual - 1}-${mes}`) ?? 0,
      };
    });

    // Meta anual — a MESMA do /bi/home/desempenho (`metaDaCasa`: indústrias ativas com meta, meses fechados): só o master
    // a recebe, só no período de ANO; REP escopado fica sem (nunca rateio inventado).
    let metaAnual: number | null = null;
    if (periodo.tipo === "ano" && (await podeVerMeta(req))) {
      const m = await metaDaCasa(periodo, await tenantMaxPedData());
      metaAnual = m && m.alvo > 0 ? Math.round(m.alvo * 100) / 100 : null;
    }

    res.json({
      success: true,
      meses,
      periodo: periodoOut,
      // Aditivo (20/11/2026): a corrida do ano e o insight, por métrica, e a linha de meta média mensal.
      corrida: corridaDoAno(meses, anoAtual, metaAnual),
      meta_media_mensal: metaAnual ? metaAnual / 12 : null,
    });
  } catch (e: any) {
    console.error("❌ [BI] home/evolucao-vendas:", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /bi/home/periodos
// ════════════════════════════════════════════════════════════════════
//
// Alimenta o seletor de período do Portal Home: quais anos têm pedido de verdade no
// ESCOPO do usuário (pílulas honestas — nunca mostra ano vazio) + o mês/ano default
// (tenant-wide, mesmo usado pelos outros 3 endpoints sem `?ano=`) pro front já abrir
// com ele selecionado.
//
// Ajuste 2026-07-06 (Hamilton): o filtro de MÊS também é dinâmico — só mostra mês
// COM MOVIMENTO (o front tinha heurística ano-corrente→até mês-corrente / ano-
// passado→12, que quebra quando falta um mês no meio ou quando julho já tem pedido
// num ano "corrente" incompleto). `anos` (novo) resolve isso com dado de verdade;
// `anos_disponiveis`/`mes_corrente` continuam IDÊNTICOS (compat — front antigo não quebra).
export async function homePeriodosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);

    /* mes_corrente é TENANT-WIDE — não depende do escopo (é "hoje" do produto,
       igual pra todo mundo), por isso é resolvido antes do branch de REP sem
       vínculo.

       É ESTE campo que acende a pílula do filtro no front (`PeriodoHomeProvider`
       inicializa a seleção com ele). Precisa usar a MESMA regra do
       `resolvePeriodo`, senão a pílula acende num mês e os números vêm de
       outro — foi o que deixou a tela "fixa em julho" (Hamilton, 2026-08-28):
       aqui estava `resolveMesReferencia()` ("último mês CHEIO"), e o último
       pedido é dia 28. Mesmo fallback: mês corrente vazio cai na âncora. */
    let mesRef: MesReferencia | null = await mesReferenciaAtual();
    if (!(await mesTemVenda(mesRef.ini, mesRef.fimExcl))) {
      mesRef = await resolveMesReferencia();
    }
    const mesCorrente = mesRef ? { ano: mesRef.ano, mes: mesRef.mes } : null;

    if (!isMaster && venId === null) {
      res.json({
        success: true,
        anos_disponiveis: [],
        mes_corrente: mesCorrente,
        anos: [],
      });
      return;
    }

    const params: any[] = [];
    let venWhere = "";
    venWhere = await pedidoAutoriaClause(req, params, "p");

    // Mesma fonte/escopo de sempre (fato P/F, ano 2000..2100) — só GROUP BY também
    // no mês, num único round-trip: `anos_disponiveis` (compat) e `anos` (novo, com
    // os meses) são as DUAS derivadas do MESMO resultado, não uma segunda query.
    const result = await query<{ ano: number; mes: number }>(
      `
      SELECT EXTRACT(YEAR FROM p.ped_data)::int AS ano, EXTRACT(MONTH FROM p.ped_data)::int AS mes
      FROM pedidos p
      WHERE p.ped_situacao IN ('P','F') AND p.ped_data IS NOT NULL
        AND EXTRACT(YEAR FROM p.ped_data) BETWEEN 2000 AND 2100
        AND ${pedidoTemItensSQL("p")}
      ${venWhere}
      GROUP BY 1, 2
      ORDER BY 1 DESC, 2 ASC
    `,
      params,
    );

    // Um passe só: ano aparece pela 1ª vez → entra em `anosDisponiveis` na ordem em
    // que veio (já é DESC pelo ORDER BY); meses do mesmo ano vêm em sequência ASC
    // (ORDER BY 2 ASC dentro de cada ano) — sem precisar reordenar em JS.
    const anosDisponiveis: number[] = [];
    const mesesPorAno = new Map<number, number[]>();
    for (const r of result.rows) {
      let meses = mesesPorAno.get(r.ano);
      if (!meses) {
        meses = [];
        mesesPorAno.set(r.ano, meses);
        anosDisponiveis.push(r.ano);
      }
      meses.push(r.mes);
    }

    res.json({
      success: true,
      anos_disponiveis: anosDisponiveis,
      mes_corrente: mesCorrente,
      anos: anosDisponiveis.map((ano) => ({
        ano,
        meses: mesesPorAno.get(ano)!,
      })),
    });
  } catch (e: any) {
    console.error("❌ [BI] home/periodos:", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /bi/home/movimentos
// ════════════════════════════════════════════════════════════════════
//
// Insights CURADOS do Portal Home (curadoria fechada Hamilton+Fable, missão
// 2026-07-06) — 2 lentes sobre o MESMO fato canônico `vendas`, as duas perguntando
// "o que MUDOU", não "o que eu já sei que está parado":
//   cruzaram_atencao — NOVIDADE: clientes que CRUZARAM a linha de ATENÇÃO (LIMIAR_DIAS = 90 dias sem
//                  compra, a régua única da casa) nos últimos JANELA_NOVIDADE dias (quem acabou
//                  de esfriar, não o estoque de quem já está frio há meses — isso já é o
//                  `atencao` do /bi/home/carteira). Mesma BASE e mesmo "hoje" do homeCarteiraHandler
//                  (12 meses, cliente e indústria ativos; "dados até" capado em hoje; com ?ano=&mes=:
//                  fim do período pedido) — não inventa segunda matemática.
//   contraste    — o par cresceu×preocupa do período selecionado, por indústria:
//                  líder de participação (share) × pior queda YOY (mesmo par
//                  mês/ano-1 usado em desempenho/evolução-vendas).
const LIMIAR_DIAS = ATENCAO_DIAS; // a régua de atenção da carteira (90 dias; F5 P-1)
const JANELA_NOVIDADE = 7; // configurável — só quem CRUZOU a linha nos últimos N dias
/** Líder/queda do contraste numa métrica (J1) — mesmo formato do `contraste` em R$. */
type ContrasteMetrica = {
  lider: { for_codigo: number; nome: string; share_pct: number } | null;
  queda: { for_codigo: number; nome: string; delta_pct: number } | null;
};
const QUEDA_BASE_MINIMA = 10_000; // configurável — ignora indústria com base ano-anterior ínfima (ruído de %)

async function movimentosBruto(req: Request, res: Response): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);

    // Validação de `?ano=&mes=` — usada de dois jeitos abaixo: `override` (cru) pro
    // refDate do cruzaram_45d (mesma forma que homeCarteiraHandler consome) e
    // `resolvePeriodo` (janela ini/fimExcl + YOY) pro contraste. Mesmo parse, dois
    // consumidores — sem round-trip extra (parsePeriodoParams não bate no banco).
    const parsed = parsePeriodoParams(req);
    if (!parsed.ok) {
      res.status(400).json(parsed.body);
      return;
    }
    const periodoResult = await resolvePeriodo(req);
    if (!periodoResult.ok) {
      res.status(400).json(periodoResult.body);
      return;
    }
    const periodo = periodoResult.periodo;
    const periodoOut = periodoParaResposta(periodo);

    const vazio = () => ({
      success: true,
      cruzaram_atencao: { qtd: 0, itens: [] as unknown[] },
      contraste: { lider: null, queda: null } as {
        lider: { for_codigo: number; nome: string; share_pct: number } | null;
        queda: { for_codigo: number; nome: string; delta_pct: number } | null;
      },
      // Aditivo (J1): o mesmo contraste em peças e em pedidos + a base por indústria.
      contraste_pecas: { lider: null, queda: null } as ContrasteMetrica,
      contraste_pedidos: { lider: null, queda: null } as ContrasteMetrica,
      contraste_industrias: [] as unknown[],
      periodo: periodoOut,
    });

    if (!isMaster && venId === null) {
      // REP sem vendedor vinculado — vazio honesto, não é erro (mesmo contrato dos
      // outros endpoints /bi/home/*).
      res.json(vazio());
      return;
    }
    if (!periodo) {
      // Só no caminho DEFAULT (sem ?ano=) com fato P/F tenant-wide vazio (tenant
      // novo/zerado) — nada a mostrar.
      res.json(vazio());
      return;
    }

    let venWhere = "";
    const venParam: number[] = [];
    if (venId) {
      venParam.push(venId);
      venWhere = `AND p.ped_cliente IN (SELECT cc.cli_codigo FROM clientes cc WHERE cc.cli_vendedor = $${venParam.length})`; // carteira = cadastro do cliente
    }

    // ── cruzaram_atencao — refDate espelhando homeCarteiraHandler: o "dados até" tenant-wide
    // (nunca depois de hoje); override = fim do período pedido, capado nele. ──
    const crossParams: any[] = [...venParam];
    let refDateEscolhida = await tenantMaxPedData();
    if (refDateEscolhida && parsed.override) {
      const { tipo, ano, mes } = parsed.override;
      const fimPeriodo =
        tipo === "ano" ? `${ano}-12-31` : fimMesInclusive(ano, mes);
      if (fimPeriodo < refDateEscolhida) refDateEscolhida = fimPeriodo;
    }
    crossParams.push(refDateEscolhida);
    const idx = crossParams.length;
    const refDateSelect = `SELECT $${idx}::date AS d`;
    const refDateCutoffWhere = `AND p.ped_data <= $${idx}::date AND p.ped_data > $${idx}::date - INTERVAL '${MESES_DA_BASE_DA_CARTEIRA} months'`;

    const crossResult = await query<{
      cli_codigo: number;
      cli_nomred: string;
      cli_cidade: string | null;
      cli_uf: string | null;
      dias_sem_compra: number;
      valor_12m: string;
    }>(
      `
      WITH base AS (
        SELECT p.ped_cliente cli, p.ped_data dt, i.ite_totliquido val
        FROM pedidos p
        JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
        JOIN clientes c ON c.cli_codigo = p.ped_cliente
        JOIN fornecedores f ON f.for_codigo = p.ped_industria
        WHERE p.ped_situacao IN ('P','F') AND p.ped_data IS NOT NULL
          AND ${clienteAtivoSQL("c")}
          AND ${industriaAtivaSQL("f")}
          ${refDateCutoffWhere}
          ${venWhere}
      ),
      mx AS (${refDateSelect}),
      ult AS (SELECT cli, MAX(dt) ultima FROM base GROUP BY cli),
      -- "cruzou a linha": HOJE está entre LIMIAR e LIMIAR+JANELA dias sem comprar —
      -- ou seja, há JANELA_NOVIDADE dias ele ainda não tinha estourado o LIMIAR_DIAS.
      -- date − date = integer em Postgres (mesmo padrão já usado no resto do arquivo).
      cruzou AS (
        SELECT ult.cli, (mx.d - ult.ultima)::int AS dias_sem_compra
        FROM ult, mx
        WHERE (mx.d - ult.ultima) BETWEEN ${LIMIAR_DIAS} AND ${LIMIAR_DIAS + JANELA_NOVIDADE}
      ),
      valor12 AS (
        SELECT base.cli, COALESCE(SUM(base.val), 0) AS valor_12m
        FROM base, mx
        WHERE base.dt >= mx.d - INTERVAL '12 months' AND base.dt <= mx.d
        GROUP BY base.cli
      )
      SELECT
        c.cli_codigo, c.cli_nomred, c.cli_cidade, c.cli_uf,
        cruzou.dias_sem_compra,
        ROUND(COALESCE(v12.valor_12m, 0)::numeric, 2) AS valor_12m
      FROM cruzou
      JOIN clientes c ON c.cli_codigo = cruzou.cli
      LEFT JOIN valor12 v12 ON v12.cli = cruzou.cli
      ORDER BY valor_12m DESC NULLS LAST
    `,
      crossParams,
    );

    // qtd = TODOS que cruzaram (novidade da semana); itens = só o top 3 por
    // valor_12m (já ordenado no SQL — n pequeno, fatiar em JS é seguro e simples,
    // mesmo precedente do radarVendasHandler).
    const cruzaramAtencao = {
      qtd: crossResult.rows.length,
      itens: crossResult.rows.slice(0, 3).map((r) => ({
        cli_codigo: r.cli_codigo,
        cli_nomred: r.cli_nomred,
        cli_cidade: r.cli_cidade,
        cli_uf: r.cli_uf,
        dias_sem_compra: Number(r.dias_sem_compra),
        valor_12m: Number(r.valor_12m),
      })),
    };

    // ── contraste — líder de share × pior queda YOY, por indústria, no período
    // resolvido acima (ini/fimExcl + iniAnoAnt/fimAnoAntExcl). Mesmo fato canônico,
    // SEM excluiInativoSQL (é agregado de dinheiro, não contagem de cliente — mesmo
    // precedente de vendas_mes/evolução-vendas, que também não filtram cliente). ──
    const contrasteParams: any[] = [
      periodo.ini,
      periodo.fimExcl,
      periodo.iniAnoAnt,
      periodo.fimAnoAntExcl,
    ];
    let contrasteVenWhere = "";
    contrasteVenWhere = await pedidoAutoriaClause(req, contrasteParams, "p");

    const contrasteResult = await query<{
      for_codigo: number;
      nome: string;
      valor_atual: string;
      valor_anterior: string;
      pecas_atual: string;
      pecas_anterior: string;
      pedidos_atual: string;
      pedidos_anterior: string;
    }>(
      `
      WITH base AS (
        SELECT p.ped_industria ind, p.ped_data dt, i.ite_totliquido val, i.ite_quant qtd
        FROM pedidos p
        JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
        WHERE p.ped_situacao IN ('P','F') AND p.ped_data IS NOT NULL
          -- faixa de data (não EXTRACT em WHERE, mesmo idioma de evolução-vendas) —
          -- cobre as DUAS janelas (atual + YOY) numa tacada, sem escanear tudo.
          AND p.ped_data >= $3::date AND p.ped_data < $2::date
          ${contrasteVenWhere}
      ),
      -- J1: pedidos por indústria contados NA TABELA DE PEDIDOS (não na junção com os itens — contar
      -- DISTINCT sobre as linhas de item custou +120% de tempo). EXISTS = só pedido com item, o mesmo
      -- efeito do JOIN acima; o pedido tem UMA data e UMA indústria, então Σ por indústria = total.
      -- COUNT(*) basta: a PK de pedidos é (ped_pedido, ped_industria).
      pc AS (
        SELECT p.ped_industria ind,
               COUNT(*) FILTER (WHERE p.ped_data >= $1::date AND p.ped_data < $2::date) AS pedidos_atual,
               COUNT(*) FILTER (WHERE p.ped_data >= $3::date AND p.ped_data < $4::date) AS pedidos_anterior
        FROM pedidos p
        WHERE p.ped_situacao IN ('P','F') AND p.ped_data IS NOT NULL
          AND p.ped_data >= $3::date AND p.ped_data < $2::date
          AND EXISTS (SELECT 1 FROM itens_ped i WHERE i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria)
          ${contrasteVenWhere}
        GROUP BY p.ped_industria
      )
      SELECT
        f.for_codigo, f.for_nomered AS nome,
        ROUND(COALESCE(SUM(base.val) FILTER (WHERE base.dt >= $1::date AND base.dt < $2::date), 0)::numeric, 2) AS valor_atual,
        ROUND(COALESCE(SUM(base.val) FILTER (WHERE base.dt >= $3::date AND base.dt < $4::date), 0)::numeric, 2) AS valor_anterior,
        COALESCE(SUM(base.qtd) FILTER (WHERE base.dt >= $1::date AND base.dt < $2::date), 0) AS pecas_atual,
        COALESCE(SUM(base.qtd) FILTER (WHERE base.dt >= $3::date AND base.dt < $4::date), 0) AS pecas_anterior,
        COALESCE(MAX(pc.pedidos_atual), 0) AS pedidos_atual,
        COALESCE(MAX(pc.pedidos_anterior), 0) AS pedidos_anterior
      FROM fornecedores f
      JOIN base ON base.ind = f.for_codigo
      LEFT JOIN pc ON pc.ind = f.for_codigo
      WHERE ${industriaAtivaSQL("f")}
      GROUP BY f.for_codigo, f.for_nomered
      ORDER BY 1
    `,
      contrasteParams,
    );

    const contrasteRows = contrasteResult.rows.map((r) => ({
      for_codigo: r.for_codigo,
      nome: r.nome,
      valorAtual: Number(r.valor_atual),
      valorAnterior: Number(r.valor_anterior),
      pecasAtual: Number(r.pecas_atual),
      pecasAnterior: Number(r.pecas_anterior),
      // Agrupado por indústria: COUNT(DISTINCT ped) == pares (indústria, número).
      pedidosAtual: Number(r.pedidos_atual),
      pedidosAnterior: Number(r.pedidos_anterior),
    }));

    // Aditivo (J1): mesma regra do contraste em R$ (líder = maior participação; queda = pior
    // variação entre indústrias com base relevante), aplicada a peças e a pedidos. A
    // elegibilidade da queda segue a base em R$ (QUEDA_BASE_MINIMA) — mesma lista de
    // indústrias nas três métricas; a base mínima não é reinventada em unidades.
    const contrasteDe = (
      atual: (r: (typeof contrasteRows)[number]) => number,
      anterior: (r: (typeof contrasteRows)[number]) => number,
    ): ContrasteMetrica => {
      const total = contrasteRows.reduce((acc, r) => acc + atual(r), 0);
      let liderM: ContrasteMetrica["lider"] = null;
      if (total > 0 && contrasteRows.length > 0) {
        const top = contrasteRows.reduce((best, r) =>
          atual(r) > atual(best) ? r : best,
        );
        if (atual(top) > 0) {
          liderM = {
            for_codigo: top.for_codigo,
            nome: top.nome,
            share_pct: Math.round((atual(top) / total) * 1000) / 10,
          };
        }
      }
      let quedaM: ContrasteMetrica["queda"] = null;
      let pior = 0;
      for (const r of contrasteRows) {
        if (r.valorAnterior < QUEDA_BASE_MINIMA) continue;
        const delta = calcDeltaPct(atual(r), anterior(r));
        if (delta == null || delta >= 0) continue;
        if (delta < pior) {
          pior = delta;
          quedaM = { for_codigo: r.for_codigo, nome: r.nome, delta_pct: delta };
        }
      }
      return { lider: liderM, queda: quedaM };
    };
    const contrastePecas = contrasteDe(
      (r) => r.pecasAtual,
      (r) => r.pecasAnterior,
    );
    const contrastePedidos = contrasteDe(
      (r) => r.pedidosAtual,
      (r) => r.pedidosAnterior,
    );

    // Líder = maior participação nas vendas do período. totalAtual=0 (nenhuma venda
    // no escopo/período) → sem líder pra eleger (honesto, não força um 0%-de-tudo).
    const totalAtual = contrasteRows.reduce((acc, r) => acc + r.valorAtual, 0);
    let lider: { for_codigo: number; nome: string; share_pct: number } | null =
      null;
    if (totalAtual > 0 && contrasteRows.length > 0) {
      const top = contrasteRows.reduce((best, r) =>
        r.valorAtual > best.valorAtual ? r : best,
      );
      if (top.valorAtual > 0) {
        lider = {
          for_codigo: top.for_codigo,
          nome: top.nome,
          share_pct: Math.round((top.valorAtual / totalAtual) * 1000) / 10,
        };
      }
    }

    // Queda = PIOR delta YOY entre indústrias com base ano-anterior relevante
    // (>= QUEDA_BASE_MINIMA — sem isso, indústria que vendeu R$50 ano passado e R$0
    // agora aparentaria "queda de 100%" só por ruído de base ínfima). Se nenhuma
    // indústria caiu de fato (delta<0), `queda` fica null — não força vilão.
    let queda: { for_codigo: number; nome: string; delta_pct: number } | null =
      null;
    let piorDelta = 0;
    for (const r of contrasteRows) {
      if (r.valorAnterior < QUEDA_BASE_MINIMA) continue;
      const delta = calcDeltaPct(r.valorAtual, r.valorAnterior);
      if (delta == null || delta >= 0) continue;
      if (delta < piorDelta) {
        piorDelta = delta;
        queda = { for_codigo: r.for_codigo, nome: r.nome, delta_pct: delta };
      }
    }

    res.json({
      success: true,
      cruzaram_atencao: cruzaramAtencao,
      contraste: { lider, queda },
      contraste_pecas: contrastePecas,
      contraste_pedidos: contrastePedidos,
      contraste_industrias: contrasteRows.map((r) => ({
        for_codigo: r.for_codigo,
        nome: r.nome,
        valor: r.valorAtual,
        valor_anterior: r.valorAnterior,
        pecas: r.pecasAtual,
        pecas_anterior: r.pecasAnterior,
        pedidos: r.pedidosAtual,
        pedidos_anterior: r.pedidosAnterior,
      })),
      periodo: periodoOut,
    });
  } catch (e: any) {
    console.error("❌ [BI] home/movimentos:", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /bi/home/evolucao-diaria
// ════════════════════════════════════════════════════════════════════
//
// A "corrida contra a meta" do card 02 (Oportunidade de vendas) — pedido de
// Hamilton (2026-07-06): "vendas dia a dia do mês selecionado + linha do mês
// anterior". Mesmo fato canônico `vendas` (junção composta pedido↔item,
// SUM(ite_totliquido), só P/F, grão via ped_data) dos outros `/bi/home/*`;
// aqui o grão é DIA (nem mês como evolucao-vendas, nem o agregado único do
// desempenho).
//
// "Ano todo" NÃO existe aqui — dia-a-dia só faz sentido dentro de UM mês (o
// front usa a evolução MENSAL pra "ano todo"). `parsed.override.tipo==='ano'`
// cobre 2 dos 3 jeitos de pedir isso (ano informado sem mes; mes=0/todo COM
// ano); o 3º (`mes=0`/`todo` SEM ano) escapa do parser compartilhado porque
// `parsePeriodoParams` só examina `mes` quando `ano` está presente — sem ano
// ele já devolve `override:null` (mes vira irrelevante). Cobrimos esse 3º caso
// à parte, lendo `mes` cru — sem mexer no parser compartilhado (os outros 4
// endpoints continuam se comportando exatamente como antes).
//
// Acumulado = soma corrente do mês (running total), a "corrida" visual contra
// a meta. Mês SELECIONADO: só até o último dia COM DADO se ainda em andamento
// (mesma técnica de run-rate do homeDesempenhoHandler — refDate = MAX(ped_data)
// tenant-wide capado no fim do mês pedido; mês já fechado no passado mostra o
// mês INTEIRO — os dois coincidem —, mês inteiramente no futuro não mostra
// nada, diasMostrar=0). Mês ANTERIOR (dez→jan vira ano-1) é SEMPRE inteiro,
// sem cap — já é história fechada, o ponto de comparação fixo.
export async function homeEvolucaoDiariaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);

    const parsed = parsePeriodoParams(req);
    if (!parsed.ok) {
      res.status(400).json(parsed.body);
      return;
    }

    const mesRawDirect =
      typeof req.query.mes === "string"
        ? req.query.mes.trim().toLowerCase()
        : undefined;
    const mesZeroOuTodoSemAno = mesRawDirect === "0" || mesRawDirect === "todo";
    if (parsed.override?.tipo === "ano" || mesZeroOuTodoSemAno) {
      res.status(400).json({
        code: "INVALID_PERIODO",
        message:
          "evolução diária exige um mês específico — para ano todo o front usa a evolução mensal",
      });
      return;
    }

    const periodoResult = await resolvePeriodo(req);
    if (!periodoResult.ok) {
      res.status(400).json(periodoResult.body);
      return;
    }
    const periodo = periodoResult.periodo;

    if (!periodo) {
      // Só no caminho DEFAULT (sem ?ano=) com fato P/F tenant-wide vazio
      // (tenant novo/zerado) — sem ano/mês de referência nem `mes_anterior`
      // dá pra ancorar; honesto, não inventa período.
      res.json({
        success: true,
        dias: [],
        mes_anterior: null,
        meta_alvo: null,
        periodo: null,
        corrida: corridaDoMes({
          dias: [],
          mes_anterior: null,
          meta_alvo: null,
          periodo: null,
        }),
      });
      return;
    }
    // O branch 'ano' já foi barrado acima — daqui pra baixo periodo.tipo é
    // SEMPRE 'mes' e periodo.mes NUNCA é null.
    const mes = periodo.mes!;
    const periodoOut = periodoParaResposta(periodo);

    const mesAnt = mesAnterior(periodo.ano, mes);
    const iniAnt = iniMes(mesAnt.ano, mesAnt.mes);
    const fimAntExcl = fimMesExcl(mesAnt.ano, mesAnt.mes);

    if (!isMaster && venId === null) {
      // REP sem vendedor vinculado — série vazia, não é erro (mesmo contrato
      // dos outros /bi/home/*); o rótulo do mês anterior é só calendário
      // (não depende de o REP ter dado), por isso ainda sai preenchido.
      res.json({
        success: true,
        dias: [],
        mes_anterior: { ano: mesAnt.ano, mes: mesAnt.mes, dias: [] },
        meta_alvo: null,
        periodo: periodoOut,
        corrida: corridaDoMes({
          dias: [],
          mes_anterior: { mes: mesAnt.mes, dias: [] },
          meta_alvo: null,
          periodo: periodoOut,
        }),
      });
      return;
    }

    // Quantos dias do mês SELECIONADO mostrar — mesma técnica de run-rate do
    // homeDesempenhoHandler (§ meta.projecao_pct): refDate = MAX(ped_data)
    // tenant-wide capado no fim do mês pedido. Mês fechado no passado → os
    // dois coincidem → mês INTEIRO. Mês em andamento → refDate é "hoje" do
    // dado → só até lá. Mês inteiramente no futuro → 0 dias.
    const diasNoMes = daysBetweenUTC(periodo.ini, periodo.fimExcl);
    const fimMesSelInclusivo = fimMesInclusive(periodo.ano, mes);
    const maxTenantWide = await tenantMaxPedData();
    let diasMostrar = 0;
    if (maxTenantWide && maxTenantWide >= periodo.ini) {
      const refDate =
        maxTenantWide < fimMesSelInclusivo ? maxTenantWide : fimMesSelInclusivo;
      diasMostrar = Math.min(
        daysBetweenUTC(periodo.ini, refDate) + 1,
        diasNoMes,
      );
    }

    // 1 round-trip pras DUAS janelas (mês selecionado + mês anterior INTEIRO),
    // mesmo idioma de `contrasteParams`/homeMovimentosHandler: params da janela
    // primeiro, venId (opcional) por último. `eh_mes_sel` separa as duas séries
    // sem duas queries.
    const params: any[] = [periodo.ini, periodo.fimExcl, iniAnt, fimAntExcl];
    let venWhere = "";
    venWhere = await pedidoAutoriaClause(req, params, "p");

    // `valor` SEM arredondar aqui (só ::numeric, pra vir como string precisa —
    // mesmo motivo de sempre, evitar o float do driver). NÃO arredondar por
    // DIA: arredondar cada sub-soma a 2 casas e DEPOIS somar os arredondados
    // pode fechar o mês 1 centavo diferente do ROUND(SUM(tudo)) que o
    // /bi/home/desempenho faz de UMA VEZ SÓ sobre o período inteiro (provado
    // no lab com janeiro/2026: acumulado-por-dia-arredondado fechava
    // R$5.425.795,10 contra R$5.425.795,09 do desempenho — 1 centavo de
    // deriva). Por isso acumulamos sempre o valor EXATO (sem arredondar) e só
    // arredondamos na SAÍDA (linha abaixo) — o último `acumulado` do mês bate
    // centavo a centavo com `vendas_mes.valor` do desempenho.
    const result = await query<{
      eh_mes_sel: boolean;
      dia: number;
      valor: string;
      pecas: string;
      pedidos: string;
    }>(
      `
      WITH dia_valor AS (
        SELECT
          (p.ped_data >= $1::date AND p.ped_data < $2::date) AS eh_mes_sel,
          EXTRACT(DAY FROM p.ped_data)::int AS dia,
          SUM(i.ite_totliquido)::numeric AS valor,
          COALESCE(SUM(i.ite_quant), 0) AS pecas
        FROM pedidos p
        JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
        WHERE p.ped_situacao IN ('P','F') AND p.ped_data IS NOT NULL
          AND (
            (p.ped_data >= $1::date AND p.ped_data < $2::date)
            OR (p.ped_data >= $3::date AND p.ped_data < $4::date)
          )
          ${venWhere}
        GROUP BY 1, 2
      ),
      -- J1: pedidos por dia contados NA TABELA DE PEDIDOS (contar DISTINCT sobre as linhas de item
      -- custou +60% de tempo). EXISTS = só pedido com item, o mesmo efeito do JOIN acima; o pedido tem
      -- UMA data, então a soma diária fecha o mês. COUNT(*) basta: a PK de pedidos é
      -- (ped_pedido, ped_industria), cada linha é um pedido distinto.
      dia_pedidos AS (
        SELECT
          (p.ped_data >= $1::date AND p.ped_data < $2::date) AS eh_mes_sel,
          EXTRACT(DAY FROM p.ped_data)::int AS dia,
          COUNT(*) AS pedidos
        FROM pedidos p
        WHERE p.ped_situacao IN ('P','F') AND p.ped_data IS NOT NULL
          AND (
            (p.ped_data >= $1::date AND p.ped_data < $2::date)
            OR (p.ped_data >= $3::date AND p.ped_data < $4::date)
          )
          AND EXISTS (SELECT 1 FROM itens_ped i WHERE i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria)
          ${venWhere}
        GROUP BY 1, 2
      )
      SELECT v.eh_mes_sel, v.dia, v.valor, v.pecas, COALESCE(d.pedidos, 0) AS pedidos
      FROM dia_valor v
      LEFT JOIN dia_pedidos d ON d.eh_mes_sel = v.eh_mes_sel AND d.dia = v.dia
    `,
      params,
    );

    const porDiaSel = new Map<number, number>();
    const porDiaAnt = new Map<number, number>();
    // Aditivo (J1): peças e pedidos por dia (um pedido tem UMA data → a soma diária fecha o mês).
    const pecasDiaSel = new Map<number, number>();
    const pecasDiaAnt = new Map<number, number>();
    const pedDiaSel = new Map<number, number>();
    const pedDiaAnt = new Map<number, number>();
    for (const r of result.rows) {
      (r.eh_mes_sel ? porDiaSel : porDiaAnt).set(r.dia, Number(r.valor));
      (r.eh_mes_sel ? pecasDiaSel : pecasDiaAnt).set(r.dia, Number(r.pecas));
      (r.eh_mes_sel ? pedDiaSel : pedDiaAnt).set(r.dia, Number(r.pedidos));
    }

    const dias: {
      dia: number;
      valor: number;
      acumulado: number;
      pecas: number;
      pecas_acumulado: number;
      pedidos: number;
      pedidos_acumulado: number;
    }[] = [];
    let acumuladoExato = 0;
    let pecasAcum = 0;
    let pedidosAcum = 0;
    for (let d = 1; d <= diasMostrar; d++) {
      const valorExato = porDiaSel.get(d) ?? 0;
      acumuladoExato += valorExato;
      const pecasDia = pecasDiaSel.get(d) ?? 0;
      const pedidosDia = pedDiaSel.get(d) ?? 0;
      pecasAcum += pecasDia;
      pedidosAcum += pedidosDia;
      dias.push({
        dia: d,
        valor: Math.round(valorExato * 100) / 100,
        acumulado: Math.round(acumuladoExato * 100) / 100,
        pecas: pecasDia,
        pecas_acumulado: pecasAcum,
        pedidos: pedidosDia,
        pedidos_acumulado: pedidosAcum,
      });
    }

    // Mês anterior — SEMPRE inteiro (não usa diasMostrar; já é história fechada).
    const diasNoMesAnt = daysBetweenUTC(iniAnt, fimAntExcl);
    const diasAnt: {
      dia: number;
      acumulado: number;
      pecas_acumulado: number;
      pedidos_acumulado: number;
    }[] = [];
    let acumuladoAntExato = 0;
    let pecasAntAcum = 0;
    let pedidosAntAcum = 0;
    for (let d = 1; d <= diasNoMesAnt; d++) {
      acumuladoAntExato += porDiaAnt.get(d) ?? 0;
      pecasAntAcum += pecasDiaAnt.get(d) ?? 0;
      pedidosAntAcum += pedDiaAnt.get(d) ?? 0;
      diasAnt.push({
        dia: d,
        acumulado: Math.round(acumuladoAntExato * 100) / 100,
        pecas_acumulado: pecasAntAcum,
        pedidos_acumulado: pedidosAntAcum,
      });
    }

    // Meta — MESMA definição do homeDesempenhoHandler (`metaDaCasa`: indústrias ativas com meta no
    // ano, F5 P-3): só o master recebe alvo agregado; REP escopado fica null (não inventa rateio).
    let metaAlvo: number | null = null;
    if (await podeVerMeta(req)) {
      const m = await metaDaCasa(periodo, await tenantMaxPedData());
      metaAlvo = m && m.alvo > 0 ? Math.round(m.alvo * 100) / 100 : null;
    }

    res.json({
      success: true,
      dias,
      mes_anterior: { ano: mesAnt.ano, mes: mesAnt.mes, dias: diasAnt },
      meta_alvo: metaAlvo,
      periodo: periodoOut,
      // Aditivo (20/11/2026): a corrida do mês e o insight, por métrica — a tela só exibe.
      corrida: corridaDoMes({
        dias,
        mes_anterior: { mes: mesAnt.mes, dias: diasAnt },
        meta_alvo: metaAlvo,
        periodo: periodoOut,
      }),
    });
  } catch (e: any) {
    console.error("❌ [BI] home/evolucao-diaria:", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}

// ════════════════════════════════════════════════════════════════════
// Cache dos vitais da home
// ════════════════════════════════════════════════════════════════════

/**
 * Cache curto (60 s) de desempenho, carteira e movimentos. Mesma peça do painel
 * (`lembrar`: 60 s por chave e consultas simultâneas iguais dividem a mesma). Chave = rota + tenant + QUEM pede (escopo
 * de carteira: usuário, perfil, modo pessoal) + período pedido + o dia (o "mês corrente" e o truncamento viram à
 * meia-noite). Só entra no cache resposta 200 com `success` — erro ou resposta degradada sempre recalcula.
 */
function chaveDaTela(nome: string, req: Request): string {
  const u = req.user as any;
  const hoje = new Date();
  const dia = `${hoje.getFullYear()}-${pad2(hoje.getMonth() + 1)}-${pad2(hoje.getDate())}`;
  const q = (k: string) =>
    typeof req.query[k] === "string" ? req.query[k] : "";
  return [
    "home",
    nome,
    u?.schema ?? "",
    u?.cnpj ?? u?.empresaId ?? "",
    u?.userId ?? "",
    u?.role ?? "",
    (req as any).escopoPessoal === true ? "p" : "",
    q("ano"),
    q("mes"),
    dia,
  ].join("|");
}

const respostaBoa = (r: { status: number; body: any }) =>
  r.status === 200 && r.body?.success === true;

export const calcularDesempenho = (req: Request) =>
  lembrar(
    chaveDaTela("desempenho", req),
    () => chamarHandler(desempenhoBruto, req),
    respostaBoa,
  );
export const calcularCarteira = (req: Request) =>
  lembrar(
    chaveDaTela("carteira", req),
    () => chamarHandler(carteiraBruto, req),
    respostaBoa,
  );
export const calcularMovimentos = (req: Request) =>
  lembrar(
    chaveDaTela("movimentos", req),
    () => chamarHandler(movimentosBruto, req),
    respostaBoa,
  );

function comoHandler(
  calcular: (req: Request) => Promise<{ status: number; body: any }>,
) {
  return async (req: Request, res: Response): Promise<void> => {
    const r = await calcular(req);
    res.status(r.status).json(r.body);
  };
}
export const homeDesempenhoHandler = comoHandler(calcularDesempenho);
export const homeCarteiraHandler = comoHandler(calcularCarteira);
export const homeMovimentosHandler = comoHandler(calcularMovimentos);

/** Roda um handler `/bi/home/*` sem rede e devolve o que ele responderia (status + corpo). */
async function chamarHandler(
  handler: (req: Request, res: Response) => Promise<void>,
  req: Request,
): Promise<{ status: number; body: any }> {
  const r: { status: number; body: any } = { status: 200, body: null };
  const falso = {
    status(c: number) {
      r.status = c;
      return falso;
    },
    json(b: unknown) {
      r.body = b;
      return falso;
    },
  };
  await handler(req, falso as unknown as Response);
  return r;
}

// ════════════════════════════════════════════════════════════════════
// GET /bi/radar-vendas
// ════════════════════════════════════════════════════════════════════
export async function radarVendasHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);

    if (!isMaster && venId === null) {
      // REP sem vendedor vinculado — fila vazia, não é erro (mesmo contrato do CRM Radar).
      res.json({
        success: true,
        data: [],
        total: 0,
        kpis: {
          clientes_em_risco: 0,
          oportunidade_total: 0,
          marcas_adormecidas: 0,
        },
        frase_iris: null,
        golpes: { marca: null, unica: null },
      });
      return;
    }

    const params: any[] = [];
    /* 🔒 CARTEIRA = cadastro do cliente (`cli_vendedor`), não autoria do pedido (Hamilton): o histórico e a fila
       nascem recortados pelos CLIENTES do operador, com as compras deles de qualquer autor. */
    const rosterRadar = await carteiraClienteClause(
      req,
      params,
      "cc.cli_vendedor",
    );
    const venWhere = rosterRadar
      ? `AND p.ped_cliente IN (SELECT cc.cli_codigo FROM clientes cc WHERE TRUE${rosterRadar})`
      : "";

    // Query canônica do SCORE — porte literal de radar-de-vendas-analise.md §1.5, só
    // acrescentando (a) o escopo por vendedor dentro da CTE `v` (histórico e
    // elegibilidade já nascem recortados pela carteira do REP, não filtrados depois) e
    // (b) os campos de identificação de cliente/indústria que o contrato do endpoint exige.
    const result = await query<{
      cli_codigo: number;
      cli_nome: string;
      cli_nomred: string;
      cli_cidade: string;
      cli_uf: string;
      cli_fone1: string;
      for_codigo: number;
      industria_nome: string;
      dias_parado: number;
      valor_recuperavel: string;
      score: string;
      qtd_ped_marca: number;
      freq_dias: string | null;
      ultima_compra_marca: string;
      cli_fone3: string | null;
      ultima_compra_cliente: string;
      outras_marcas_em_dia: number;
    }>(
      `
      WITH v AS (
        SELECT p.ped_cliente cli, p.ped_industria ind, p.ped_pedido ped, p.ped_data dt, i.ite_totliquido val
        FROM pedidos p
        JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
        -- nunca depois de hoje: pedido com data futura deslocaria a régua de recência (F5 P-7)
        WHERE p.ped_situacao IN ('P','F') AND p.ped_data IS NOT NULL AND p.ped_data <= CURRENT_DATE
        ${venWhere}
      ),
      mx AS (SELECT MAX(dt) d FROM v),
      ult_cli AS (SELECT cli, MAX(dt) ult FROM v GROUP BY cli),
      ci AS (
        SELECT cli, ind, MAX(dt) ult_marca, MIN(dt) primeira,
               COUNT(DISTINCT ped) qtd_ped, SUM(val) valor_hist
        FROM v GROUP BY cli, ind
      ),
      ci2 AS (
        SELECT ci.*,
               ((SELECT d FROM mx) - ult_marca)::int AS dias_parado,
               CASE WHEN qtd_ped > 1
                    THEN GREATEST(1, ROUND((ult_marca - primeira)::numeric / NULLIF(qtd_ped - 1, 0), 0))
                    ELSE NULL END AS freq_dias,
               (valor_hist / NULLIF(qtd_ped, 0)) AS ticket
        FROM ci
      )
      SELECT
        c.cli_codigo, c.cli_nome, c.cli_nomred, c.cli_cidade, c.cli_uf, c.cli_fone1,
        f.for_codigo, f.for_nomered AS industria_nome,
        ci2.dias_parado,
        ROUND(ci2.valor_hist::numeric, 2) AS valor_recuperavel,
        CASE WHEN ci2.freq_dias IS NULL THEN ROUND(ci2.valor_hist::numeric, 2)
             ELSE ROUND((ci2.ticket * LEAST(${CAP_CICLOS}, GREATEST(1, FLOOR(ci2.dias_parado / ci2.freq_dias))))::numeric, 2)
        END AS score,
        ci2.qtd_ped AS qtd_ped_marca,
        ci2.freq_dias,
        ci2.ult_marca AS ultima_compra_marca,
        -- ADITIVOS (melhoria do Radar, 03/11/2026): nenhum campo acima mudou. Contato do
        -- WhatsApp (regra firmada: Ligar = fone1, WhatsApp = fone3, sem um cair no outro),
        -- última compra do cliente em QUALQUER marca (texto AAAA-MM-DD, sem fuso) e
        -- quantas OUTRAS marcas ativas ele ainda compra em dia (a venda cruzada).
        c.cli_fone3,
        to_char(uc.ult, 'YYYY-MM-DD') AS ultima_compra_cliente,
        (SELECT COUNT(*)::int
           FROM ci2 o
           JOIN fornecedores fo ON fo.for_codigo = o.ind
          WHERE o.cli = ci2.cli AND o.ind <> ci2.ind
            AND o.ult_marca >= mx.d - INTERVAL '${MARCA_LARGADA_DIAS} days'
            AND ${industriaAtivaSQL("fo")}) AS outras_marcas_em_dia
      FROM ci2
      JOIN ult_cli uc ON uc.cli = ci2.cli
      CROSS JOIN mx
      JOIN clientes c ON c.cli_codigo = ci2.cli
      JOIN fornecedores f ON f.for_codigo = ci2.ind
      WHERE uc.ult >= mx.d - INTERVAL '${CLIENTE_ATIVO_DIAS} days'
        AND ci2.ult_marca < mx.d - INTERVAL '${MARCA_LARGADA_DIAS} days'
        AND ${clienteAtivoSQL("c")}
        AND ${industriaAtivaSQL("f")}
      ORDER BY score DESC
    `,
      params,
    );

    const rows = result.rows;

    // KPIs derivados da própria fila (n pequeno — nunca mais que algumas centenas de
    // pares — computar em JS é mais simples e igualmente correto que outro round-trip).
    const clientesEmRisco = new Set(rows.map((r) => r.cli_codigo)).size;
    const oportunidadeTotal = rows.reduce((acc, r) => acc + Number(r.score), 0);

    res.json({
      success: true,
      total: rows.length,
      kpis: {
        clientes_em_risco: clientesEmRisco,
        oportunidade_total: Math.round(oportunidadeTotal * 100) / 100,
        marcas_adormecidas: rows.length,
      },
      // ADITIVOS (20/11/2026, contas ao servidor): `posicao`/`ticket_estimado`/`razao_ritmo` por linha, `frase_iris` e
      // `golpes` (Plano de ataque) — a tela só exibe; ver radarVendas.derivados.ts. Nenhum campo antigo mudou.
      ...derivadosDoRadar(rows),
    });
  } catch (e: any) {
    console.error("❌ [BI] radar-vendas:", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /bi/iris-descobriu — "IRIS descobriu", Fase 1 (backend V2-nativo, 2026-07-07):
// os DETECTORES — a camada de SINAIS (o "caldeirão"). Cada função abaixo é um
// detector determinístico e read-only que porta a lógica que o Fable PROVOU contra
// o dado real (corpus/referencia/bi-projetos/insights-invisiveis-fable.md — a
// espec, com query de prova por insight). Aqui é SÓ o dado + peso — NUNCA
// narrativa/frase pronta: quem decide o que contar hoje, em que ordem, e REDIGE
// com voz própria é a IRIS-LLM (Fase 2, `iris-descobriu-brief.md` §2), fora
// desta missão.
//
// Fato canônico `vendas` (o mesmo do resto do arquivo): junção COMPOSTA
// (ite_pedido,ite_industria)=(ped_pedido,ped_industria), valor=SUM(ite_totliquido),
// só ped_situacao IN ('P','F'), grão/recência via ped_data. LEI: nunca "comissão";
// desconto/margem NÃO entram em nada abaixo (vetados por Hamilton — política da
// indústria, não desempenho do REP; `insights-invisiveis-fable.md` cabeçalho).
//
// REGRA CRÍTICA DE DOMÍNIO (meta-achado do Fable): o relógio de recompra/abandono
// bate por REDE (clientes.cli_redeloja), não por CNPJ — sem colapsar filiais, a
// IRIS repete o mesmo aviso pra cada loja da mesma rede e vira spam (a 1ª rodada
// do relógio devolveu 23 "clientes" que eram 1 grupo comprando junto). Todo
// detector de recência/ciclo/abandono abaixo agrupa por
// `COALESCE(NULLIF(TRIM(cli_redeloja),''),'CLI:'||cli_codigo)` — cliente sem rede
// vira "rede de 1 loja só" (fallback honesto, não um caso especial).
// ════════════════════════════════════════════════════════════════════

export type SinalTipo =
  | "marca_largada_semana"
  | "rede_sangrando"
  | "relogio_vencido"
  | "recorde_concentracao"
  | "coach_dado";

export interface SinalIrisDescobriu {
  id: string;
  tipo: SinalTipo;
  peso: number;
  titulo_dado: string;
  entidade: {
    tipo: "rede" | "cliente" | "carteira";
    id: string | number;
    nome: string;
    cidade?: string | null;
    uf?: string | null;
  };
  valor_rs?: number;
  campos: Record<string, unknown>;
}

// Série "densa" — 2025-01 em diante: corte por data fixa. Decisão firmada (Hamilton, 22/10/2026): pedidos anteriores a 2025
// não são necessários. (Não há conceito de "carga histórica": os pedidos de 31/12 são pedidos comuns.) Ver
// insights-invisiveis-fable.md, cabeçalho "Honestidade sobre a série".
const SERIE_DENSA_INICIO = "2025-01-01";

// marca_largada_semana — generaliza os insights #1 (Minas Peças largou 4 marcas
// na mesma semana) E #3 (BROSOL morreu na rede REAL inteira): os dois são o
// MESMO padrão — uma entidade (rede ou cliente-sem-rede) que abandona ≥N marcas
// dentro de uma janela curta, enquanto continua comprando outra(s). Janela de
// simultaneidade e mínimo de marcas mortas juntas pra soar como PADRÃO, não
// coincidência. MARCA_LARGADA_DIAS/CLIENTE_ATIVO_DIAS já existem acima (mesma
// régua do Radar de Vendas — reuso, não duplica constante).
const JANELA_ABANDONO_SIMULTANEO_DIAS = 10;
const MIN_MARCAS_ABANDONO_SIMULTANEO = 2;

// rede_sangrando — mesmos limiares do insight #2 (Âncora -42%): queda real
// (>25%), rede ainda comprando (≤45d — "parece tudo bem"), histórico com base
// mínima (≥180d, senão "queda" é só ruído de série curta), piso de R$/mês pra
// não alarmar sangria irrelevante.
const SANGRIA_QUEDA_PCT_MIN = 25;
const SANGRIA_AINDA_COMPRA_DIAS = 45;
const SANGRIA_BASE_DIAS_MIN = 180;
const SANGRIA_BASE_MES_MIN_RS = 15_000;

// relogio_vencido — mesmos limiares do insight #5: só ciclos com ≥5 batidas
// (senão "ciclo médio" é ruído de amostra pequena) e desvio-padrão ≤ ciclo médio
// (senão não é ritmo, é bagunça); "vencido" = entre 1x e CAP_CICLOS (3x, já
// existe acima — reuso) o ciclo.
const RELOGIO_MIN_BATIDAS = 5;

// recorde_concentracao — teto/escala de dinheiro pro score do mês recorde.
const RECORDE_VALOR_TETO_RS = 2_000_000;

// coach_dado — pisos pra não alarmar gap irrelevante (poucos R$ ou poucos itens).
const COACH_VALOR_MIN_RS = 5_000;
const COACH_PCT_MIN = 10; // % mínimo de gap (em valor ou em contagem) pra virar sinal

/**
 * peso = surpresa × dinheiro × urgência (o "fator-vício", `iris-descobriu-brief.md`
 * §2) — os 3 fatores já vêm normalizados 0-100 do detector; aqui viram frações
 * 0-1 e SE MULTIPLICAM (não é média). De propósito: um sinal só pesa alto quando
 * os TRÊS fatores são altos — 1 fator fraco já derruba o peso, fiel ao padrão
 * "ALTO/ALTO/ALTO" que separou (na mineração do Fable) os insights que
 * sobreviveram dos que não sobreviveram ao dado real. É heurística simples e
 * honesta pra RANQUEAR o caldeirão — o juízo fino de "o que contar hoje" é da
 * IRIS-LLM (Fase 2), não deste detector.
 */
function pesoSinal(
  surpresa: number,
  dinheiro: number,
  urgencia: number,
): number {
  const fracao = (surpresa / 100) * (dinheiro / 100) * (urgencia / 100);
  return Math.max(0, Math.min(100, Math.round(fracao * 100)));
}

/** Normaliza R$ pra 0-100 num teto configurável — satura em 100 (1 outlier gigante não quebra a escala). */
function scoreDinheiro(valorRs: number, tetoRs: number): number {
  return Math.max(0, Math.min(100, Math.round((valorRs / tetoRs) * 100)));
}

/**
 * Escopo de REP pelo CADASTRO do cliente (`clientes.cli_vendedor` = carteira, regra do Hamilton), não pela autoria
 * do pedido (`ped_vendedor`, que mistura ven_codigo × ven_codusu). Só quando há escopo de REP; empurra o param.
 */
function venWhereClause(
  venId: number | null,
  params: unknown[],
  alias = "p",
): string {
  if (venId === null) return "";
  params.push(venId);
  return `AND ${alias}.ped_cliente IN (SELECT cc.cli_codigo FROM clientes cc WHERE cc.cli_vendedor = $${params.length})`;
}

/** Nome curto de indústria (for_nomered) por código — 1 lookup leve, reusado por vários detectores. */
async function mapaIndustrias(): Promise<Map<number, string>> {
  const r = await query<{ for_codigo: number; for_nomered: string }>(
    "SELECT for_codigo, for_nomered FROM fornecedores",
  );
  return new Map(r.rows.map((x) => [x.for_codigo, x.for_nomered]));
}

/**
 * `MAX(ped_data)` ESCOPADO por vendedor (versão de `tenantMaxPedData`, acima,
 * que é tenant-wide) — usado só pelo detector `recorde_concentracao` pra saber
 * se o último mês da série do PRÓPRIO escopo já fechou.
 */
async function scopedMaxPedData(venId: number | null): Promise<string | null> {
  const params: unknown[] = [];
  const venWhere = venWhereClause(venId, params);
  const r = await query<{ d: string | null }>(
    `
    SELECT (${ultimaDataDeVendaSQL(`p.ped_situacao IN ('P','F') AND p.ped_data <= CURRENT_DATE ${venWhere}`)})::text AS d
  `,
    params,
  );
  return r.rows[0]?.d ?? null;
}

// ── Detector 1: marca_largada_semana ───────────────────────────────────────────
async function detectarMarcaLargadaSemana(
  venId: number | null,
): Promise<SinalIrisDescobriu[]> {
  const params: unknown[] = [];
  const venWhere = venWhereClause(venId, params);

  const r = await query<{
    rede: string;
    marcas: number;
    primeira_queda: string;
    ultima_queda: string;
    valor_total: string;
    inds: number[];
    rep_cli: number;
    cli_nomred: string | null;
    cli_cidade: string | null;
    cli_uf: string | null;
    dias_desde_queda: number;
  }>(
    `
    WITH base AS (
      SELECT p.ped_cliente cli, p.ped_industria ind, p.ped_data dt, i.ite_totliquido val,
             COALESCE(NULLIF(TRIM(c.cli_redeloja), ''), 'CLI:' || c.cli_codigo) rede
      FROM pedidos p
      JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
      JOIN clientes c ON c.cli_codigo = p.ped_cliente
      -- par cliente×indústria (a marca abandonada precisa estar VIVA pra soar como
      -- abandono real — senão é a AUTOIMPACT: marca aposentada de propósito virando ruído).
      JOIN fornecedores fi ON fi.for_codigo = p.ped_industria
      WHERE p.ped_situacao IN ('P','F') AND p.ped_data IS NOT NULL
        AND ${excluiInativoSQL("c")}
        AND ${clienteAtivoSQL("c")}
        AND ${industriaAtivaSQL("fi")}
        ${venWhere}
    ),
    mx AS (SELECT MAX(dt) d FROM base),
    rede_ind AS (
      SELECT rede, ind, MAX(dt) ult_marca,
             SUM(val) FILTER (WHERE dt >= (SELECT d FROM mx) - INTERVAL '365 days') v12m
      FROM base GROUP BY rede, ind
    ),
    marcado AS (
      SELECT rede, ind, ult_marca, COALESCE(v12m, 0) v12m,
             ((SELECT d FROM mx) - ult_marca)::int dias_parado
      FROM rede_ind
    ),
    -- marcas MORTAS (paradas há mais que a régua do Radar) dentro de cada rede.
    mortas AS (SELECT * FROM marcado WHERE dias_parado > ${MARCA_LARGADA_DIAS}),
    -- clusteriza por "gaps e ilhas": nova janela sempre que o intervalo entre 2
    -- quedas consecutivas (mesma rede, ordenadas por data) estoura a janela de
    -- simultaneidade — soma corrente de "começou grupo novo" vira o id do cluster.
    gaps AS (
      SELECT rede, ind, ult_marca, v12m,
             ult_marca - LAG(ult_marca) OVER (PARTITION BY rede ORDER BY ult_marca) gap
      FROM mortas
    ),
    grupos AS (
      SELECT rede, ind, ult_marca, v12m,
             SUM(CASE WHEN gap IS NULL OR gap > ${JANELA_ABANDONO_SIMULTANEO_DIAS} THEN 1 ELSE 0 END)
               OVER (PARTITION BY rede ORDER BY ult_marca ROWS UNBOUNDED PRECEDING) grp
      FROM gaps
    ),
    clusters AS (
      SELECT rede, grp, COUNT(*) marcas, MIN(ult_marca) primeira_queda, MAX(ult_marca) ultima_queda,
             SUM(v12m) valor_total, ARRAY_AGG(ind ORDER BY ult_marca) inds
      FROM grupos GROUP BY rede, grp
      HAVING COUNT(*) >= ${MIN_MARCAS_ABANDONO_SIMULTANEO}
    ),
    -- a entidade precisa CONTINUAR comprando algo (senão isto já é churn total,
    -- não "largou marcas específicas enquanto o resto sobrevive" — o insight #1
    -- só é invisível PORQUE o relatório comum vê "cliente ativo").
    sobrevive AS (SELECT DISTINCT rede FROM marcado WHERE dias_parado <= ${CLIENTE_ATIVO_DIAS})
    SELECT cl.rede, cl.marcas, cl.primeira_queda::text, cl.ultima_queda::text,
           ROUND(cl.valor_total::numeric, 2) AS valor_total, cl.inds,
           rep.rep_cli, c.cli_nomred, c.cli_cidade, c.cli_uf,
           ((SELECT d FROM mx) - cl.ultima_queda)::int AS dias_desde_queda
    FROM clusters cl
    JOIN sobrevive s ON s.rede = cl.rede
    JOIN LATERAL (SELECT MIN(cli) rep_cli FROM base b WHERE b.rede = cl.rede) rep ON true
    JOIN clientes c ON c.cli_codigo = rep.rep_cli
    ORDER BY cl.valor_total DESC
  `,
    params,
  );

  const industrias = await mapaIndustrias();

  return r.rows.map((row) => {
    const valor = Number(row.valor_total);
    const marcasNomes = row.inds.map((cod) => industrias.get(cod) ?? `#${cod}`);
    const dinheiro = scoreDinheiro(valor, 200_000);
    const urgencia = Math.max(
      0,
      Math.min(100, 100 - Math.round(row.dias_desde_queda / 3)),
    );
    const surpresa = Math.min(100, 60 + row.marcas * 10); // mais marcas caindo juntas = mais "como sabia?"
    const nome = row.cli_nomred ?? row.rede;
    return {
      id: `marca_largada_semana:${row.rede}:${row.primeira_queda}`,
      tipo: "marca_largada_semana" as const,
      peso: pesoSinal(surpresa, dinheiro, urgencia),
      titulo_dado: `${nome} largou ${row.marcas} marca(s) (${marcasNomes.join(", ")}) entre ${row.primeira_queda} e ${row.ultima_queda}`,
      entidade: {
        tipo: (row.rede.startsWith("CLI:") ? "cliente" : "rede") as
          "rede" | "cliente",
        id: row.rede,
        nome,
        cidade: row.cli_cidade,
        uf: row.cli_uf,
      },
      valor_rs: valor,
      campos: {
        marcas: row.marcas,
        marcas_nomes: marcasNomes,
        primeira_queda: row.primeira_queda,
        ultima_queda: row.ultima_queda,
        dias_desde_queda: row.dias_desde_queda,
      },
    };
  });
}

// ── Detector 2: rede_sangrando ─────────────────────────────────────────────────
// Porte literal do insight #2 (Fable) — média mensal ANTES dos últimos 90 dias
// (baseline) × média mensal DOS últimos 90 dias, colapsado por rede, só quando a
// rede ainda compra (não é churn — é sangria "em câmera lenta", o alarme que
// recência sozinha nunca dispara).
async function detectarRedeSangrando(
  venId: number | null,
): Promise<SinalIrisDescobriu[]> {
  const params: unknown[] = [SERIE_DENSA_INICIO];
  const venWhere = venWhereClause(venId, params);

  const r = await query<{
    rede: string;
    base_mes: string;
    mes_90d: string;
    delta_pct: string;
    ultima: string;
    rep_cli: number;
    cli_nomred: string | null;
    cli_cidade: string | null;
    cli_uf: string | null;
  }>(
    `
    WITH hoje AS (
      SELECT ${ultimaDataDeVendaSQL(`p.ped_situacao IN ('P','F') AND p.ped_data <= CURRENT_DATE ${venWhere}`)} AS h
    ),
    pf AS (
      SELECT COALESCE(NULLIF(TRIM(c.cli_redeloja), ''), 'CLI:' || c.cli_codigo) rede,
             c.cli_codigo cli_codigo, p.ped_data d, i.ite_totliquido v
      FROM pedidos p
      JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
      JOIN clientes c ON c.cli_codigo = p.ped_cliente
      WHERE p.ped_situacao IN ('P','F') AND p.ped_data >= $1::date
        AND ${excluiInativoSQL("c")}
        AND ${clienteAtivoSQL("c")}
        ${venWhere}
    ),
    mensal AS (
      SELECT rede,
             SUM(v) FILTER (WHERE d < (SELECT h FROM hoje) - 90) v_base,
             GREATEST(1, (((SELECT h FROM hoje) - 90 - MIN(d)))::int) dias_base,
             SUM(v) FILTER (WHERE d >= (SELECT h FROM hoje) - 90) v_90,
             MAX(d) ultima, MIN(cli_codigo) rep_cli
      FROM pf GROUP BY rede
    )
    SELECT m.rede,
           ROUND((m.v_base / m.dias_base * 30)::numeric, 0) AS base_mes,
           ROUND((COALESCE(m.v_90, 0) / 3)::numeric, 0) AS mes_90d,
           ROUND(((COALESCE(m.v_90, 0) / 3) / NULLIF(m.v_base / m.dias_base * 30, 0) * 100 - 100)::numeric, 0) AS delta_pct,
           m.ultima::text, m.rep_cli, c.cli_nomred, c.cli_cidade, c.cli_uf
    FROM mensal m
    JOIN clientes c ON c.cli_codigo = m.rep_cli
    WHERE m.v_base > 0 AND m.dias_base >= ${SANGRIA_BASE_DIAS_MIN}
      AND m.ultima >= (SELECT h FROM hoje) - ${SANGRIA_AINDA_COMPRA_DIAS}
      AND COALESCE(m.v_90, 0) / 3 < (1 - ${SANGRIA_QUEDA_PCT_MIN}::numeric / 100) * (m.v_base / m.dias_base * 30)
      AND m.v_base / m.dias_base * 30 > ${SANGRIA_BASE_MES_MIN_RS}
    ORDER BY (m.v_base / m.dias_base * 30 - COALESCE(m.v_90, 0) / 3) DESC
  `,
    params,
  );

  return r.rows.map((row) => {
    const baseMes = Number(row.base_mes);
    const mes90d = Number(row.mes_90d);
    const deltaPct = Number(row.delta_pct);
    const sangriaMes = Math.max(0, baseMes - mes90d);
    const nome = row.cli_nomred ?? row.rede;
    const dinheiro = scoreDinheiro(sangriaMes, 200_000);
    const urgencia = Math.max(0, Math.min(100, Math.abs(deltaPct) * 1.5)); // queda maior = mais urgente
    const surpresa = 85; // "mas ele comprou semana passada!" — contradiz o instinto de recência
    return {
      id: `rede_sangrando:${row.rede}`,
      tipo: "rede_sangrando" as const,
      peso: pesoSinal(surpresa, dinheiro, urgencia),
      titulo_dado: `${nome} caiu de R$ ${baseMes.toLocaleString("pt-BR")}/mês para R$ ${mes90d.toLocaleString("pt-BR")}/mês (${deltaPct}%) — última compra ${row.ultima}`,
      entidade: {
        tipo: (row.rede.startsWith("CLI:") ? "cliente" : "rede") as
          "rede" | "cliente",
        id: row.rede,
        nome,
        cidade: row.cli_cidade,
        uf: row.cli_uf,
      },
      valor_rs: sangriaMes,
      campos: {
        base_mes: baseMes,
        mes_90d: mes90d,
        delta_pct: deltaPct,
        sangria_mensal_rs: sangriaMes,
        ultima_compra: row.ultima,
      },
    };
  });
}

// ── Detector 3: relogio_vencido ────────────────────────────────────────────────
// Porte literal do insight #5 — o MOTOR da fila diária: ciclo médio de recompra
// por (rede, indústria), "vencido" quando o intervalo sem comprar já passou do
// ciclo (e ainda não passou de CAP_CICLOS vezes o ciclo — senão já é churn, não
// "atraso", campo do Radar de Vendas).
async function detectarRelogioVencido(
  venId: number | null,
): Promise<SinalIrisDescobriu[]> {
  const params: unknown[] = [SERIE_DENSA_INICIO];
  const venWhere = venWhereClause(venId, params);

  const r = await query<{
    rede: string;
    ind: number;
    n: number;
    ciclo_dias: string;
    dp: string;
    ultima: string;
    valor_evento: string;
    rep_cli: number;
    cli_nomred: string | null;
    cli_cidade: string | null;
    cli_uf: string | null;
    dias_sem: number;
    razao: string;
  }>(
    `
    WITH hoje AS (
      SELECT ${ultimaDataDeVendaSQL(`p.ped_situacao IN ('P','F') AND p.ped_data <= CURRENT_DATE ${venWhere}`)} AS h
    ),
    pf AS (
      SELECT COALESCE(NULLIF(TRIM(c.cli_redeloja), ''), 'CLI:' || c.cli_codigo) rede,
             c.cli_codigo cli_codigo, p.ped_industria ind, p.ped_data d, i.ite_totliquido v
      FROM pedidos p
      JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
      JOIN clientes c ON c.cli_codigo = p.ped_cliente
      -- par cliente×indústria — o bug AUTOIMPACT: marca INATIVADA de propósito não
      -- pode gerar "relógio vencido" (o cliente não largou nada, a marca é que morreu).
      JOIN fornecedores fi ON fi.for_codigo = p.ped_industria
      WHERE p.ped_situacao IN ('P','F') AND p.ped_data >= $1::date
        AND ${excluiInativoSQL("c")}
        AND ${clienteAtivoSQL("c")}
        AND ${industriaAtivaSQL("fi")}
        ${venWhere}
    ),
    eventos AS (
      SELECT rede, ind, d, SUM(v) valor, MIN(cli_codigo) rep_cli
      FROM pf GROUP BY rede, ind, d
    ),
    gaps AS (
      SELECT rede, ind, d, valor, rep_cli,
             d - LAG(d) OVER (PARTITION BY rede, ind ORDER BY d) gap
      FROM eventos
    ),
    ciclo AS (
      SELECT rede, ind,
             COUNT(*) FILTER (WHERE gap IS NOT NULL) n,
             ROUND(AVG(gap), 1) ciclo_dias, ROUND(STDDEV(gap), 1) dp,
             MAX(d) ultima, ROUND(AVG(valor)::numeric, 0) valor_evento,
             MIN(rep_cli) rep_cli
      FROM gaps GROUP BY rede, ind
      HAVING COUNT(*) FILTER (WHERE gap IS NOT NULL) >= ${RELOGIO_MIN_BATIDAS}
    )
    SELECT c.rede, c.ind, c.n, c.ciclo_dias::text, c.dp::text, c.ultima::text,
           c.valor_evento::text, c.rep_cli, cl.cli_nomred, cl.cli_cidade, cl.cli_uf,
           ((SELECT h FROM hoje) - c.ultima)::int AS dias_sem,
           ROUND((((SELECT h FROM hoje) - c.ultima)::numeric / NULLIF(c.ciclo_dias, 0)), 2)::text AS razao
    FROM ciclo c
    JOIN clientes cl ON cl.cli_codigo = c.rep_cli
    WHERE ((SELECT h FROM hoje) - c.ultima) BETWEEN c.ciclo_dias AND c.ciclo_dias * ${CAP_CICLOS}
      AND c.dp <= c.ciclo_dias
    ORDER BY c.valor_evento DESC
  `,
    params,
  );

  const industrias = await mapaIndustrias();

  return r.rows.map((row) => {
    const valorEvento = Number(row.valor_evento);
    const razao = Number(row.razao);
    const dinheiro = scoreDinheiro(valorEvento, 100_000);
    const urgencia = Math.max(0, Math.min(100, Math.round((razao - 1) * 50))); // razao 1→0, razao 3→100
    const surpresa = 65; // é o MOTOR da fila diária — menos "uau" pontual, mais precisão recorrente
    const industriaNome = industrias.get(row.ind) ?? `#${row.ind}`;
    const nome = row.cli_nomred ?? row.rede;
    return {
      id: `relogio_vencido:${row.rede}:${row.ind}`,
      tipo: "relogio_vencido" as const,
      peso: pesoSinal(surpresa, dinheiro, urgencia),
      titulo_dado: `${nome} compra ${industriaNome} a cada ${row.ciclo_dias}d (n=${row.n}) — está há ${row.dias_sem}d sem comprar (${razao}x o ciclo)`,
      entidade: {
        tipo: (row.rede.startsWith("CLI:") ? "cliente" : "rede") as
          "rede" | "cliente",
        id: row.rede,
        nome,
        cidade: row.cli_cidade,
        uf: row.cli_uf,
      },
      valor_rs: valorEvento,
      campos: {
        industria: industriaNome,
        industria_codigo: row.ind,
        ciclo_dias: Number(row.ciclo_dias),
        n_batidas: row.n,
        desvio_dias: Number(row.dp),
        dias_sem_comprar: row.dias_sem,
        razao_ciclo: razao,
        valor_por_batida: valorEvento,
      },
    };
  });
}

// ── Detector 4: recorde_concentracao ───────────────────────────────────────────
// Porte do insight #4 — só soa quando o mês MAIS RECENTE da série densa É o
// recorde de valor (a dopamina); junto, mede a participação da maior rede nos
// últimos 12 meses e a queda de positivação (nº de redes distintas) vs a média
// dos 6 meses anteriores (o alerta que o recorde sozinho esconde). 1 sinal por
// escopo (é um fato da CARTEIRA, não de um cliente/rede específico).
async function detectarRecordeConcentracao(
  venId: number | null,
): Promise<SinalIrisDescobriu[]> {
  const params: unknown[] = [SERIE_DENSA_INICIO];
  const venWhere = venWhereClause(venId, params);

  const serieResult = await query<{
    ano: number;
    mes: number;
    valor: string;
    redes: string;
  }>(
    `
    SELECT EXTRACT(YEAR FROM p.ped_data)::int ano, EXTRACT(MONTH FROM p.ped_data)::int mes,
           ROUND(SUM(i.ite_totliquido)::numeric, 2) valor,
           COUNT(DISTINCT COALESCE(NULLIF(TRIM(c.cli_redeloja), ''), 'CLI:' || c.cli_codigo)) redes
    FROM pedidos p
    JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
    JOIN clientes c ON c.cli_codigo = p.ped_cliente
    WHERE p.ped_situacao IN ('P','F') AND p.ped_data >= $1::date
      AND ${excluiInativoSQL("c")}
      ${venWhere}
    GROUP BY 1, 2
    ORDER BY 1, 2
  `,
    params,
  );

  if (serieResult.rows.length < 2) return []; // série curta demais pra falar em "recorde"

  let meses = serieResult.rows.map((row) => ({
    ano: row.ano,
    mes: row.mes,
    valor: Number(row.valor),
    redes: Number(row.redes),
  }));

  // A ÚLTIMA linha da série quase sempre é o mês EM ANDAMENTO (poucos dias de
  // dado, valor baixo por definição) — provado ao vivo: em 2026-07-07 a série
  // trazia jul/26=R$17k (7 dias) atrás de jun/26=R$3,23mi (mês fechado, o
  // recorde real). Sem este corte, "isRecorde" quase NUNCA dispara em dado
  // vivo. Mesmo raciocínio de `resolveMesReferencia` (linha ~84 acima), só que
  // ESCOPADO por vendedor (aquela função é tenant-wide) — por isso não a
  // reusamos direto: descartamos o último mês da série SE ele for exatamente o
  // mês do MAX(ped_data) deste escopo E esse mês não estiver fechado.
  const maxDataEscopo = await scopedMaxPedData(venId);
  if (maxDataEscopo) {
    const [anoMax, mesMax] = maxDataEscopo.split("-").map(Number);
    const mesFechado = maxDataEscopo === fimMesInclusive(anoMax, mesMax);
    if (!mesFechado) {
      meses = meses.filter((m) => !(m.ano === anoMax && m.mes === mesMax));
    }
  }
  if (meses.length < 2) return [];

  const ultimo = meses[meses.length - 1];
  const recorde = meses.reduce((best, m) => (m.valor > best.valor ? m : best));
  const isRecorde = ultimo.ano === recorde.ano && ultimo.mes === recorde.mes;
  if (!isRecorde) return []; // só soa quando o ÚLTIMO mês FECHADO da série densa É o recorde

  const anteriores = meses.slice(
    Math.max(0, meses.length - 7),
    meses.length - 1,
  );
  const redesMediaAnterior =
    anteriores.length > 0
      ? anteriores.reduce((acc, m) => acc + m.redes, 0) / anteriores.length
      : ultimo.redes;

  // janela de 12 meses terminando no mês recorde — participação da maior rede.
  let mIni = ultimo.mes - 11;
  let aIni = ultimo.ano;
  while (mIni <= 0) {
    mIni += 12;
    aIni -= 1;
  }
  const concParams: unknown[] = [
    iniMes(aIni, mIni),
    fimMesExcl(ultimo.ano, ultimo.mes),
  ];
  const concVenWhere = venWhereClause(venId, concParams);
  const concResult = await query<{
    rede: string;
    valor: string;
    rep_cli: number;
  }>(
    `
    SELECT COALESCE(NULLIF(TRIM(c.cli_redeloja), ''), 'CLI:' || c.cli_codigo) rede,
           ROUND(SUM(i.ite_totliquido)::numeric, 2) valor, MIN(c.cli_codigo) rep_cli
    FROM pedidos p
    JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
    JOIN clientes c ON c.cli_codigo = p.ped_cliente
    WHERE p.ped_situacao IN ('P','F') AND p.ped_data >= $1::date AND p.ped_data < $2::date
      AND ${excluiInativoSQL("c")}
      AND ${clienteAtivoSQL("c")}
      ${concVenWhere}
    GROUP BY 1
    ORDER BY valor DESC
  `,
    concParams,
  );

  const totalConc = concResult.rows.reduce(
    (acc, row) => acc + Number(row.valor),
    0,
  );
  const topRede = concResult.rows[0];
  if (!topRede || totalConc <= 0) return [];

  const sharePct = Math.round((Number(topRede.valor) / totalConc) * 1000) / 10;
  const clienteRep = await query<{ cli_nomred: string | null }>(
    "SELECT cli_nomred FROM clientes WHERE cli_codigo = $1",
    [topRede.rep_cli],
  );
  const nomeTopRede = clienteRep.rows[0]?.cli_nomred ?? topRede.rede;

  const dinheiro = scoreDinheiro(ultimo.valor, RECORDE_VALOR_TETO_RS);
  const urgencia = Math.max(0, Math.min(100, Math.round(sharePct * 1.5)));
  const surpresa = 75; // dopamina (recorde) + alerta (concentração) juntos — o formato completo (§planta nº8)

  return [
    {
      id: `recorde_concentracao:${venId ?? "master"}:${ultimo.ano}-${ultimo.mes}`,
      tipo: "recorde_concentracao" as const,
      peso: pesoSinal(surpresa, dinheiro, urgencia),
      titulo_dado: `${MES_NOME[ultimo.mes - 1]}/${ultimo.ano} foi recorde (R$ ${ultimo.valor.toLocaleString("pt-BR")}) — mas ${nomeTopRede} sozinha é ${sharePct}% dos últimos 12 meses e a positivação (${ultimo.redes} redes) caiu vs a média anterior (${redesMediaAnterior.toFixed(1)})`,
      entidade: {
        tipo: "carteira" as const,
        id: venId ?? "master",
        nome: venId ? "Sua carteira" : "Carteira da empresa",
      },
      valor_rs: ultimo.valor,
      campos: {
        mes_recorde: `${ultimo.ano}-${String(ultimo.mes).padStart(2, "0")}`,
        valor_recorde: ultimo.valor,
        redes_positivadas: ultimo.redes,
        redes_media_historica: Math.round(redesMediaAnterior * 10) / 10,
        concentracao_top_rede_pct: sharePct,
        rede_top_nome: nomeTopRede,
      },
    },
  ];
}

// ── Detector 5: coach_dado ──────────────────────────────────────────────────────
// Porte do insight #8 — gap+ganho, NUNCA cobrança: mede buracos de cadastro no
// escopo do REP (nunca no catálogo/carteira inteiros de outro REP) e devolve o
// R$/contagem em jogo. Até 3 sub-sinais independentes (fora do catálogo / sem
// grupo / sem setor) — cada um só entra se passar o piso de relevância.
async function detectarCoachDado(
  venId: number | null,
): Promise<SinalIrisDescobriu[]> {
  const sinais: SinalIrisDescobriu[] = [];
  const scopeKey = venId ?? "master";
  const entidadeCarteira = {
    tipo: "carteira" as const,
    id: scopeKey,
    nome: venId ? "Sua carteira" : "Carteira da empresa",
  };

  // ── fora do catálogo: venda de item cujo (indústria, código normalizado) não existe no cad_prod ──
  {
    const params: unknown[] = [SERIE_DENSA_INICIO];
    const venWhere = venWhereClause(venId, params);
    const r = await query<{
      valor_fora: string | null;
      valor_total: string | null;
    }>(
      `
      WITH vendas AS (
        SELECT i.ite_industria ind, i.ite_codigonormalizado cod, i.ite_totliquido val
        FROM pedidos p
        JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
        WHERE p.ped_situacao IN ('P','F') AND p.ped_data >= $1::date
          ${venWhere}
      )
      SELECT
        ROUND(SUM(v.val) FILTER (WHERE cp.pro_id IS NULL)::numeric, 2) AS valor_fora,
        ROUND(SUM(v.val)::numeric, 2) AS valor_total
      FROM vendas v
      LEFT JOIN cad_prod cp ON cp.pro_industria = v.ind AND cp.pro_codigonormalizado = v.cod
    `,
      params,
    );
    const valorFora = Number(r.rows[0]?.valor_fora ?? 0);
    const valorTotal = Number(r.rows[0]?.valor_total ?? 0);
    const pct = valorTotal > 0 ? (valorFora / valorTotal) * 100 : 0;
    if (valorFora >= COACH_VALOR_MIN_RS && pct >= COACH_PCT_MIN) {
      sinais.push({
        id: `coach_dado:fora_catalogo:${scopeKey}`,
        tipo: "coach_dado",
        peso: pesoSinal(50, scoreDinheiro(valorFora, 500_000), 30),
        titulo_dado: `R$ ${valorFora.toLocaleString("pt-BR")} (${pct.toFixed(1)}%) da venda é de itens fora do Catálogo`,
        entidade: entidadeCarteira,
        valor_rs: valorFora,
        campos: {
          valor_fora_catalogo: valorFora,
          valor_total: valorTotal,
          pct_fora_catalogo: Math.round(pct * 10) / 10,
        },
      });
    }
  }

  // ── produtos sem grupo, dentro das indústrias que este escopo efetivamente vende ──
  {
    const params: unknown[] = [SERIE_DENSA_INICIO];
    const venWhere = venWhereClause(venId, params);
    const r = await query<{
      sem_grupo: string;
      total: string;
      valor_sem_grupo: string | null;
      valor_total: string | null;
    }>(
      `
      WITH escopo_industrias AS (
        SELECT DISTINCT p.ped_industria ind FROM pedidos p
        WHERE p.ped_situacao IN ('P','F') AND ${pedidoTemItensSQL("p")} ${venWhere}
      ),
      prod AS (
        SELECT cp.pro_id, cp.pro_industria, cp.pro_codigonormalizado, cp.pro_grupo
        FROM cad_prod cp JOIN escopo_industrias ei ON ei.ind = cp.pro_industria
      ),
      vendas_prod AS (
        SELECT i.ite_industria ind, i.ite_codigonormalizado cod, SUM(i.ite_totliquido) val
        FROM pedidos p
        JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
        WHERE p.ped_situacao IN ('P','F') AND p.ped_data >= $1::date
          ${venWhere}
        GROUP BY 1, 2
      )
      SELECT
        COUNT(*) FILTER (WHERE prod.pro_grupo IS NULL) AS sem_grupo,
        COUNT(*) AS total,
        ROUND(COALESCE(SUM(vp.val) FILTER (WHERE prod.pro_grupo IS NULL), 0)::numeric, 2) AS valor_sem_grupo,
        ROUND(COALESCE(SUM(vp.val), 0)::numeric, 2) AS valor_total
      FROM prod
      LEFT JOIN vendas_prod vp ON vp.ind = prod.pro_industria AND vp.cod = prod.pro_codigonormalizado
    `,
      params,
    );
    const row = r.rows[0];
    const semGrupo = Number(row?.sem_grupo ?? 0);
    const total = Number(row?.total ?? 0);
    const valorSemGrupo = Number(row?.valor_sem_grupo ?? 0);
    const pct = total > 0 ? (semGrupo / total) * 100 : 0;
    if (total > 0 && pct >= COACH_PCT_MIN) {
      sinais.push({
        id: `coach_dado:sem_grupo:${scopeKey}`,
        tipo: "coach_dado",
        peso: pesoSinal(45, scoreDinheiro(valorSemGrupo, 500_000), 25),
        titulo_dado: `${semGrupo}/${total} produtos (${pct.toFixed(1)}%) sem GRUPO — R$ ${valorSemGrupo.toLocaleString("pt-BR")} de venda fora do cross-sell`,
        entidade: entidadeCarteira,
        valor_rs: valorSemGrupo,
        campos: {
          produtos_sem_grupo: semGrupo,
          produtos_total: total,
          valor_sem_grupo: valorSemGrupo,
          pct_sem_grupo: Math.round(pct * 10) / 10,
        },
      });
    }
  }

  // ── clientes sem SETOR, dentro da carteira deste escopo (exclui filial/estatística ignorada) ──
  {
    const params: unknown[] = [];
    const venWhere = venWhereClause(venId, params);
    const r = await query<{ sem_setor: string; total: string }>(
      `
      WITH carteira AS (
        SELECT DISTINCT p.ped_cliente cli FROM pedidos p
        WHERE p.ped_situacao IN ('P','F') AND ${pedidoTemItensSQL("p")} ${venWhere}
      )
      SELECT
        COUNT(*) FILTER (WHERE c.cli_setor_id IS NULL) AS sem_setor,
        COUNT(*) AS total
      FROM carteira ct
      JOIN clientes c ON c.cli_codigo = ct.cli
      WHERE ${excluiInativoSQL("c")}
    `,
      params,
    );
    const semSetor = Number(r.rows[0]?.sem_setor ?? 0);
    const total = Number(r.rows[0]?.total ?? 0);
    const pct = total > 0 ? (semSetor / total) * 100 : 0;
    if (total > 0 && pct >= COACH_PCT_MIN) {
      sinais.push({
        id: `coach_dado:sem_setor:${scopeKey}`,
        tipo: "coach_dado",
        peso: pesoSinal(45, 20, 20),
        titulo_dado: `${semSetor}/${total} clientes (${pct.toFixed(0)}%) sem SETOR — mapa de território cego`,
        entidade: entidadeCarteira,
        campos: {
          clientes_sem_setor: semSetor,
          clientes_total: total,
          pct_sem_setor: Math.round(pct * 10) / 10,
        },
      });
    }
  }

  return sinais;
}

/**
 * Roda os 5 detectores em paralelo e devolve o caldeirão ordenado por peso — a
 * MESMA lógica servida crua pelo `irisDescobriuHandler` (Fase 1) é reusada pelo
 * `irisDescobriuNarrarHandler` (Fase 2, abaixo) pra alimentar a IRIS-LLM. Extraído
 * pra função própria só pra não duplicar o `Promise.all`+sort em dois handlers —
 * as queries continuam vivendo nos detectores, nada mudou nelas.
 */
async function montarCaldeirao(
  venId: number | null,
): Promise<SinalIrisDescobriu[]> {
  const [
    marcaLargada,
    redeSangrando,
    relogioVencido,
    recordeConcentracao,
    coachDado,
  ] = await Promise.all([
    detectarMarcaLargadaSemana(venId),
    detectarRedeSangrando(venId),
    detectarRelogioVencido(venId),
    detectarRecordeConcentracao(venId),
    detectarCoachDado(venId),
  ]);

  return [
    ...marcaLargada,
    ...redeSangrando,
    ...relogioVencido,
    ...recordeConcentracao,
    ...coachDado,
  ].sort((a, b) => b.peso - a.peso);
}

export async function irisDescobriuHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);

    // `?ano=&mes=` só é validado/ecoado aqui (consistência de contrato com os
    // outros endpoints /bi/*) — os detectores NÃO recortam por esse período: o
    // caldeirão é sempre o estado ATUAL da carteira ("hoje" = MAX(ped_data) do
    // próprio escopo), mesmo precedente do radarVendasHandler (que também não
    // aceita período). Recortar "quem está sumindo AGORA" pra um mês passado não
    // faz sentido de produto; o campo fica pronto pra Fase 2 (IRIS-LLM) usar só
    // como rótulo, se um dia precisar.
    const parsed = parsePeriodoParams(req);
    if (!parsed.ok) {
      res.status(400).json(parsed.body);
      return;
    }
    const periodoOut = await periodoLabelOnly(parsed.override);

    if (!isMaster && venId === null) {
      // REP sem vendedor vinculado — caldeirão vazio, não é erro (mesmo contrato do Radar).
      res.json({ success: true, sinais: [], periodo: periodoOut });
      return;
    }

    const sinais = await montarCaldeirao(venId);

    res.json({ success: true, sinais, periodo: periodoOut });
  } catch (e: any) {
    console.error("❌ [BI] iris-descobriu:", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /bi/iris-descobriu/narrar — Fase 2 (backend V2-nativo, 2026-07-07): o
// CÉREBRO. Pega o topo do MESMO caldeirão acima (não duplica detector nenhum) e
// chama a IRIS-LLM (`iris-llm.ts`) pra CURAR os sinais mais marcantes e REDIGIR
// cada um como micro-história, na voz da IRIS — nunca template. Read-only no
// banco; a única "escrita" desta rota é a chamada HTTPS ao LLM (Claude Haiku).
// ════════════════════════════════════════════════════════════════════

// Quantos sinais do caldeirão (já ordenado por peso) vão pro LLM escolher/narrar.
// A IRIS-LLM decide quais 2-3 CONTAR hoje (brief §2/§3) — o backend só entrega o
// material bruto de onde ela escolhe; 6 dá folga sem virar prompt gigante.
const TOPO_CALDEIRAO_PARA_NARRAR = 6;

export async function irisDescobriuNarrarHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);

    const parsed = parsePeriodoParams(req);
    if (!parsed.ok) {
      res.status(400).json(parsed.body);
      return;
    }
    const periodoOut = await periodoLabelOnly(parsed.override);

    if (!isMaster && venId === null) {
      // Mesmo contrato do Radar/Fase 1: REP sem vínculo não é erro, é carteira vazia.
      res.json({
        success: true,
        narrativas: [],
        fallback: false,
        gerado_em: new Date().toISOString(),
        periodo: periodoOut,
      });
      return;
    }

    const caldeirao = await montarCaldeirao(venId);
    const topo = caldeirao.slice(0, TOPO_CALDEIRAO_PARA_NARRAR);

    const { narrativas: brutas, fallback } = await narrarSinais(topo);

    // O LLM só devolve id+texto — o dado concreto (valor_rs/entidade) pro front
    // mostrar AO LADO da história vem do sinal original do caldeirão, casado por id.
    const porId = new Map(topo.map((s) => [s.id, s]));
    const narrativas = brutas.flatMap((n) => {
      const sinal = porId.get(n.id);
      if (!sinal) return []; // LLM inventou/alterou um id — descarta em vez de mentir o dado
      return [
        {
          id: n.id,
          tipo: sinal.tipo,
          historia: n.historia,
          acao_label: n.acao_label,
          ferramenta: n.ferramenta,
          valor_rs: sinal.valor_rs,
          entidade: sinal.entidade,
        },
      ];
    });

    res.json({
      success: true,
      narrativas,
      fallback,
      gerado_em: new Date().toISOString(),
      periodo: periodoOut,
    });
  } catch (e: any) {
    console.error("❌ [BI] iris-descobriu/narrar:", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}

/* ============================================================================
   ACOMPANHAMENTO — dois rankings que ocupam o espaço dos cards vazios.

   ── Por que existem (Hamilton, 2026-08-28) ────────────────────────────────
   "Temos dois cards vazios ali abaixo… podemos movê-los para outro lugar e
   liberar o espaço para informações mais relevantes" → "acho que dois mapas
   de acompanhamentos.. um de vendas por industria e outra por grupo de
   lojas" → "tipo top 10, top20".

   ── O que a MEDIÇÃO mudou no desenho (e por quê) ──────────────────────────
   Medido antes de desenhar, sobre agosto/2026 do lab:

     INDÚSTRIAS     10 no total   top3 = 79%   top10 = 100%
     GRUPOS DE LOJA 67 no total   top3 = 58%   top10 =  78%

   "Top 10 de indústrias" é a LISTA INTEIRA — o REP só tem 10, e as três
   últimas somam R$ 12 mil. Chamar isso de ranking recortado seria mentir
   sobre o que o número é. Por isso o card de indústrias devolve TODAS (com
   a fatia de cada uma), decisão de Hamilton; o de grupos, aí sim, recorta.

   E o que a concentração revelou vale mais que a ordem: GRUPO REAL sozinho
   é R$ 2,2 mi de R$ 5,5 mi — 40% do mês, em 24 lojas. O REP já sabe quem é
   o maior; o que ele não vê é o QUANTO depende dele. Por isso todo ranking
   volta com `concentracao_top3_pct` — é a leitura que decide junto.

   ── Fidelidade ao número ──────────────────────────────────────────────────
   Soma `itens_ped.ite_totliquido` (não `ped_totalped`) e obedece o mesmo
   escopo/período do resto do painel, então bate com o KPI do topo. O V1 usa
   IN ('P','F'); aqui vai ('P','F') porque é o que o V2 usa em TODO o
   home — dois critérios na mesma tela seria pior que a diferença.
   ============================================================================ */
export async function homeAcompanhamentoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);

    const periodoResult = await resolvePeriodo(req);
    if (!periodoResult.ok) {
      res.status(400).json(periodoResult.body);
      return;
    }
    const periodo = periodoResult.periodo;
    const periodoOut = periodoParaResposta(periodo);

    const vazio = {
      success: true,
      industrias: [],
      grupos: [],
      concentracao_top3_pct: { industrias: null, grupos: null },
      total_periodo: 0,
      periodo: periodoOut,
    };

    // REP sem vínculo, ou tenant sem fato: listas vazias, não é erro.
    // Mesmo contrato dos outros cards do home.
    if ((!isMaster && venId === null) || !periodo) {
      res.json(vazio);
      return;
    }

    const params: any[] = [periodo.ini, periodo.fimExcl];
    let venWhere = "";
    venWhere = await pedidoAutoriaClause(req, params, "p");

    /* Uma passada só pelo fato, dois GROUP BY sobre ela. `ite_totliquido` é
       double no clone (defeito de tipo herdado) — o ::numeric é obrigatório
       antes de ROUND, senão o Postgres nem compila. */
    const sql = (dimensao: string, join: string, extraWhere = "") => `
      WITH base AS (
        SELECT ${dimensao} AS chave, i.ite_totliquido AS val,
               p.ped_pedido AS ped, p.ped_industria AS ind_ped, p.ped_cliente AS cli
        FROM pedidos p
        JOIN itens_ped i
          ON TRIM(i.ite_pedido) = TRIM(p.ped_pedido)
         AND i.ite_industria = p.ped_industria
        ${join}
        WHERE p.ped_situacao IN ('P','F')
          AND p.ped_data >= $1::date AND p.ped_data < $2::date
          ${venWhere} ${extraWhere}
      )
      SELECT chave AS nome,
             ROUND(SUM(val)::numeric, 2)::float8 AS valor,
             COUNT(DISTINCT (ped, ind_ped))::int AS pedidos,
             COUNT(DISTINCT cli)::int AS clientes
      FROM base
      WHERE chave IS NOT NULL
      GROUP BY chave
      ORDER BY SUM(val) DESC
    `;

    const [ind, gru] = await Promise.all([
      query<any>(
        sql(
          "COALESCE(NULLIF(BTRIM(f.for_nomered), ''), 'Indústria ' || p.ped_industria)",
          "LEFT JOIN fornecedores f ON f.for_codigo = p.ped_industria",
        ),
        params,
      ),
      query<any>(
        sql(
          "BTRIM(UPPER(cl.cli_redeloja))",
          "JOIN clientes cl ON cl.cli_codigo = p.ped_cliente",
          "AND cl.cli_redeloja IS NOT NULL AND BTRIM(cl.cli_redeloja) <> ''",
        ),
        params,
      ),
    ]);

    /* `total_periodo` sai das INDÚSTRIAS, não dos grupos: todo pedido tem
       indústria, mas 5% dos clientes estão sem rede preenchida (medido: 807
       de 852). Somar os grupos daria um total menor que o KPI do topo — e
       dois totais diferentes na mesma tela é o tipo de erro que custa
       confiança. Os grupos declaram a própria cobertura em separado. */
    const total = ind.rows.reduce((s, r) => s + Number(r.valor || 0), 0);
    const totalGrupos = gru.rows.reduce((s, r) => s + Number(r.valor || 0), 0);
    const top3 = (linhas: any[], base: number) =>
      base > 0
        ? Number(
            (
              (100 *
                linhas
                  .slice(0, 3)
                  .reduce((s, r) => s + Number(r.valor || 0), 0)) /
              base
            ).toFixed(1),
          )
        : null;

    res.json({
      success: true,
      // Indústrias: TODAS (são ~10 — recortar seria esconder o portfólio).
      industrias: ind.rows,
      // Grupos: top 20 (são 67; a cauda não cabe nem informa).
      grupos: gru.rows.slice(0, 20),
      grupos_total: gru.rows.length,
      concentracao_top3_pct: {
        industrias: top3(ind.rows, total),
        grupos: top3(gru.rows, totalGrupos),
      },
      total_periodo: total,
      /* Honestidade de cobertura: quanto do faturamento tem rede preenchida.
         Sem isto o REP compara a soma dos grupos com o KPI do topo e acha
         que falta dinheiro. */
      grupos_cobertura_pct:
        total > 0 ? Number(((100 * totalGrupos) / total).toFixed(1)) : null,
      periodo: periodoOut,
    });
  } catch (e: any) {
    console.error("❌ [BI/home-acompanhamento]", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}

/* ============================================================================
   POR QUE VARIOU — o card de CAUSA (DMAIC etapa A).

   ── O que ele responde, e por que não existia ─────────────────────────────
   O painel inteiro respondia "o QUÊ": vendeu X, caiu Y%, o maior é Z. Nenhum
   card respondia "POR QUÊ" — e o método é claro: ranking e série são
   DECOMPOSIÇÃO, não causa. Causa é dizer qual fator responde por quanto da
   variação.

   Medido no lab (agosto vs julho, comparação justa de 28 dias):
     delta total: R$ -251.406
     AMPRI:       R$ -231.497   →  92% da queda
     (e o resto do portfólio CRESCEU: WELLFAR +145k, URBA +121k)

   "Suas vendas caíram 4,4%" é sintoma. "A AMPRI caiu R$ 231 mil e é
   praticamente toda a sua queda — o resto cresceu" é causa, e muda a ligação
   que o REP faz hoje de manhã.

   ── A comparação é JUSTA por construção ───────────────────────────────────
   Os dois lados são truncados no mesmo dia do mês (mesma disciplina de
   `truncarComparativoAoMesmoDia`). Sem isso, TODA indústria apareceria caindo
   no dia 10 do mês — o card acusaria uma crise que é só o calendário.
   ============================================================================ */
export async function homePorQueVariouHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);
    const periodoResult = await resolvePeriodo(req);
    if (!periodoResult.ok) {
      res.status(400).json(periodoResult.body);
      return;
    }
    const periodo = periodoResult.periodo;

    const vazio = {
      success: true,
      delta_total: 0,
      atual: 0,
      anterior: 0,
      contribuintes: [],
      concentracao_pct: null as number | null,
      periodo: periodoParaResposta(periodo),
      base: null as string | null,
    };
    if ((!isMaster && venId === null) || !periodo || periodo.tipo !== "mes") {
      // Ano fechado não tem "mês anterior" — o card só existe para mês.
      res.json(vazio);
      return;
    }

    /* Janela anterior = mês imediatamente anterior, truncado no MESMO dia.
       Usa o dia do truncamento quando há (mês corrente); senão o mês inteiro. */
    const ant = mesAnterior(periodo.ano, periodo.mes!);
    const diaCorte = periodo.comparativoParcialAteDia ?? null;
    const ultimoDiaAnt = new Date(ant.ano, ant.mes, 0).getDate();
    const iniAnt = iniMes(ant.ano, ant.mes);
    const fimAntExcl =
      diaCorte && diaCorte < ultimoDiaAnt
        ? `${ant.ano}-${String(ant.mes).padStart(2, "0")}-${String(diaCorte + 1).padStart(2, "0")}`
        : fimMesExcl(ant.ano, ant.mes);

    const params: any[] = [periodo.ini, periodo.fimExcl, iniAnt, fimAntExcl];
    let venWhere = "";
    venWhere = await pedidoAutoriaClause(req, params, "p");

    const r = await query<any>(
      `
      WITH base AS (
        SELECT COALESCE(NULLIF(BTRIM(f.for_nomered), ''), 'Indústria ' || p.ped_industria) nome,
               p.ped_data dt, i.ite_totliquido val
        FROM pedidos p
        JOIN itens_ped i ON TRIM(i.ite_pedido) = TRIM(p.ped_pedido)
                        AND i.ite_industria = p.ped_industria
        LEFT JOIN fornecedores f ON f.for_codigo = p.ped_industria
        WHERE p.ped_situacao IN ('P','F') AND p.ped_data IS NOT NULL
          ${venWhere}
      )
      SELECT nome,
        ROUND(COALESCE(SUM(val) FILTER (WHERE dt >= $1::date AND dt < $2::date), 0)::numeric, 2)::float8 atual,
        ROUND(COALESCE(SUM(val) FILTER (WHERE dt >= $3::date AND dt < $4::date), 0)::numeric, 2)::float8 anterior
      FROM base
      WHERE (dt >= $1::date AND dt < $2::date) OR (dt >= $3::date AND dt < $4::date)
      GROUP BY nome
      `,
      params,
    );

    const linhas = r.rows
      .map((x) => ({
        nome: x.nome as string,
        atual: Number(x.atual),
        anterior: Number(x.anterior),
        delta: Number(x.atual) - Number(x.anterior),
      }))
      /* Ordenado pelo MÓDULO do delta: o card mostra quem MAIS MEXEU o
         ponteiro, para cima ou para baixo. Ordenar só por queda esconderia a
         indústria que explodiu e puxou o mês sozinha — que é a mesma pergunta
         ("por que variou?") com o sinal trocado. */
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

    const atual = linhas.reduce((s, l) => s + l.atual, 0);
    const anterior = linhas.reduce((s, l) => s + l.anterior, 0);
    const deltaTotal = atual - anterior;

    /* Quanto do movimento os 3 maiores explicam. Denominador é a soma dos
       MÓDULOS, não o delta líquido: com +100 de um lado e -100 do outro o
       líquido é 0, e dividir por 0 fabricaria um número sem sentido. O que o
       REP quer saber é quanto do MOVIMENTO veio de poucos nomes. */
    const movimentoTotal = linhas.reduce((s, l) => s + Math.abs(l.delta), 0);
    const top3 = linhas.slice(0, 3).reduce((s, l) => s + Math.abs(l.delta), 0);

    res.json({
      success: true,
      atual,
      anterior,
      delta_total: deltaTotal,
      delta_pct: calcDeltaPct(atual, anterior),
      contribuintes: linhas.slice(0, 8),
      concentracao_pct:
        movimentoTotal > 0
          ? Number(((100 * top3) / movimentoTotal).toFixed(1))
          : null,
      /* A base é declarada, não implícita: o card diz contra o que compara. */
      base: `${MES_NOME[ant.mes - 1]}/${ant.ano}`,
      periodo: periodoParaResposta(periodo),
    });
  } catch (e: any) {
    console.error("❌ [BI/home-por-que-variou]", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}
