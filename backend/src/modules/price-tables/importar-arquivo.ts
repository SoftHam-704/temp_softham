import { createHash } from "node:crypto";
import { nomeIndicaInativo } from "./inativo";
import {
  CAMPOS_NUMERICOS,
  ROTULO_CAMPO,
  interpretarArquivo,
  type CampoArquivo,
  type CampoNumerico,
  type LinhaArquivo,
} from "./arquivo-precos";

/**
 * Tabela de Preços — ENVIAR ARQUIVO + PRÉVIA ANTES DE GRAVAR (Onda 2, item 2.7).
 *
 * Duas operações sobre o MESMO texto de arquivo:
 *  - `montarPrevia`: lê o banco e devolve o que aconteceria, linha a linha. NUNCA escreve.
 *  - `gravarPrevia`: refaz a prévia DENTRO da transação (com trava por indústria+tabela) e só grava se o
 *    `previaId` (hash do que a prévia mostrou: o arquivo interpretado + o preço atual de cada linha) ainda for o
 *    mesmo. Mudou algo no banco entre a prévia e o gravar → `ErroPrevia` 409, nada gravado.
 *
 * Lei "EM BRANCO PRESERVA" (CLAUDE.md regra 6): célula vazia — e 0, como no V1 — não toca no valor atual
 * (`COALESCE(NULLIF(novo,0), atual)`). Apagar um preço é a ação explícita "Zerar" da tabela, nunca o arquivo.
 * Identidade do produto = código EXATO (caixa/espaço ignorados). Código que só difere na pontuação de outro já
 * cadastrado NÃO é casado nem criado: vira erro (casamento errado é pior que duplicata — decide-se no importador).
 *
 * O que NÃO faz de propósito: não cria colisão por sufixo, não herda `USE <código>`, não deriva segmento nem
 * inativa por descrição (isso segue no importador "colar colunas"). Não reativa linha de preço inativa.
 */

export interface Consulta {
  query: (
    sql: string,
    params?: unknown[],
  ) => Promise<{ rows: any[]; rowCount?: number | null }>; // eslint-disable-line @typescript-eslint/no-explicit-any -- linhas heterogêneas do pg
}

export class ErroPrevia extends Error {
  constructor(
    public readonly http: number,
    public readonly codigo: string,
    message: string,
  ) {
    super(message);
  }
}

export type Situacao =
  | "alterado"
  | "igual"
  | "novo_na_tabela"
  | "produto_novo"
  | "nao_encontrado"
  | "repetido"
  | "erro";

export type Numeros = Partial<Record<CampoNumerico, number | null>>;

export interface LinhaPrevia {
  linha: number;
  codigo: string;
  descricao: string | null;
  situacao: Situacao;
  /** Motivo em português (erro, ignorado, ou aviso numa linha que grava). */
  motivo: string | null;
  proId: number | null;
  /** Preço que a tabela tem hoje (null = o produto não tem linha nesta tabela). */
  atual: Record<CampoNumerico, number | null> | null;
  /** O que o arquivo trouxe (só as células preenchidas e válidas). */
  arquivo: Numeros;
  /** Como a linha de preço FICA depois de gravar (arquivo onde veio valor, atual onde veio em branco). */
  depois: Record<CampoNumerico, number | null> | null;
  /** Rótulos dos campos que mudam. */
  mudancas: string[];
  /** Rótulos dos campos que ficam como estão POR ESTAREM EM BRANCO no arquivo (e têm valor hoje). */
  preservados: string[];
  /** Texto do cadastro que o arquivo traria (descrição, NCM…) — para gravar. */
  texto: Partial<
    Record<"descricao" | "codigooriginal" | "ncm" | "codbarras", string>
  >;
}

export interface TotaisPrevia {
  linhasNoArquivo: number;
  alterados: number;
  /** produtos novos no cadastro + produtos que já existem mas ainda não estavam nesta tabela */
  novos: number;
  produtosNovos: number;
  novosNaTabela: number;
  iguais: number;
  /** não encontrados + repetidos: o sistema deixa de lado, com motivo */
  ignorados: number;
  naoEncontrados: number;
  repetidos: number;
  erros: number;
  /** quantas linhas a gravação vai escrever */
  gravaveis: number;
}

/** O que o modo «a tabela traz só os itens ATIVOS» vai fazer no cadastro da indústria (só existe com a opção ligada). */
export interface EfeitoSoAtivos {
  /** itens ativos da indústria hoje */
  ativosHoje: number;
  /** ativos que NÃO estão no arquivo: vão ficar inativos (somem do catálogo, dos pedidos, do portal e da IRIS) */
  aInativar: number;
  /** inativos que ESTÃO no arquivo: voltam a ficar ativos */
  aReativar: number;
  /** no arquivo, mas com «suspenso/inativo/descontinuado» no nome: ficam (ou ficam) inativos */
  suspensosNoArquivo: number;
}

export interface Previa {
  previaId: string;
  industria: number;
  tabela: string;
  /** a tabela já existe (tem alguma linha) hoje? */
  tabelaExiste: boolean;
  colunas: { cabecalho: string; campo: CampoArquivo; rotulo: string }[];
  avisos: string[];
  /** Impedimentos do arquivo inteiro: com algum, `linhas` vem vazio e nada pode ser gravado. */
  erros: string[];
  totais: TotaisPrevia;
  linhas: LinhaPrevia[];
  /** presente só quando a prévia foi pedida com «só os itens ativos» */
  soAtivos?: EfeitoSoAtivos;
}

const LIMITES_TEXTO: Record<string, number> = {
  codigo: 25,
  descricao: 100,
  codigooriginal: 50,
  ncm: 10,
  codbarras: 13,
};
const ROTULO_TEXTO: Record<string, string> = {
  descricao: "Descrição",
  codigooriginal: "Código original",
  ncm: "NCM",
  codbarras: "Código de barras",
};

const normalizar = (c: string): string =>
  c.toUpperCase().replace(/[^A-Z0-9]/g, "");
const chaveExata = (c: string): string => c.trim().toUpperCase();
const arred = (n: number | null): number | null =>
  n === null ? null : Math.round(n * 1e6) / 1e6;
const igual = (a: number | null, b: number | null): boolean =>
  arred(a) === arred(b);

/** Valor que o arquivo traz de verdade: > 0. Vazio e 0 = "não informado" (preserva). */
const informado = (v: number | undefined): v is number =>
  v !== undefined && v > 0;

interface CadProd {
  proId: number;
  codprod: string;
  nome: string | null;
  codigooriginal: string | null;
  ncm: string | null;
  codbarras: string | null;
}

export function validarEntrada(
  industria: unknown,
  tabela: unknown,
): { industria: number; tabela: string } {
  const ind = Number(industria);
  if (!Number.isInteger(ind) || ind <= 0) {
    throw new ErroPrevia(400, "INDUSTRIA_INVALIDA", "Indústria inválida.");
  }
  const nome = String(tabela ?? "").trim();
  if (!nome) {
    throw new ErroPrevia(
      400,
      "TABELA_OBRIGATORIA",
      "Informe o nome da tabela de preço.",
    );
  }
  if (nome.length > 60) {
    throw new ErroPrevia(
      400,
      "TABELA_GRANDE",
      "O nome da tabela passa de 60 caracteres.",
    );
  }
  return { industria: ind, tabela: nome };
}

export async function montarPrevia(
  q: Consulta,
  entrada: {
    industria: number;
    tabela: string;
    texto: string;
    /** a tabela da indústria traz SÓ os itens ativos: o que não vier no arquivo fica inativo (ver `idsDoModoSoAtivos`) */
    soAtivos?: boolean;
  },
): Promise<Previa> {
  const { industria, tabela } = entrada;
  const arq = interpretarArquivo(entrada.texto);
  const colunas = arq.colunas.map((c) => ({
    ...c,
    rotulo: ROTULO_CAMPO[c.campo],
  }));
  const totaisVazios: TotaisPrevia = {
    linhasNoArquivo: 0,
    alterados: 0,
    novos: 0,
    produtosNovos: 0,
    novosNaTabela: 0,
    iguais: 0,
    ignorados: 0,
    naoEncontrados: 0,
    repetidos: 0,
    erros: 0,
    gravaveis: 0,
  };
  const tabelaExisteRes = await q.query(
    `SELECT 1 FROM cad_tabelaspre WHERE itab_idindustria = $1 AND itab_tabela = $2 LIMIT 1`,
    [industria, tabela],
  );
  const tabelaExiste =
    (tabelaExisteRes.rowCount ?? tabelaExisteRes.rows.length) > 0;

  if (arq.erros.length > 0) {
    return {
      previaId: hashDe(industria, tabela, []),
      industria,
      tabela,
      tabelaExiste,
      colunas,
      avisos: arq.avisos,
      erros: arq.erros,
      totais: totaisVazios,
      linhas: [],
    };
  }

  // Repetidos no arquivo: vale a ÚLTIMA ocorrência do mesmo código (como a planilha do V1).
  const ultimaDe = new Map<string, number>();
  for (const l of arq.linhas)
    if (l.codigo) ultimaDe.set(chaveExata(l.codigo), l.linha);

  const validas = arq.linhas.filter(
    (l) => l.codigo && ultimaDe.get(chaveExata(l.codigo)) === l.linha,
  );
  const exatos = validas.map((l) => chaveExata(l.codigo));
  const norms = validas.map((l) => normalizar(l.codigo)).filter(Boolean);

  // Cadastro existente (por código exato OU pelo mesmo código sem pontuação — este só para barrar colisão).
  const cad = await q.query(
    `SELECT pro_id, pro_codprod, pro_codigonormalizado, pro_nome, pro_codigooriginal, pro_ncm, pro_codbarras
       FROM cad_prod
      WHERE pro_industria = $1
        AND (upper(btrim(pro_codprod)) = ANY($2::text[]) OR pro_codigonormalizado = ANY($3::text[]))`,
    [industria, exatos, norms],
  );
  const porExato = new Map<string, CadProd>();
  const porNorm = new Map<string, CadProd>();
  for (const r of cad.rows) {
    const p: CadProd = {
      proId: r.pro_id,
      codprod: String(r.pro_codprod ?? ""),
      nome: r.pro_nome,
      codigooriginal: r.pro_codigooriginal,
      ncm: r.pro_ncm,
      codbarras: r.pro_codbarras,
    };
    porExato.set(chaveExata(p.codprod), p);
    if (r.pro_codigonormalizado)
      porNorm.set(String(r.pro_codigonormalizado), p);
  }

  const ids = [...porExato.values()].map((p) => p.proId);
  const precosAtuais = new Map<number, Record<CampoNumerico, number | null>>();
  if (ids.length > 0) {
    const pr = await q.query(
      `SELECT itab_idprod, itab_precobruto, itab_precopromo, itab_precoespecial, itab_ipi, itab_st,
              itab_descontoadd, itab_prepeso
         FROM cad_tabelaspre
        WHERE itab_tabela = $2 AND itab_idprod = ANY($1::int[])`,
      [ids, tabela],
    );
    const n = (v: unknown): number | null =>
      v === null || v === undefined ? null : Number(v);
    for (const r of pr.rows) {
      precosAtuais.set(r.itab_idprod, {
        precobruto: n(r.itab_precobruto),
        precopromo: n(r.itab_precopromo),
        precoespecial: n(r.itab_precoespecial),
        ipi: n(r.itab_ipi),
        st: n(r.itab_st),
        descontoadd: n(r.itab_descontoadd),
        prepeso: n(r.itab_prepeso),
      });
    }
  }

  const normaisDoArquivo = new Map<string, number>(); // norm → linha que criaria o produto
  const linhas: LinhaPrevia[] = [];

  for (const l of arq.linhas) {
    const base = (over: Partial<LinhaPrevia>): LinhaPrevia => ({
      linha: l.linha,
      codigo: l.codigo,
      descricao: l.texto.descricao ?? null,
      situacao: "erro",
      motivo: null,
      proId: null,
      atual: null,
      arquivo: l.numeros,
      depois: null,
      mudancas: [],
      preservados: [],
      texto: l.texto,
      ...over,
    });

    if (!l.codigo) {
      linhas.push(base({ motivo: "Linha sem código do produto." }));
      continue;
    }
    if (ultimaDe.get(chaveExata(l.codigo)) !== l.linha) {
      linhas.push(
        base({
          situacao: "repetido",
          motivo: `Código repetido no arquivo; vale a última ocorrência (linha ${ultimaDe.get(chaveExata(l.codigo))}).`,
        }),
      );
      continue;
    }
    const erroFormato = erroDaLinha(l);
    if (erroFormato) {
      linhas.push(base({ motivo: erroFormato }));
      continue;
    }

    const existente = porExato.get(chaveExata(l.codigo)) ?? null;
    const norm = normalizar(l.codigo);
    if (!existente) {
      const colide = norm ? porNorm.get(norm) : undefined;
      if (!norm) {
        linhas.push(
          base({
            motivo: "O código não tem letras nem números aproveitáveis.",
          }),
        );
        continue;
      }
      if (colide) {
        linhas.push(
          base({
            motivo: `Este código só difere na pontuação do produto já cadastrado «${colide.codprod}». Não foi casado nem criado; resolva no importador por colunas.`,
          }),
        );
        continue;
      }
      const outra = normaisDoArquivo.get(norm);
      if (outra !== undefined) {
        linhas.push(
          base({
            motivo: `Este código só difere na pontuação do código da linha ${outra}. Não foi criado.`,
          }),
        );
        continue;
      }
      // Produto novo: precisa do mínimo para existir no cadastro e na tabela.
      if (!l.texto.descricao || !informado(l.numeros.precobruto)) {
        linhas.push(
          base({
            situacao: "nao_encontrado",
            motivo:
              "Produto não cadastrado nesta indústria. Para criá-lo, o arquivo precisa trazer a descrição e o preço bruto.",
          }),
        );
        continue;
      }
      normaisDoArquivo.set(norm, l.linha);
      const depois = completar(l.numeros, null);
      linhas.push(
        base({
          situacao: "produto_novo",
          motivo: null,
          depois,
          mudancas: CAMPOS_NUMERICOS.filter((c) => depois[c] !== null).map(
            (c) => ROTULO_CAMPO[c],
          ),
        }),
      );
      continue;
    }

    // Produto já cadastrado.
    const atual = precosAtuais.get(existente.proId) ?? null;
    const mudTexto: string[] = [];
    for (const c of [
      "descricao",
      "codigooriginal",
      "ncm",
      "codbarras",
    ] as const) {
      const novo = l.texto[c];
      if (!novo) continue;
      const hoje =
        c === "descricao"
          ? existente.nome
          : c === "codigooriginal"
            ? existente.codigooriginal
            : c === "ncm"
              ? existente.ncm
              : existente.codbarras;
      if ((hoje ?? "") !== novo) mudTexto.push(ROTULO_TEXTO[c]!);
    }

    if (!atual) {
      if (!informado(l.numeros.precobruto)) {
        linhas.push(
          base({
            proId: existente.proId,
            descricao: l.texto.descricao ?? existente.nome,
            motivo:
              "O produto existe, mas não tem linha nesta tabela e o arquivo não traz o preço bruto; não há o que preservar.",
          }),
        );
        continue;
      }
      const depois = completar(l.numeros, null);
      linhas.push(
        base({
          situacao: "novo_na_tabela",
          proId: existente.proId,
          descricao: l.texto.descricao ?? existente.nome,
          depois,
          mudancas: [
            ...CAMPOS_NUMERICOS.filter((c) => depois[c] !== null).map(
              (c) => ROTULO_CAMPO[c],
            ),
            ...mudTexto,
          ],
        }),
      );
      continue;
    }

    const depois = completar(l.numeros, atual);
    const mudancas = CAMPOS_NUMERICOS.filter(
      (c) => !igual(depois[c], atual[c]),
    ).map((c) => ROTULO_CAMPO[c]);
    const preservados = CAMPOS_NUMERICOS.filter(
      (c) => !informado(l.numeros[c]) && atual[c] !== null && atual[c] !== 0,
    ).map((c) => ROTULO_CAMPO[c]);
    const todas = [...mudancas, ...mudTexto];
    linhas.push(
      base({
        situacao: todas.length > 0 ? "alterado" : "igual",
        proId: existente.proId,
        descricao: l.texto.descricao ?? existente.nome,
        atual,
        depois,
        mudancas: todas,
        preservados,
      }),
    );
  }

  const totais = totalizar(arq.linhas.length, linhas);
  const soAtivos = entrada.soAtivos
    ? await efeitoSoAtivos(q, industria, linhas)
    : undefined;
  const avisos = [...arq.avisos];
  if (soAtivos && soAtivos.aInativar > 0)
    avisos.push(
      `Modo «só os itens ativos»: ${soAtivos.aInativar === 1 ? "1 item ativo desta indústria NÃO está" : `${soAtivos.aInativar} itens ativos desta indústria NÃO estão`} no arquivo e ${soAtivos.aInativar === 1 ? "vai" : "vão"} ficar ${soAtivos.aInativar === 1 ? "inativo" : "inativos"}.`,
    );
  return {
    previaId: hashDe(
      industria,
      tabela,
      linhas,
      soAtivos ? [soAtivos.aInativar, soAtivos.aReativar] : undefined,
    ),
    industria,
    tabela,
    tabelaExiste,
    colunas,
    avisos,
    erros: [],
    totais,
    linhas,
    ...(soAtivos ? { soAtivos } : {}),
  };
}

/** A linha do arquivo vale como «item ativo»: existe no cadastro (ou vai nascer) e o nome não diz que está suspenso. */
const linhaAtiva = (l: LinhaPrevia): boolean =>
  (l.situacao === "alterado" ||
    l.situacao === "igual" ||
    l.situacao === "novo_na_tabela" ||
    l.situacao === "produto_novo") &&
  !nomeIndicaInativo(l.descricao);

/**
 * Modo «só os itens ativos» (RBO REP, 01/12/2026): a indústria manda a tabela só com o que está ATIVO, e o que estava
 * inativo na anterior pode voltar. Então, na gravação: todo item da indústria que não está no arquivo fica INATIVO
 * (`pro_status = false`) e os que estão voltam a ATIVO — numa transação só, a mesma da tabela. Esta função conta o efeito
 * para a prévia mostrar ANTES (o REP vê «vão ficar inativos: N»).
 */
async function efeitoSoAtivos(
  q: Consulta,
  industria: number,
  linhas: LinhaPrevia[],
): Promise<EfeitoSoAtivos> {
  const presentes = linhas
    .filter(linhaAtiva)
    .map((l) => l.proId)
    .filter((id): id is number => typeof id === "number");
  const r = await q.query(
    `SELECT count(*) FILTER (WHERE pro_status IS NOT FALSE)::int AS ativos_hoje,
            count(*) FILTER (WHERE pro_status IS NOT FALSE AND NOT (pro_id = ANY($2::int[])))::int AS a_inativar,
            count(*) FILTER (WHERE pro_status = false AND pro_id = ANY($2::int[]))::int AS a_reativar
       FROM cad_prod WHERE pro_industria = $1`,
    [industria, presentes],
  );
  const l = r.rows[0] ?? {};
  return {
    ativosHoje: Number(l.ativos_hoje ?? 0),
    // item novo do arquivo nasce ativo e não entra na conta de «ativos hoje»
    aInativar: Number(l.a_inativar ?? 0),
    aReativar: Number(l.a_reativar ?? 0),
    suspensosNoArquivo: linhas.filter(
      (x) =>
        (x.situacao === "alterado" ||
          x.situacao === "igual" ||
          x.situacao === "novo_na_tabela" ||
          x.situacao === "produto_novo") &&
        nomeIndicaInativo(x.descricao),
    ).length,
  };
}

function erroDaLinha(l: LinhaArquivo): string | null {
  if (l.invalidos.length > 0) {
    const v = l.invalidos[0]!;
    return `«${v.valor}» não é um número válido em ${ROTULO_CAMPO[v.campo]}. Use 45,90 ou 1.234,56.`;
  }
  if (l.codigo.length > LIMITES_TEXTO.codigo!) {
    return `O código passa de ${LIMITES_TEXTO.codigo} caracteres.`;
  }
  for (const c of [
    "descricao",
    "codigooriginal",
    "ncm",
    "codbarras",
  ] as const) {
    const v = l.texto[c];
    if (v && v.length > LIMITES_TEXTO[c]!) {
      return `${ROTULO_TEXTO[c]} passa de ${LIMITES_TEXTO[c]} caracteres.`;
    }
  }
  return null;
}

/** Como a linha fica: valor do arquivo onde informado (> 0), valor de hoje onde em branco. */
function completar(
  arquivo: Numeros,
  atual: Record<CampoNumerico, number | null> | null,
): Record<CampoNumerico, number | null> {
  const out = {} as Record<CampoNumerico, number | null>;
  for (const c of CAMPOS_NUMERICOS) {
    const v = arquivo[c];
    out[c] = informado(v ?? undefined) ? (v as number) : (atual?.[c] ?? null);
  }
  return out;
}

function totalizar(
  linhasNoArquivo: number,
  linhas: LinhaPrevia[],
): TotaisPrevia {
  const n = (s: Situacao) => linhas.filter((l) => l.situacao === s).length;
  const produtosNovos = n("produto_novo");
  const novosNaTabela = n("novo_na_tabela");
  const alterados = n("alterado");
  return {
    linhasNoArquivo,
    alterados,
    novos: produtosNovos + novosNaTabela,
    produtosNovos,
    novosNaTabela,
    iguais: n("igual"),
    ignorados: n("nao_encontrado") + n("repetido"),
    naoEncontrados: n("nao_encontrado"),
    repetidos: n("repetido"),
    erros: n("erro"),
    gravaveis: alterados + produtosNovos + novosNaTabela,
  };
}

/** Hash do que a prévia mostrou: o que o arquivo traz + o preço de hoje de cada linha que tocaria o banco. */
function hashDe(
  industria: number,
  tabela: string,
  linhas: LinhaPrevia[],
  soAtivos?: number[],
): string {
  const h = createHash("sha256");
  h.update(
    JSON.stringify([
      industria,
      tabela,
      linhas.map((l) => [
        l.linha,
        l.codigo,
        l.situacao,
        l.proId,
        l.atual,
        l.depois,
        l.texto,
      ]),
      ...(soAtivos ? [soAtivos] : []),
    ]),
  );
  return h.digest("hex").slice(0, 32);
}

export interface ResultadoGravacao {
  previaId: string;
  tabela: string;
  industria: number;
  alterados: number;
  produtosNovos: number;
  novosNaTabela: number;
  gravadas: number;
  /** só no modo «só os itens ativos» */
  inativados?: number;
  reativados?: number;
}

/** `consulta` precisa ser uma conexão DENTRO de BEGIN (o chamador usa `withTransaction`). */
export async function gravarPrevia(
  tx: Consulta,
  entrada: {
    industria: number;
    tabela: string;
    texto: string;
    previaId: string;
    dataTabela?: string | null;
    dataVencimento?: string | null;
    soAtivos?: boolean;
  },
): Promise<ResultadoGravacao> {
  const { industria, tabela } = entrada;
  // Uma importação por vez nesta indústria+tabela; a trava cai sozinha no COMMIT/ROLLBACK.
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
    `precos-importar:${industria}:${tabela}`,
  ]);
  const previa = await montarPrevia(tx, {
    industria,
    tabela,
    texto: entrada.texto,
    soAtivos: entrada.soAtivos,
  });
  if (previa.erros.length > 0) {
    throw new ErroPrevia(400, "ARQUIVO_INVALIDO", previa.erros[0]!);
  }
  if (previa.previaId !== entrada.previaId) {
    throw new ErroPrevia(
      409,
      "PREVIA_DESATUALIZADA",
      "A tabela mudou desde a prévia que você viu. Nada foi gravado; envie o arquivo de novo para ver a prévia atual.",
    );
  }

  const novos = previa.linhas.filter((l) => l.situacao === "produto_novo");
  const idPorLinha = new Map<number, number>();
  if (novos.length > 0) {
    const ins = await tx.query(
      `INSERT INTO cad_prod
         (pro_industria, pro_codprod, pro_codigonormalizado, pro_nome, pro_codigooriginal, pro_ncm, pro_codbarras, pro_status)
       SELECT $1, v.codprod, v.norm, v.nome, v.orig, v.ncm, v.barras, true
         FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
              AS v(codprod, norm, nome, orig, ncm, barras)
       RETURNING pro_id, pro_codprod`,
      [
        industria,
        novos.map((l) => l.codigo),
        novos.map((l) => normalizar(l.codigo)),
        novos.map((l) => l.texto.descricao ?? null),
        novos.map((l) => l.texto.codigooriginal ?? null),
        novos.map((l) => l.texto.ncm ?? null),
        novos.map((l) => l.texto.codbarras ?? null),
      ],
    );
    const porCodigo = new Map<string, number>(
      ins.rows.map((r) => [
        chaveExata(String(r.pro_codprod)),
        r.pro_id as number,
      ]),
    );
    for (const l of novos) {
      const id = porCodigo.get(chaveExata(l.codigo));
      if (id === undefined) {
        throw new ErroPrevia(
          409,
          "PREVIA_DESATUALIZADA",
          "O cadastro mudou durante a gravação. Nada foi gravado.",
        );
      }
      idPorLinha.set(l.linha, id);
    }
  }

  // Texto do cadastro de quem já existe: em branco preserva.
  const comTexto = previa.linhas.filter(
    (l) =>
      (l.situacao === "alterado" || l.situacao === "novo_na_tabela") &&
      Object.keys(l.texto).length > 0,
  );
  if (comTexto.length > 0) {
    await tx.query(
      `UPDATE cad_prod p SET
         pro_nome           = COALESCE(NULLIF(v.nome, ''),  p.pro_nome),
         pro_codigooriginal = COALESCE(NULLIF(v.orig, ''),  p.pro_codigooriginal),
         pro_ncm            = COALESCE(NULLIF(v.ncm, ''),   p.pro_ncm),
         pro_codbarras      = COALESCE(NULLIF(v.barras,''), p.pro_codbarras)
        FROM unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::text[])
             AS v(id, nome, orig, ncm, barras)
       WHERE p.pro_id = v.id AND p.pro_industria = $6`,
      [
        comTexto.map((l) => l.proId),
        comTexto.map((l) => l.texto.descricao ?? null),
        comTexto.map((l) => l.texto.codigooriginal ?? null),
        comTexto.map((l) => l.texto.ncm ?? null),
        comTexto.map((l) => l.texto.codbarras ?? null),
        industria,
      ],
    );
  }

  const aGravar = previa.linhas.filter(
    (l) =>
      l.situacao === "alterado" ||
      l.situacao === "novo_na_tabela" ||
      l.situacao === "produto_novo",
  );
  if (aGravar.length > 0) {
    const ids = aGravar.map((l) => l.proId ?? idPorLinha.get(l.linha)!);
    // Só o que o ARQUIVO informou (> 0) entra como valor; o resto vai NULL e o ON CONFLICT preserva o atual.
    const col = (c: CampoNumerico) =>
      aGravar.map((l) =>
        informado(l.arquivo[c] ?? undefined) ? (l.arquivo[c] as number) : null,
      );
    await tx.query(
      `INSERT INTO cad_tabelaspre
         (itab_idprod, itab_idindustria, itab_industria, itab_tabela,
          itab_precobruto, itab_precopromo, itab_precoespecial, itab_ipi, itab_st,
          itab_descontoadd, itab_prepeso, itab_datatabela, itab_datavencimento, itab_status)
       SELECT
          unnest($1::int[]), $2, $2, $3,
          unnest($4::float8[]), unnest($5::float8[]), unnest($6::float8[]), unnest($7::float8[]), unnest($8::float8[]),
          unnest($9::float8[]), unnest($10::float8[]), $11::date, $12::date, true
       -- EM BRANCO PRESERVA (CLAUDE.md regra 6): valor NULL ou 0 do arquivo nunca sobrescreve o que já está gravado.
       ON CONFLICT (itab_idprod, itab_tabela) DO UPDATE SET
         itab_precobruto    = COALESCE(NULLIF(EXCLUDED.itab_precobruto,    0), cad_tabelaspre.itab_precobruto),
         itab_precopromo    = COALESCE(NULLIF(EXCLUDED.itab_precopromo,    0), cad_tabelaspre.itab_precopromo),
         itab_precoespecial = COALESCE(NULLIF(EXCLUDED.itab_precoespecial, 0), cad_tabelaspre.itab_precoespecial),
         itab_ipi           = COALESCE(NULLIF(EXCLUDED.itab_ipi,           0), cad_tabelaspre.itab_ipi),
         itab_st            = COALESCE(NULLIF(EXCLUDED.itab_st,            0), cad_tabelaspre.itab_st),
         itab_descontoadd   = COALESCE(NULLIF(EXCLUDED.itab_descontoadd,   0), cad_tabelaspre.itab_descontoadd),
         itab_prepeso       = COALESCE(NULLIF(EXCLUDED.itab_prepeso,       0), cad_tabelaspre.itab_prepeso),
         itab_datatabela    = COALESCE(EXCLUDED.itab_datatabela,     cad_tabelaspre.itab_datatabela),
         itab_datavencimento= COALESCE(EXCLUDED.itab_datavencimento, cad_tabelaspre.itab_datavencimento)`,
      [
        ids,
        industria,
        tabela,
        col("precobruto"),
        col("precopromo"),
        col("precoespecial"),
        col("ipi"),
        col("st"),
        col("descontoadd"),
        col("prepeso"),
        entrada.dataTabela || null,
        entrada.dataVencimento || null,
      ],
    );
  }

  let inativados: number | undefined;
  let reativados: number | undefined;
  if (entrada.soAtivos) {
    /* Trava: sem NENHUM item reconhecido, o «inativar o que não está no arquivo» esvaziaria o catálogo da indústria. */
    const presentes = previa.linhas
      .filter(linhaAtiva)
      .map((l) => l.proId ?? idPorLinha.get(l.linha))
      .filter((id): id is number => typeof id === "number");
    if (presentes.length === 0) {
      throw new ErroPrevia(
        400,
        "SEM_ITEM_ATIVO_NO_ARQUIVO",
        "O arquivo não traz nenhum item reconhecido: no modo «só os itens ativos» isso inativaria o catálogo inteiro da indústria. Nada foi gravado.",
      );
    }
    const inat = await tx.query(
      `UPDATE cad_prod SET pro_status = false
        WHERE pro_industria = $1 AND pro_status IS NOT FALSE AND NOT (pro_id = ANY($2::int[]))`,
      [industria, presentes],
    );
    const reat = await tx.query(
      `UPDATE cad_prod SET pro_status = true
        WHERE pro_industria = $1 AND pro_status = false AND pro_id = ANY($2::int[])`,
      [industria, presentes],
    );
    /* o item que volta precisa voltar também NESTA tabela (o upsert acima não mexe em `itab_status`) */
    await tx.query(
      `UPDATE cad_tabelaspre SET itab_status = true
        WHERE itab_idindustria = $1 AND itab_tabela = $2 AND itab_idprod = ANY($3::int[]) AND itab_status IS NOT TRUE`,
      [industria, tabela, presentes],
    );
    inativados = inat.rowCount ?? 0;
    reativados = reat.rowCount ?? 0;
  }

  return {
    previaId: previa.previaId,
    tabela,
    industria,
    alterados: previa.totais.alterados,
    produtosNovos: previa.totais.produtosNovos,
    novosNaTabela: previa.totais.novosNaTabela,
    gravadas: aGravar.length,
    ...(entrada.soAtivos ? { inativados, reativados } : {}),
  };
}
