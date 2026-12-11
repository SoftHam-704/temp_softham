/**
 * «Quem esfriou na URBA?» — a régua da Carteira em Risco aplicada só às compras de UMA indústria (F0-04, 04/12/2026).
 *
 * Sem modelo: no teste do mesmo dia, três perguntas iguais seguiram três caminhos, e num deles «esfriar» virou
 * comparar janeiro com novembro. A lista de quem esfriou é conta do sistema.
 *
 * Alcance (Hamilton, 04/12/2026): gerente/administrador vê a EMPRESA TODA; representante vê a carteira dele. O alcance
 * vai escrito no título, para ninguém confundir um com o outro.
 */
import type { Request } from "express";
import { db } from "../../shared/db";
import { brlCurto, inteiro } from "../../shared/formatoBR";
import { ADMIN_ROLES, temAcessoIndustria } from "../../shared/scope";
import { analisarChurn, type AnaliseChurn } from "../churn/churn.service";
import type { FonteDoTurno } from "./ambienteGap";
import { lerIndustria, type Industria } from "./industriaCitada";

export const ehGestor = (req: Request): boolean =>
  ADMIN_ROLES.has(String(req.user?.role ?? ""));

/**
 * Os campos de papel do `ToolContext`, calculados do request ORIGINAL (o JWT) — chamar ANTES de `comoPessoal` /
 * `requestPessoal`. Um só lugar para o chat e a ponte não divergirem (war game níveis-de-usuário F1-1): gestor recebe
 * `requestDaEmpresa`; operador, nada além de `ehGestor: false`.
 */
export function camposDePapelDoCtx(req: Request): {
  ehGestor: boolean;
  requestDaEmpresa?: Request;
} {
  return ehGestor(req)
    ? { ehGestor: true, requestDaEmpresa: req }
    : { ehGestor: false };
}

/** Nome da situação para o REP: o mesmo da Carteira em risco e do roteiro (`frontend/src/lib/filaRisco.ts`). */
export const SITUACAO: Record<string, string> = {
  SANGRANDO: "Sangrando",
  ENCOLHENDO: "Encolhendo",
  ATRASADO: "Atrasado",
  PERDIDO: "Perdido",
};

/** Quantas linhas vão para a tabela; o total continua declarado. */
const LINHAS = 50;

type Cliente = AnaliseChurn["emRisco"][number];
type Rede = AnaliseChurn["redes"][number];

/** Uma linha da visão: a rede (2+ lojas em risco, pelo `cli_redeloja`) ou o cliente sozinho. */
type Entrada = { valor: number; lojas: Cliente[]; rede: Rede | null };

function porRede(lista: Cliente[], redes: Rede[]): Entrada[] {
  const porId = new Map(lista.map((c) => [c.clienteId, c]));
  const emRede = new Set<number>();
  const entradas: Entrada[] = [];
  for (const rede of redes) {
    const lojas = rede.lojas.flatMap((l) => porId.get(l.clienteId) ?? []);
    if (lojas.length < 2) continue;
    for (const c of lojas) emRede.add(c.clienteId);
    entradas.push({ valor: rede.valorEmRisco, lojas, rede });
  }
  for (const c of lista)
    if (!emRede.has(c.clienteId))
      entradas.push({ valor: c.valorEmRisco, lojas: [c], rede: null });
  return entradas.sort((a, b) => b.valor - a.valor);
}

const situacao = (c: Cliente) => SITUACAO[c.estado] ?? c.estado;

/** «Perdido», ou «Perdido 7 · Atrasado 2» quando as lojas não estão iguais. */
function situacaoDaRede(lojas: Cliente[]): string {
  const n = new Map<string, number>();
  for (const c of lojas) n.set(situacao(c), (n.get(situacao(c)) ?? 0) + 1);
  if (n.size === 1) return [...n.keys()][0]!;
  return [...n]
    .sort((a, b) => b[1] - a[1])
    .map(([s, q]) => `${s} ${q}`)
    .join(" · ");
}

function paradoDaRede(r: Rede): number | string {
  if (r.paradoMin === null || r.paradoMax === null) return "—";
  return r.paradoMin === r.paradoMax
    ? r.paradoMin
    : `${r.paradoMin} a ${r.paradoMax}`;
}

/** Só diz «paradas juntas» quando a medida diz; a causa ninguém mediu. */
function fraseDaRede(r: Rede, lojas: number, marca: string): string {
  const quando =
    r.pararamJuntas && r.paradoMin !== null
      ? r.paradoMin === r.paradoMax
        ? `, paradas há ${r.paradoMin} dias`
        : `, paradas entre ${r.paradoMin} e ${r.paradoMax} dias`
      : "";
  const conversa = r.pararamJuntas
    ? " Uma conversa com a rede pode resolver várias lojas de uma vez."
    : "";
  return (
    `${r.nome}: ${inteiro(lojas)} lojas em risco na ${marca}${quando}, ` +
    `${brlCurto(r.valorEmRisco)} a menos no semestre.${conversa}`
  );
}

const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

const plural = (n: number, um: string, muitos: string) =>
  `${inteiro(n)} ${n === 1 ? um : muitos}`;

/** Monta a tela a partir das duas análises (a da indústria e a geral, no mesmo alcance). Puro. */
export function montarRiscoDaIndustria(
  industria: Industria,
  alcance: "empresa toda" | "sua carteira",
  daIndustria: AnaliseChurn,
  geral: AnaliseChurn,
) {
  const marca = industria.nome;
  const r = daIndustria.resumo;
  const lista = daIndustria.emRisco;
  const total = daIndustria.referencia.emRiscoTotal;
  const valor = r.valorEmRiscoTotal;
  const compraram = r.comRitmo + r.semRitmo;

  /* «Escondido» só se afirma com a lista geral COMPLETA. */
  const geralCompleta = geral.referencia.emRiscoOcultos === 0;
  const noGeral = new Set(geral.emRisco.map((c) => c.clienteId));
  const escondidos = lista.filter((c) => !noGeral.has(c.clienteId));
  const valorEscondido = escondidos.reduce((s, c) => s + c.valorEmRisco, 0);

  const entradas = porRede(lista, daIndustria.redes);
  const redes = entradas.filter((e) => e.rede !== null);
  const maior = redes[0];
  const destaqueDaRede =
    maior && maior.valor > 0
      ? ` ${inteiro(maior.lojas.length)} deles são lojas da rede ${maior.rede!.nome} (${brlCurto(maior.valor)}).`
      : "";

  const focusStatement =
    compraram === 0
      ? `Nenhum cliente (${alcance}) tem compra da ${marca} registrada.`
      : total === 0
        ? `Na ${marca} (${alcance}), não achei cliente em risco entre os que têm ritmo de compra.`
        : `Na ${marca} (${alcance}): ${plural(total, "cliente", "clientes")} em risco, ` +
          `${brlCurto(valor)} a menos no semestre.${destaqueDaRede}`;

  const como =
    `Medi só as compras da ${marca}, com a mesma régua da Carteira em Risco, com vendas até ` +
    `${dataBR(daIndustria.referencia.hoje)}. ` +
    (r.semRitmo > 0
      ? `${plural(r.semRitmo, "cliente comprou", "clientes compraram")} menos de 3 vezes: sobre ` +
        `${r.semRitmo === 1 ? "ele" : "eles"} não afirmo nada.`
      : "");

  const objetos: unknown[] = [];
  if (total > 0) {
    objetos.push({
      id: "risco-industria",
      kind: "metrica",
      title: `Em risco na ${marca}`,
      subtitle: alcance,
      icon: "alert",
      weight: 1,
      accent: "ember",
      payload: {
        kind: "metrica",
        value: inteiro(total),
        delta: `${brlCurto(valor)} a menos no semestre`,
        deltaPositive: false,
      },
    });
    if (geralCompleta && escondidos.length > 0)
      objetos.push({
        id: "escondidos",
        kind: "metrica",
        title: "Parecem bem na visão geral",
        subtitle: `em risco só quando se olha a ${marca}`,
        icon: "alert",
        weight: 0.9,
        accent: "ember",
        payload: {
          kind: "metrica",
          value: inteiro(escondidos.length),
          delta: `${brlCurto(valorEscondido)} a menos no semestre`,
          deltaPositive: false,
        },
      });
    const linhas = entradas.slice(0, LINHAS);
    objetos.push({
      id: "lista-risco-industria",
      kind: "relacao",
      title: `Quem esfriou na ${marca}`,
      ...(redes.length ? { subtitle: "agrupado por rede de lojas" } : {}),
      icon: "table",
      weight: 0.85,
      accent: "lumina",
      payload: {
        kind: "relacao",
        columns: [
          { key: "cliente", label: "Cliente ou rede", format: "text" },
          { key: "lojas", label: "Lojas", format: "integer" },
          { key: "situacao", label: "Situação", format: "text" },
          { key: "parado", label: "Parado há (dias)", format: "integer" },
          { key: "valor", label: "A menos", format: "currency_brl" },
        ],
        rows: linhas.map(({ rede, lojas, valor: v }) => ({
          cliente: rede ? `Rede ${rede.nome}` : lojas[0]!.nome,
          lojas: lojas.length,
          situacao: rede ? situacaoDaRede(lojas) : situacao(lojas[0]!),
          parado: rede ? paradoDaRede(rede) : (lojas[0]!.diasParado ?? "—"),
          valor: v,
        })),
        totalRows: entradas.length,
        displayedRows: linhas.length,
        truncated: entradas.length > linhas.length,
      },
    });
    /* A rede sempre mostra QUAIS lojas a compõem, nunca só o total. */
    const lojasDeRede = redes.flatMap((e) =>
      e.lojas.map((c) => ({
        rede: e.rede!.nome,
        cliente: c.nome,
        uf: c.uf ?? "—",
        situacao: situacao(c),
        ritmo: c.ritmoDias ?? "—",
        parado: c.diasParado ?? "—",
        valor: c.valorEmRisco,
      })),
    );
    if (lojasDeRede.length)
      objetos.push({
        id: "lojas-das-redes",
        kind: "relacao",
        title: "Lojas de cada rede",
        icon: "table",
        weight: 0.7,
        accent: "lumina",
        payload: {
          kind: "relacao",
          columns: [
            { key: "rede", label: "Rede", format: "text" },
            { key: "cliente", label: "Loja", format: "text" },
            { key: "uf", label: "UF", format: "text" },
            { key: "situacao", label: "Situação", format: "text" },
            { key: "ritmo", label: "Ritmo (dias)", format: "integer" },
            { key: "parado", label: "Parado há (dias)", format: "integer" },
            { key: "valor", label: "A menos", format: "currency_brl" },
          ],
          rows: lojasDeRede.slice(0, LINHAS),
          totalRows: lojasDeRede.length,
          displayedRows: Math.min(lojasDeRede.length, LINHAS),
          truncated: lojasDeRede.length > LINHAS,
        },
      });
    objetos.push({
      id: "por-onde-comecar",
      kind: "narrativa",
      title: "Por onde começar",
      icon: "sparkles",
      weight: 0.8,
      accent: "aureole",
      payload: {
        kind: "narrativa",
        text: entradas
          .slice(0, 3)
          .map(({ rede, lojas }) =>
            rede
              ? fraseDaRede(rede, lojas.length, marca)
              : `${lojas[0]!.nome}: ${lojas[0]!.motivo}`,
          )
          .join(" "),
      },
    });
  }
  objetos.push({
    id: "como-medi",
    kind: "narrativa",
    title: "Como medi",
    icon: "info",
    weight: 0.3,
    accent: "lumina",
    payload: { kind: "narrativa", text: como.trim() },
  });

  return {
    cognition: "revelando",
    focusStatement,
    objects: objetos,
    insights: [],
    timeline: [],
    actions: [],
    suggestions: [
      { id: "s1", phrase: "Quais clientes estão em risco?" },
      { id: "s2", phrase: "Por onde eu devo viajar?" },
    ],
    _fonte: {
      modo: "FATO",
      origem: "consulta somente-leitura ao banco do próprio tenant",
      ferramentas: ["clientes_em_risco"],
      medido_em: new Date().toISOString(),
      ultimo_pedido_da_base: daIndustria.referencia.hoje,
    } satisfies FonteDoTurno,
  };
}

/**
 * `null` = o nome citado não aponta para UMA indústria do cadastro; quem chamou segue outro caminho.
 * `reqDoAlcance` já vem decidido: a request original para o gestor, a pessoal para o representante.
 */
/** A indústria citada, se existir E estiver ao alcance de quem pergunta (rota por indústria, F2 de 04/12/2026). */
export async function industriaAoAlcance(
  req: Request,
  citada: string,
): Promise<Industria | null> {
  const industria = await lerIndustria(db(req), citada);
  if (!industria) return null;
  const pode = await temAcessoIndustria(
    req.user?.userId,
    req.user?.role,
    industria.id,
    req,
  );
  return pode ? industria : null;
}

export async function ambienteRiscoDaIndustria(
  reqDoAlcance: Request,
  citada: string,
  alcance: "empresa toda" | "sua carteira",
) {
  const industria = await lerIndustria(db(reqDoAlcance), citada);
  if (!industria) return null;
  const pode = await temAcessoIndustria(
    reqDoAlcance.user?.userId,
    reqDoAlcance.user?.role,
    industria.id,
    reqDoAlcance,
  );
  if (!pode)
    return {
      cognition: "presente",
      focusStatement: `Não encontrei a ${industria.nome} entre as indústrias da sua carteira.`,
      objects: [],
      insights: [],
      timeline: [],
      actions: [],
      suggestions: [{ id: "s1", phrase: "Quais clientes estão em risco?" }],
    };
  const opcoes = { janelaDias: 180, limite: 500 };
  const daIndustria = await analisarChurn(reqDoAlcance, {
    ...opcoes,
    industriaId: industria.id,
  });
  const geral = await analisarChurn(reqDoAlcance, opcoes);
  return montarRiscoDaIndustria(industria, alcance, daIndustria, geral);
}
