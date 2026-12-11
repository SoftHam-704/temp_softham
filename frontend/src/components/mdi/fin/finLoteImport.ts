/* ============================================================
   finLoteImport — lógica PURA do LANÇAMENTO DE VÁRIAS CONTAS (FIN item 3, 03/11/2026).
   Funcionalidade NOVA do V2 (o V1 só tinha "uma conta × N parcelas"): cola-se uma planilha (Excel/CSV) e cada linha vira
   UMA conta com 1 parcela. Esta parte só LÊ e VALIDA o texto: nada é enviado daqui, nada sai do navegador.

   Regras (conservadoras — a validar pelo Hamilton):
   - separador: tab (colar do Excel), ponto e vírgula ou vírgula; aspas duplas protegem separador e quebra de linha;
   - cabeçalho OPCIONAL: se a 1ª linha traz 2+ nomes de coluna conhecidos, ela é o cabeçalho e as colunas são lidas pelo
     nome (em qualquer ordem); senão vale a ordem padrão: descrição, favorecido, documento, emissão, vencimento, valor,
     centro de custo, plano de contas, observação;
   - valor com vírgula decimal BR ("1.234,56", "R$ 10,5"), datas dd/mm/aaaa (ou aaaa-mm-dd); linhas vazias são ignoradas;
   - favorecido por CÓDIGO (o número do cadastro) ou por NOME exato (sem diferenciar maiúscula/acento); nome repetido
     é erro (use o código); centro/plano por código, id ou descrição exata;
   - texto que começa com = + - @ vira ERRO da linha (poderia virar fórmula ao abrir em planilha);
   - emissão em branco = hoje.
   As mesmas regras de limites do servidor (validar-conta.ts) são repetidas aqui só para dar o erro ANTES: o servidor
   continua sendo a lei e valida tudo de novo na prévia (simular=1) e na gravação.
   ============================================================ */
import { dataValida } from "./finLote";

export const LOTE_CONTAS_MAX_LINHAS = 500;
export const TETO_VALOR_CENTAVOS = 99_999_999_999; // R$ 999.999.999,99 (validar-conta.ts)

export type CampoImport =
  | "descricao"
  | "favorecido"
  | "documento"
  | "emissao"
  | "vencimento"
  | "valor"
  | "centro"
  | "plano"
  | "observacao";

/** ordem padrão quando não há cabeçalho */
export const ORDEM_PADRAO: CampoImport[] = [
  "descricao",
  "favorecido",
  "documento",
  "emissao",
  "vencimento",
  "valor",
  "centro",
  "plano",
  "observacao",
];

export const ROTULO_CAMPO: Record<CampoImport, string> = {
  descricao: "Descrição",
  favorecido: "Favorecido",
  documento: "Nº documento",
  emissao: "Emissão",
  vencimento: "Vencimento",
  valor: "Valor",
  centro: "Centro de custo",
  plano: "Plano de contas",
  observacao: "Observação",
};

/* ————————————————— leitura do texto ————————————————— */

/** tira acento, caixa e tudo que não é letra/número: "Nº Documento" → "ndocumento" */
export const normalizar = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** Separador provável: tab > ponto e vírgula > vírgula, contando só FORA de aspas, na primeira linha com conteúdo. */
export function detectarSeparador(texto: string): "\t" | ";" | "," {
  const t = texto.replace(/^\uFEFF/, "");
  let emAspas = false;
  const cont = { "\t": 0, ";": 0, ",": 0 };
  let achouConteudo = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"') emAspas = !emAspas;
    else if (!emAspas && (c === "\n" || c === "\r")) {
      if (achouConteudo) break;
    } else if (!emAspas) {
      if (c !== " ") achouConteudo = true;
      if (c === "\t" || c === ";" || c === ",") cont[c]++;
    } else achouConteudo = true;
  }
  if (cont["\t"] > 0) return "\t";
  if (cont[";"] > 0) return ";";
  return ",";
}

/** Tabela de células (texto cru, sem trim): aspas duplas com "" como aspas literal, quebra de linha dentro de aspas, CRLF. */
export function lerTabela(texto: string, sep: string = detectarSeparador(texto)): string[][] {
  const t = texto.replace(/^\uFEFF/, "");
  const linhas: string[][] = [];
  let atual: string[] = [];
  let cel = "";
  let emAspas = false;
  const fechaLinha = () => {
    atual.push(cel);
    cel = "";
    linhas.push(atual);
    atual = [];
  };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (emAspas) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          cel += '"';
          i++;
        } else emAspas = false;
      } else cel += c;
    } else if (c === '"' && cel.trim() === "") {
      emAspas = true;
      cel = "";
    } else if (c === sep) {
      atual.push(cel);
      cel = "";
    } else if (c === "\r") {
      if (t[i + 1] === "\n") i++;
      fechaLinha();
    } else if (c === "\n") fechaLinha();
    else cel += c;
  }
  if (cel !== "" || atual.length > 0) fechaLinha();
  return linhas;
}

const SINONIMOS: Record<CampoImport, string[]> = {
  descricao: ["descricao", "descr", "historico", "descricaodaconta"],
  favorecido: ["favorecido", "fornecedor", "cliente", "parceiro", "codigofavorecido"],
  documento: [
    "documento",
    "numerodocumento",
    "ndocumento",
    "nrodocumento",
    "doc",
    "nf",
    "notafiscal",
    "ndoc",
  ],
  emissao: ["emissao", "dataemissao", "dtemissao"],
  vencimento: ["vencimento", "datavencimento", "venc", "dtvencimento", "datadevencimento"],
  valor: ["valor", "valortotal", "valorr", "valorrs", "total"],
  centro: ["centrodecusto", "centrocusto", "centro", "cc"],
  plano: ["planodecontas", "planocontas", "plano", "contacontabil"],
  observacao: ["observacao", "observacoes", "obs"],
};
const CAMPO_DO_NOME = new Map<string, CampoImport>(
  (Object.keys(SINONIMOS) as CampoImport[]).flatMap((c) =>
    SINONIMOS[c].map((n) => [n, c] as [string, CampoImport]),
  ),
);

/** A 1ª linha é cabeçalho se 2+ células são nomes de coluna conhecidos. */
export function mapearCabecalho(primeira: string[]): {
  temCabecalho: boolean;
  campos: (CampoImport | null)[];
} {
  const campos = primeira.map((c) => CAMPO_DO_NOME.get(normalizar(c)) ?? null);
  const conhecidos = campos.filter((c) => c != null);
  // um campo repetido no cabeçalho vale só na 1ª vez
  const visto = new Set<CampoImport>();
  const unicos = campos.map((c) => {
    if (c == null || visto.has(c)) return null;
    visto.add(c);
    return c;
  });
  return { temCabecalho: conhecidos.length >= 2, campos: unicos };
}

/* ————————————————— valor e data ————————————————— */

/** "1.234,56" / "R$ 10,5" / "1234.56" / "1.234" (=1234) → centavos inteiros; `null` se não der para ler com certeza. */
export function parseValorCentavos(bruto: string): number | null {
  let t = bruto
    .replace(/\u00a0/g, " ")
    .replace(/R\$/gi, "")
    .replace(/\s+/g, "");
  if (t === "") return null;
  let neg = false;
  if (t.startsWith("-")) {
    neg = true;
    t = t.slice(1);
  } else if (/^\(.*\)$/.test(t)) {
    neg = true;
    t = t.slice(1, -1);
  }
  if (!/^[\d.,]+$/.test(t)) return null;
  const temV = t.includes(",");
  const temP = t.includes(".");
  let inteiro: string;
  let frac = "";
  if (temV && temP) {
    const dec = t.lastIndexOf(",") > t.lastIndexOf(".") ? "," : ".";
    const mil = dec === "," ? "." : ",";
    const partes = t.split(dec);
    if (partes.length !== 2) return null;
    const [ip, fp] = partes;
    const re = mil === "." ? /^\d{1,3}(\.\d{3})+$/ : /^\d{1,3}(,\d{3})+$/;
    if (!re.test(ip)) return null;
    inteiro = ip.split(mil).join("");
    frac = fp;
  } else if (temV) {
    const partes = t.split(",");
    if (partes.length !== 2) return null;
    [inteiro, frac] = partes;
  } else if (temP) {
    const partes = t.split(".");
    if (partes.length > 2) {
      if (!/^\d{1,3}(\.\d{3})+$/.test(t)) return null;
      inteiro = partes.join("");
    } else if (/^\d{1,3}$/.test(partes[0]) && /^\d{3}$/.test(partes[1])) {
      inteiro = partes.join(""); // 1.234 = 1234 (milhar BR)
    } else {
      [inteiro, frac] = partes;
    }
  } else inteiro = t;
  if (!/^\d+$/.test(inteiro || "x") || !/^\d{0,2}$/.test(frac)) return null;
  const c = Number(inteiro) * 100 + Number((frac + "00").slice(0, 2));
  if (!Number.isSafeInteger(c)) return null;
  return neg ? -c : c;
}

/** dd/mm/aaaa, dd-mm-aaaa, dd.mm.aaaa, dd/mm/aa (=20aa) ou aaaa-mm-dd → AAAA-MM-DD real (2000..2100); `null` se não for. */
export function parseDataISO(bruto: string): string | null {
  const t = bruto.trim();
  let a: number, m: number, d: number;
  let x = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (x) [a, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
  else {
    x = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
    if (!x) return null;
    [d, m, a] = [Number(x[1]), Number(x[2]), Number(x[3])];
    if (x[3].length === 2) a += 2000;
  }
  const iso = `${String(a).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (!dataValida(iso) || a < 2000 || a > 2100) return null;
  return iso;
}

/** Texto que o Excel/LibreOffice trataria como fórmula ao abrir um CSV. */
export const pareceFormula = (t: string) => /^[=+\-@\t\r]/.test(t);

/* ————————————————— da planilha às linhas da prévia ————————————————— */

export type OptId = { value: string; label: string };
export type Catalogos = {
  favs: OptId[];
  /** centros de custo: `codigo` opcional */
  centros: (OptId & { codigo?: string | null })[];
  /** planos lançáveis: `codigo` opcional; label = "codigo — descrição" */
  planos: (OptId & { codigo?: string | null; descricao?: string })[];
};

/** Linha da prévia — o que o usuário vê e edita. `origem` guarda o texto original de campos que não deu para ler. */
export type LinhaPrevia = {
  key: number;
  descricao: string;
  favId: string;
  documento: string;
  emissao: string; // AAAA-MM-DD ou ""
  vencimento: string; // AAAA-MM-DD ou ""
  valorTxt: string; // "1.234,56" (máscara BR) ou ""
  centroId: string;
  planoId: string;
  observacao: string;
  origem: Partial<Record<CampoImport, string>>;
};

export type ResultadoLeitura = {
  separador: "tab" | "ponto e vírgula" | "vírgula";
  temCabecalho: boolean;
  /** linhas lidas (já sem as vazias) */
  linhas: LinhaPrevia[];
  /** avisos gerais da leitura (colunas ignoradas, etc.) */
  avisos: string[];
  /** acima do limite: nada é carregado */
  excedeu: boolean;
  totalLinhas: number;
};

const mascarar = (centavos: number) => {
  const abs = Math.abs(centavos);
  const r = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${centavos < 0 ? "-" : ""}${r},${String(abs % 100).padStart(2, "0")}`;
};

/** acha o id no catálogo pelo texto: id/código (só dígitos) ou nome exato. Devolve "" se não achou; "ambiguo" se há 2+. */
export function resolverPorTexto(
  txt: string,
  opcoes: { value: string; label: string; codigo?: string | null; descricao?: string }[],
): string {
  const t = txt.trim();
  if (!t) return "";
  if (/^\d+$/.test(t)) {
    const porCodigo = opcoes.filter((o) => o.codigo != null && o.codigo === t);
    const porId = opcoes.find((o) => o.value === String(Number(t)));
    if (porCodigo.length === 1) return porCodigo[0].value;
    if (porId) return porId.value;
  }
  const n = normalizar(t);
  const achados = opcoes.filter(
    (o) =>
      normalizar(o.label) === n ||
      (o.descricao != null && normalizar(o.descricao) === n) ||
      (o.codigo != null && normalizar(o.codigo) === n),
  );
  if (achados.length === 1) return achados[0].value;
  return achados.length > 1 ? "ambiguo" : "";
}

/**
 * Lê a planilha e monta as linhas da prévia. NÃO valida regra de negócio (isso é `validarLinhaPrevia`, sempre com o
 * valor ATUAL da célula, também depois de editada).
 */
export function lerPlanilha(
  texto: string,
  cat: Catalogos,
  hojeISO: string,
  chaveInicial = 1,
): ResultadoLeitura {
  const sep = detectarSeparador(texto);
  const tabela = lerTabela(texto, sep).filter((l) => l.some((c) => c.trim() !== ""));
  const nomeSep = sep === "\t" ? "tab" : sep === ";" ? "ponto e vírgula" : "vírgula";
  const vazio: ResultadoLeitura = {
    separador: nomeSep,
    temCabecalho: false,
    linhas: [],
    avisos: [],
    excedeu: false,
    totalLinhas: 0,
  };
  if (tabela.length === 0) return vazio;
  const cab = mapearCabecalho(tabela[0]);
  const corpo = cab.temCabecalho ? tabela.slice(1) : tabela;
  const avisos: string[] = [];
  let campos: (CampoImport | null)[];
  if (cab.temCabecalho) {
    campos = cab.campos;
    const ign = tabela[0].filter((c, i) => c.trim() && campos[i] == null);
    if (ign.length) avisos.push(`Colunas ignoradas: ${ign.map((c) => c.trim()).join(", ")}.`);
  } else {
    const largura = Math.max(...corpo.map((l) => l.length));
    campos = Array.from({ length: largura }, (_, i) => ORDEM_PADRAO[i] ?? null);
    if (largura > ORDEM_PADRAO.length)
      avisos.push(
        `A planilha tem ${largura} colunas; só as ${ORDEM_PADRAO.length} primeiras foram lidas.`,
      );
  }
  if (corpo.length > LOTE_CONTAS_MAX_LINHAS)
    return {
      ...vazio,
      temCabecalho: cab.temCabecalho,
      excedeu: true,
      totalLinhas: corpo.length,
      avisos: [
        `A planilha tem ${corpo.length} linhas e o limite é ${LOTE_CONTAS_MAX_LINHAS} por lote. Divida em mais de um lote.`,
      ],
    };

  const linhas: LinhaPrevia[] = corpo.map((cels, idx) => {
    const v: Partial<Record<CampoImport, string>> = {};
    cels.forEach((c, i) => {
      const campo = campos[i];
      if (campo && v[campo] === undefined) v[campo] = c.trim();
    });
    const g = (c: CampoImport) => v[c] ?? "";
    const origem: LinhaPrevia["origem"] = {};

    const fav = resolverPorTexto(g("favorecido"), cat.favs);
    if (g("favorecido") && !fav) origem.favorecido = g("favorecido");
    if (fav === "ambiguo") origem.favorecido = g("favorecido");
    const centro = resolverPorTexto(g("centro"), cat.centros);
    if (g("centro") && (!centro || centro === "ambiguo")) origem.centro = g("centro");
    const plano = resolverPorTexto(g("plano"), cat.planos);
    if (g("plano") && (!plano || plano === "ambiguo")) origem.plano = g("plano");

    const emis = g("emissao") ? parseDataISO(g("emissao")) : hojeISO;
    if (g("emissao") && !emis) origem.emissao = g("emissao");
    const venc = g("vencimento") ? parseDataISO(g("vencimento")) : "";
    if (g("vencimento") && !venc) origem.vencimento = g("vencimento");
    const cent = g("valor") ? parseValorCentavos(g("valor")) : null;
    if (g("valor") && cent == null) origem.valor = g("valor");

    return {
      key: chaveInicial + idx,
      descricao: g("descricao"),
      favId: fav === "ambiguo" ? "" : fav,
      documento: g("documento"),
      emissao: emis ?? "",
      vencimento: venc ?? "",
      valorTxt: cent == null ? "" : mascarar(cent),
      centroId: centro === "ambiguo" ? "" : centro,
      planoId: plano === "ambiguo" ? "" : plano,
      observacao: g("observacao"),
      origem,
    };
  });
  return {
    separador: nomeSep,
    temCabecalho: cab.temCabecalho,
    linhas,
    avisos,
    excedeu: false,
    totalLinhas: linhas.length,
  };
}

/* ————————————————— validação da linha (valor ATUAL das células) ————————————————— */

export type ErroLinha = { campo: CampoImport; msg: string };

/** "1.234,56" (máscara BR, só dígitos/ponto/vírgula) → centavos; 0 se vazio/ilegível. */
export function centavosDoTexto(txt: string): number {
  if (!txt.trim()) return 0;
  return parseValorCentavos(txt) ?? 0;
}

// eslint-disable-next-line no-control-regex -- barrar caractere de controle e o objetivo
const CONTROLE = /[\u0000-\u001F\u007F]/;

export function validarLinhaPrevia(l: LinhaPrevia, cat: Catalogos): ErroLinha[] {
  const e: ErroLinha[] = [];
  const add = (campo: CampoImport, msg: string) => e.push({ campo, msg });

  const desc = l.descricao.trim();
  if (!desc) add("descricao", "Informe a descrição.");
  else if (desc.length > 200) add("descricao", "A descrição passa de 200 caracteres.");
  else if (CONTROLE.test(desc)) add("descricao", "A descrição tem caracteres inválidos.");
  else if (pareceFormula(desc))
    add(
      "descricao",
      "A descrição começa com = + - ou @ (pode virar fórmula numa planilha). Tire esse caractere.",
    );

  if (!l.favId) {
    add(
      "favorecido",
      l.origem.favorecido
        ? `Não achei o favorecido “${l.origem.favorecido}”. Escolha na lista (use o código se o nome se repete).`
        : "Escolha o favorecido.",
    );
  } else if (!cat.favs.some((o) => o.value === l.favId))
    add("favorecido", "Favorecido não encontrado.");

  const doc = l.documento.trim();
  if (doc.length > 50) add("documento", "O nº do documento passa de 50 caracteres.");
  else if (CONTROLE.test(doc)) add("documento", "O nº do documento tem caracteres inválidos.");
  else if (doc && pareceFormula(doc))
    add(
      "documento",
      "O documento começa com = + - ou @ (pode virar fórmula). Tire esse caractere.",
    );

  if (!l.emissao)
    add(
      "emissao",
      l.origem.emissao
        ? `Emissão “${l.origem.emissao}” não é uma data válida.`
        : "Informe a emissão.",
    );
  else if (!parseDataISO(l.emissao))
    add("emissao", "Emissão inválida (use uma data real entre 2000 e 2100).");

  if (!l.vencimento)
    add(
      "vencimento",
      l.origem.vencimento
        ? `Vencimento “${l.origem.vencimento}” não é uma data válida.`
        : "Informe o vencimento.",
    );
  else if (!parseDataISO(l.vencimento))
    add("vencimento", "Vencimento inválido (use uma data real entre 2000 e 2100).");

  const c = l.valorTxt.trim() ? parseValorCentavos(l.valorTxt) : null;
  if (c == null)
    add(
      "valor",
      l.origem.valor ? `Valor “${l.origem.valor}” não pôde ser lido.` : "Informe o valor.",
    );
  else if (c <= 0) add("valor", "O valor deve ser maior que zero.");
  else if (c > TETO_VALOR_CENTAVOS)
    add("valor", "O valor passa de R$ 999.999.999,99. Confira a vírgula.");

  if (l.centroId && !cat.centros.some((o) => o.value === l.centroId))
    add("centro", "Centro de custo não encontrado.");
  if (!l.centroId && l.origem.centro)
    add(
      "centro",
      `Não achei o centro de custo “${l.origem.centro}”. Escolha na lista ou deixe em branco.`,
    );
  if (l.planoId && !cat.planos.some((o) => o.value === l.planoId))
    add("plano", "Plano de contas não encontrado.");
  if (!l.planoId && l.origem.plano)
    add(
      "plano",
      `Não achei o plano de contas “${l.origem.plano}”. Escolha na lista ou deixe em branco.`,
    );

  const obs = l.observacao.trim();
  if (obs.length > 2000) add("observacao", "A observação passa de 2000 caracteres.");
  else if (obs && pareceFormula(obs))
    add(
      "observacao",
      "A observação começa com = + - ou @ (pode virar fórmula). Tire esse caractere.",
    );
  return e;
}

/* ————————————————— duplicatas dentro do lote (a conferência com contas existentes é do servidor) ————————————————— */

export const chaveDup = (l: LinhaPrevia) =>
  `${l.favId}|${l.documento.trim().toLowerCase()}|${centavosDoTexto(l.valorTxt)}|${l.vencimento}`;

/** número da linha (1..N, posição na prévia) que cada linha repete; linhas únicas ficam fora do mapa. */
export function duplicatasNoLote(linhas: LinhaPrevia[]): Map<number, number> {
  const primeira = new Map<string, number>();
  const out = new Map<number, number>();
  linhas.forEach((l, i) => {
    if (!l.favId || !l.vencimento || centavosDoTexto(l.valorTxt) <= 0) return;
    const k = chaveDup(l);
    const ref = primeira.get(k);
    if (ref == null) primeira.set(k, i + 1);
    else out.set(i + 1, ref);
  });
  return out;
}

/* ————————————————— corpo da API ————————————————— */

export type LinhaApi = {
  descricao: string;
  id_favorecido: number;
  numero_documento: string | null;
  data_emissao: string;
  data_vencimento: string;
  valor: number;
  id_centro_custo: number | null;
  id_plano_contas: number | null;
  observacoes: string | null;
};

/** Só chamar com a linha já sem erros. `valor` em reais (2 casas). */
export function paraApi(l: LinhaPrevia): LinhaApi {
  const c = centavosDoTexto(l.valorTxt);
  return {
    descricao: l.descricao.trim(),
    id_favorecido: Number(l.favId),
    numero_documento: l.documento.trim() || null,
    data_emissao: l.emissao,
    data_vencimento: l.vencimento,
    valor: c / 100,
    id_centro_custo: l.centroId ? Number(l.centroId) : null,
    id_plano_contas: l.planoId ? Number(l.planoId) : null,
    observacoes: l.observacao.trim() || null,
  };
}

export const totalCentavosLinhas = (linhas: LinhaPrevia[]) =>
  linhas.reduce((s, l) => s + Math.max(0, centavosDoTexto(l.valorTxt)), 0);

/** Assinatura do conteúdo que seria enviado: mudou, a conferência do servidor e a chave de envio não valem mais. */
export const assinaturaLote = (linhas: LinhaPrevia[]) =>
  JSON.stringify(
    linhas.map((l) => [
      l.descricao.trim(),
      l.favId,
      l.documento.trim(),
      l.emissao,
      l.vencimento,
      centavosDoTexto(l.valorTxt),
      l.centroId,
      l.planoId,
      l.observacao.trim(),
    ]),
  );
