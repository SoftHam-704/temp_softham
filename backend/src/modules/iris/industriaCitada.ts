/**
 * A pergunta cita uma INDÚSTRIA pelo nome? Então a resposta não pode se passar por resposta sobre ela
 * quando só mediu a carteira inteira (F0-03, 04/12/2026: "Quem esfriou na URBA?" recebia o painel geral).
 *
 * Duas consequências, nos chamadores:
 *   1. o painel de carteira (que não recebe indústria) deixa de atender essas perguntas;
 *   2. quando quem respondeu não filtrou pela indústria, a tela DIZ isso — no título e num bloco.
 */

/** Nomes que são palavra comum: casar com eles marcaria pergunta que não fala de indústria nenhuma. */
const PALAVRA_COMUM = new Set([
  "geral",
  "outros",
  "outras",
  "diversos",
  "cliente",
  "clientes",
  "carteira",
  "vendas",
  "meta",
]);

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function escapar(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function palavraInteira(nome: string): RegExp {
  return new RegExp(`(^|[^a-z0-9])${escapar(nome)}(?=$|[^a-z0-9])`, "g");
}

/** "BSL BRASIL" e "BSL INATIVO" também são chamadas de "BSL". */
function apelidos(nome: string): string[] {
  const n = normalizar(nome);
  const curto = n.replace(/ (inativ[oa]|brasil)$/, "");
  return [...new Set([n, curto])].filter(
    (a) => a.length >= 3 && !PALAVRA_COMUM.has(a),
  );
}

/**
 * Os nomes (como estão no cadastro) das indústrias citadas na pergunta. `cidades` são cidades que CONTÊM o
 * nome de uma indústria ("Nova Iguaçu" × IGUAÇU): o trecho que é cidade não conta como citação.
 */
export function industriasNaPergunta(
  pergunta: string,
  nomes: string[],
  cidades: string[] = [],
): string[] {
  let texto = normalizar(pergunta);
  for (const cidade of cidades) {
    const c = normalizar(cidade);
    if (c.includes(" ")) texto = texto.replace(palavraInteira(c), "$1 ");
  }
  const citadas: string[] = [];
  const vistos = new Set<string>();
  for (const nome of nomes) {
    const achou = apelidos(nome).find((a) => palavraInteira(a).test(texto));
    if (!achou || vistos.has(achou)) continue;
    vistos.add(achou);
    /* Citou pelo apelido ("BSL"): é o apelido que volta, não um dos dois cadastros. */
    citadas.push(
      achou === normalizar(nome) ? nome.trim() : achou.toUpperCase(),
    );
  }
  return citadas;
}

type Leitor = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;
};

/** Lê o cadastro do tenant e responde quais indústrias a pergunta cita. Falha = nenhuma (e fica no log). */
export async function lerIndustriasCitadas(
  leitor: Leitor,
  pergunta: string,
): Promise<string[]> {
  if (!pergunta.trim()) return [];
  try {
    const nomes = (
      await leitor.query(
        `SELECT TRIM(for_nomered) AS nome FROM fornecedores WHERE TRIM(COALESCE(for_nomered, '')) <> ''`,
      )
    ).rows.map((r) => String(r.nome));
    const citadas = industriasNaPergunta(pergunta, nomes);
    if (!citadas.length) return citadas;
    const cidades = (
      await leitor.query(
        `SELECT DISTINCT TRIM(cli_cidade) AS cidade FROM clientes
          WHERE cli_cidade ILIKE ANY ($1::text[])`,
        [citadas.map((n) => `%${n}%`)],
      )
    ).rows.map((r) => String(r.cidade));
    return industriasNaPergunta(pergunta, nomes, cidades);
  } catch {
    console.log("🧭 [iris/environment] não li o cadastro de indústrias");
    return [];
  }
}

export type Industria = { id: number; nome: string };

/**
 * O nome (ou apelido) → UMA indústria do cadastro. Nome exato vale primeiro; num apelido que serve a duas
 * («BSL»), fica a ativa, se for uma só. Na dúvida, `null`: não se escolhe indústria no palpite.
 */
export function acharIndustria(
  citada: string,
  cadastro: Array<Industria & { inativa?: boolean }>,
): Industria | null {
  const c = normalizar(citada);
  if (!c) return null;
  let achadas = cadastro.filter((i) => normalizar(i.nome) === c);
  if (!achadas.length)
    achadas = cadastro.filter((i) => apelidos(i.nome).includes(c));
  if (achadas.length > 1) achadas = achadas.filter((i) => !i.inativa);
  const [unica, outra] = achadas;
  return unica && !outra ? { id: unica.id, nome: unica.nome.trim() } : null;
}

export async function lerIndustria(
  leitor: Leitor,
  citada: string,
): Promise<Industria | null> {
  const { rows } = await leitor.query(
    `SELECT for_codigo AS id, TRIM(for_nomered) AS nome, for_tipo2 AS tipo FROM fornecedores
      WHERE TRIM(COALESCE(for_nomered, '')) <> ''`,
  );
  return acharIndustria(
    citada,
    rows.map((r) => ({
      id: Number(r.id),
      nome: String(r.nome),
      inativa: r.tipo === "I",
    })),
  );
}

/** Uma ferramenta que respondeu no turno, com os argumentos que recebeu. */
export type ChamadaComArgs = { nome: string; args: unknown };

const CHAVE_DE_INDUSTRIA = /^(industria|industria_id|marca|fornecedor)$/;

function recebeuIndustria(args: unknown, industrias: string[]): boolean {
  if (!args || typeof args !== "object") return false;
  const porChave = Object.entries(args as Record<string, unknown>).some(
    ([k, v]) => CHAVE_DE_INDUSTRIA.test(k) && String(v ?? "").trim() !== "",
  );
  if (porChave) return true;
  /* Consulta livre: o recorte vai dentro do SQL, pelo nome. */
  const tudo = normalizar(JSON.stringify(args));
  return industrias.some((i) => tudo.includes(normalizar(i)));
}

/**
 * A resposta ficou SEM o recorte? Vale a ferramenta que respondeu (a última). Análise de risco chamada sem a
 * indústria põe número da carteira inteira na tela, qualquer que seja a última. Sem ferramenta nenhuma não há
 * número a qualificar.
 */
export function respostaSemRecorte(
  chamadas: ChamadaComArgs[],
  industrias: string[],
): boolean {
  if (!industrias.length || !chamadas.length) return false;
  if (
    chamadas.some(
      (c) =>
        c.nome === "clientes_em_risco" && !recebeuIndustria(c.args, industrias),
    )
  )
    return true;
  return !recebeuIndustria(chamadas[chamadas.length - 1].args, industrias);
}

type AmbienteMinimo = { focusStatement?: string; objects?: unknown[] };

const ehLeituraDoModelo = (o: unknown): boolean => {
  const b = o as { id?: string; kind?: string };
  return b.kind === "narrativa" && b.id !== "aviso-sem-risco";
};

/**
 * Põe o aviso no topo: no título e num bloco. Não altera número nenhum.
 *
 * Na RESPOSTA do modelo o título dele é trocado e a leitura em texto sai quando há bloco de dado: no teste com o
 * modelo real (04/12/2026) o título dizia «26 clientes da URBA» sobre uma lista da carteira inteira, e um aviso ao
 * lado de uma afirmação falsa não a desfaz. Sem bloco de dado o texto fica, senão a tela ficaria sem resposta.
 * O roteiro é montado pelo sistema, não afirma marca: mantém o título.
 */
export function avisarSemRecorte<T extends AmbienteMinimo>(
  ambiente: T,
  industrias: string[],
  oQue: "roteiro" | "resposta",
): T {
  const marca = industrias.join(" e ");
  const texto =
    oQue === "roteiro"
      ? `Este roteiro considera a carteira inteira. Ainda não sei montar rota só pela ${marca}: ` +
        `os valores e as cidades abaixo somam todas as indústrias.`
      : `Esta resposta não está filtrada só pela ${marca}: há números da carteira inteira. ` +
        `Um cliente da lista pode estar comprando a ${marca} normalmente, e outro fora dela pode ter parado só nela.`;
  const blocos = ambiente.objects ?? [];
  const temDado = blocos.some(
    (o) => (o as { kind?: string }).kind !== "narrativa",
  );
  return {
    ...ambiente,
    focusStatement:
      oQue === "roteiro"
        ? `Carteira inteira, não só ${marca}: ${ambiente.focusStatement ?? ""}`.trim()
        : `Não consegui responder só pela ${marca}. O que vem abaixo inclui outras indústrias.`,
    objects: [
      {
        id: "aviso-sem-industria",
        kind: "narrativa",
        title: `Atenção: não filtrei por ${marca}`,
        icon: "info",
        weight: 1,
        accent: "ember",
        payload: { kind: "narrativa", text: texto },
      },
      ...(oQue === "resposta" && temDado
        ? blocos.filter((o) => !ehLeituraDoModelo(o))
        : blocos),
    ],
  };
}
