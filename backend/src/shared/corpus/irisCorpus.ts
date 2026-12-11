// ─── InPromptCorpusProvider (Nível 0) — o cérebro da IRIS do RepOne ─────────────
// ADR-0015 (Retrieval Progressivo) + ADR-0016 (iris-corpus no Storin): o corpus
// curado é carregado/cacheado no servidor, mas a pergunta recebe uma fatia
// determinística. NADA de embeddings/vetor/chunking (Art. 22 — não construir por
// antecipação). Subir de nível no futuro é troca de adapter, sem mudar o contrato.
//
// Storin-first · cache 5 min (editar .md + sync → reflete em ≤5 min, ZERO deploy) ·
// fallback pro disco (nunca cai). Fonte da verdade = disco `T:\IRIS Global\...`;
// o bucket é a cópia servida.
//
// SELEÇÃO DA FATIA (ADR-0016 §2, lista ENXUTA — fonte única, não ampliar):
//   served === true  E  ( slot ∈ {constitution, standards, knowledge, architecture}
//                         OU  key === 'CODEX.md'
//                         OU  slot === 'products' && produto === 'repone' )
//   → adr/, playbooks/ e os OUTROS produtos ficam FORA do runtime (registro de
//     decisão/processo de build; a curadoria destila pra knowledge/ o que a IRIS
//     precisar em runtime).
import fs from "fs";
import path from "path";
import { isPerguntaComplexa } from "../../modules/iris/router";
import { ehPerguntaDeJulgamento } from "../../modules/iris/environment.controller";
import { storinEnabled, getText, getJson, corpusBucket } from "./storin";

/**
 * Fallback de disco — SEM default.
 *
 * Antes o default era `"T:/IRIS Global/softham-corpus"`: a letra de uma unidade de
 * rede mapeada numa estação específica. Numa máquina que não tem esse mapeamento
 * (CI, servidor, o próximo dev que clonar), o fallback vira caminho inexistente —
 * e como `fromDisk()` devolve `null` em silêncio, a IRIS ficaria **sem corpus
 * nenhum** exatamente no dia em que o Storin cair, que é o único dia em que este
 * caminho é lido.
 *
 * (Recado do Supervisor, 07/09/2026. ⚠️ A premissa dele — "T: não resolve" — vale
 * para a estação DELE: aqui o `T:` está montado e o Corpus está lá, com o CODEX de
 * 01/09. O defeito não é o caminho estar morto; é ele ser o endereço da máquina de
 * uma pessoa, embutido no código de todas.)
 *
 * Sem valor, `fromDisk()` desliga o fallback em vez de apontar para lugar nenhum —
 * e o `health` continua acusando `mode==='disk'` com credencial presente.
 */
const DISK_ROOT = process.env.IRIS_CORPUS_DISK || "";
const PRODUTO = "repone";
const SHARED_SLOTS = new Set([
  "constitution",
  "standards",
  "knowledge",
  "architecture",
]);
const TTL_MS = 5 * 60 * 1000;

type DocMeta = {
  slot: string;
  produto: string | null;
  served: boolean;
  key: string;
  size?: number;
};

/** A MESMA regra de `classifica()` do sync-iris-corpus.js — usada no fallback de
    disco (o disco não tem manifest.json; classificamos por caminho, 1:1 com o sync). */
function classifica(rel: string): DocMeta {
  const segs = rel.split("/");
  const nome = segs[segs.length - 1];
  const slot = segs.length > 1 ? segs[0] : "root";
  const produto = slot === "products" && segs.length > 2 ? segs[1] : null;
  // `_` em QUALQUER segmento do caminho marca curadoria (não-servido) — não só no
  // nome do arquivo. Sugestão do Curador no gate de 2026-07-27: com isso, marcar a
  // PASTA basta (`_iris-compartilhada/`), e a convenção fica natural de usar; antes,
  // renomear só a pasta não excluía nada, porque o teste olhava apenas o nome.
  // ⚠️ Isto vale para o caminho de DISCO. No caminho Storin, o `served` vem do
  // manifest — quem o calcula é o `sync-iris-corpus.js` (domínio do Curador).
  const served = !(
    segs.some((s) => s.startsWith("_")) ||
    nome === "README.md" ||
    rel.startsWith("contexto/")
  );
  return { slot, produto, served, key: rel };
}

/** Docs da RAIZ do bucket que são doutrina de Nível 0 — têm que estar no prompt de
    TODA IRIS. O `CODEX-DA-IRIS.md` estava FALTANDO aqui (achado da varredura do
    Corpus, 2026-07-27): o próprio arquivo declara que "o loader de cada Maestro
    precisa incluir este arquivo… enquanto não incluir, a doutrina NÃO está ativa
    naquele produto — e dizer que está seria a 'hipótese vestida de fato' que ela
    mesma proíbe" (`CODEX-DA-IRIS.md:3-6`), e a régua de "pode ligar" do
    `PLY-003-Dar-IRIS-a-um-Produto.md:136` lista o boot-check dele. */
const RAIZ_DOUTRINA = new Set(["CODEX.md", "CODEX-DA-IRIS.md"]);

/**
 * ✂️ EXCLUSÃO DE BUILD-TIME (2026-07-27, autorizado por Hamilton — "pode enxugar").
 *
 * A fatia estava em **355 KB ≈ 89% do teto de ~100k tokens do Nível 0** (ADR-0015/0016),
 * e ~102 KB dela era material de ENGENHARIA entrando no prompt de TODA conversa de REP —
 * contra NAV-004 ("o contexto deve conter apenas o necessário", `010-COGNITIVE-NAVIGATION.md`).
 *
 * O critério é **para quem o documento foi escrito**:
 *  - fala com quem CONSTRÓI o sistema  → build-time → FORA do prompt do REP;
 *  - fala com quem ATENDE o REP (doutrina de comportamento, regra de negócio) → DENTRO.
 *
 * NÃO é allowlist de propósito: slot novo com conteúdo de runtime continua entrando
 * sozinho (o "zero deploy" do PLY-002 é preservado). Só o que foi MEDIDO como
 * build-time é barrado, e cada exclusão tem motivo escrito — pra o Curador auditar.
 */
const EXCLUI_PREFIXO = [
  // Briefings/missões para CONSTRUIR o pacote de UI da IRIS (projeto, não doutrina).
  "architecture/iris-compartilhada/",
];
const EXCLUI_PADRAO: { re: RegExp; porque: string }[] = [
  {
    // PADRAO-* são normas de ENGENHARIA (como construir: login master-tenant, cache
    // de LLM, provider, memória modular, manual→vídeo, usuário read-only). O REP
    // nunca pergunta sobre isso; quem consulta é o time que constrói.
    re: /^knowledge\/PADRAO-/,
    porque: "norma de engenharia (build-time)",
  },
  {
    // VISAO-* é visão institucional da SoftHam/plataforma — material de estratégia.
    re: /^architecture\/VISAO-/,
    porque: "visão institucional (build-time)",
  },
  {
    // Padrões de construção de agente/plataforma, não comportamento da IRIS.
    re: /^architecture\/(REF-EVE-|REF-AIOS-|REF-Worker-|llm-propria-|contratos-da-plataforma)/,
    porque: "arquitetura de plataforma (build-time)",
  },
];

/** Um doc é material de construção (não deve entrar no prompt de runtime do REP)? */
function ehBuildTime(key: string): boolean {
  return (
    EXCLUI_PREFIXO.some((p) => key.startsWith(p)) ||
    EXCLUI_PADRAO.some(({ re }) => re.test(key))
  );
}

/** A fatia servida à IRIS do RepOne. Só markdown entra no prompt. */
function selecionado(d: DocMeta): boolean {
  if (!d.served) return false;
  if (!d.key.endsWith(".md")) return false;
  if (ehBuildTime(d.key)) return false;
  return (
    SHARED_SLOTS.has(d.slot) ||
    RAIZ_DOUTRINA.has(d.key) ||
    (d.slot === "products" && d.produto === PRODUTO)
  );
}

/** Ordem de leitura determinística e legível:
    constituição → CODEX → padrões → conhecimento → arquitetura → repone. */
const SLOT_ORDER: Record<string, number> = {
  constitution: 0,
  root: 1, // CODEX.md
  standards: 2,
  knowledge: 3,
  architecture: 4,
  products: 5,
};
function ordena(a: string, b: string): number {
  const sa = SLOT_ORDER[a.split("/")[0]] ?? 9;
  const sb = SLOT_ORDER[b.split("/")[0]] ?? 9;
  return sa !== sb ? sa - sb : a.localeCompare(b);
}

/**
 * Envelope com proveniência — a IRIS (e a prova) sabem de onde veio cada trecho.
 *
 * NORMALIZAÇÃO CANÔNICA (Achado 1 do curador do IRIS Global): este é o ponto ÚNICO
 * onde Storin e disco convergem, então normalizamos AQUI pra o prompt sair
 * byte-IDÊNTICO seja qual for a fonte. Sem isso, CRLF (disco Windows) vs LF (Storin),
 * BOM, ou trim inconsistente (o disco trimava, o Storin não) fabricam dois prefixos
 * diferentes → o cache cross-REP racha (REP servido do Storin não lê o cache do REP
 * servido do disco) e cada um paga o corpus cheio, calado. LF + sem-BOM + trim = uma
 * saída só.
 */
function envelope(key: string, text: string): string {
  let canon = text;
  if (canon.charCodeAt(0) === 0xfeff) canon = canon.slice(1); // remove BOM
  canon = canon.replace(/\r\n?/g, "\n").trim(); // CRLF/CR → LF + trim consistente
  return `<!-- corpus: ${key} -->\n${canon}`;
}

/** Caminho primário: baixa o manifest.json do bucket, filtra a fatia, lê os .md. */
async function fromStorin(): Promise<string | null> {
  if (!storinEnabled()) return null;
  try {
    const manifest = await getJson<{ docs: DocMeta[] }>("manifest.json");
    const keys = (manifest.docs || [])
      .filter(selecionado)
      .map((d) => d.key)
      .sort(ordena);
    if (!keys.length) return null;
    const parts: string[] = [];
    for (const key of keys) {
      try {
        const t = await getText(key);
        if (t) parts.push(envelope(key, t));
      } catch {
        /* doc listado no manifest mas ausente no bucket: ignora, não derruba */
      }
    }
    return parts.length ? parts.join("\n\n") : null;
  } catch (e: unknown) {
    console.error(
      "⚠️ [iris-corpus] fromStorin falhou — fallback disco:",
      (e as Error)?.message,
    );
    return null;
  }
}

function walk(dir: string, base: string, out: string[] = []): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    if (name.startsWith(".")) continue;
    const full = path.join(dir, name);
    let st: fs.Stats;
    try {
      st = fs.statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(full, base, out);
    else out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out;
}

/** Fallback: monta a MESMA fatia a partir do disco canônico (sem manifest — replica
    a classificação por caminho). Nunca lança; retorna null se a pasta não existir. */
function fromDisk(): string | null {
  // Sem `IRIS_CORPUS_DISK` no ambiente não há fallback de disco — e é melhor assim
  // que apontar para o disco mapeado de outra máquina (ver DISK_ROOT).
  if (!DISK_ROOT) return null;
  if (!fs.existsSync(DISK_ROOT)) return null;
  const rels = walk(DISK_ROOT, DISK_ROOT)
    .filter((rel) => selecionado(classifica(rel)))
    .sort(ordena);
  if (!rels.length) return null;
  const parts: string[] = [];
  for (const rel of rels) {
    try {
      const t = fs.readFileSync(path.join(DISK_ROOT, rel), "utf8").trim();
      if (t) parts.push(envelope(rel, t));
    } catch {
      /* ignora arquivo ilegível */
    }
  }
  return parts.length ? parts.join("\n\n") : null;
}

let _cache: { text: string; source: "storin" | "disk"; at: number } | null =
  null;

/** O system prompt da IRIS do RepOne — Storin-first, cache 5 min, fallback disco.
    NUNCA lança: no pior caso retorna '' (string vazia) e o V2 sobe mesmo assim. */
export async function getIrisCorpusPrompt(): Promise<string> {
  try {
    if (_cache && Date.now() - _cache.at < TTL_MS) return _cache.text;
    const s = await fromStorin();
    if (s) {
      _cache = { text: s, source: "storin", at: Date.now() };
      return s;
    }
    const d = fromDisk();
    if (d) {
      _cache = { text: d, source: "disk", at: Date.now() };
      return d;
    }
    return "";
  } catch (e: unknown) {
    console.error(
      "⚠️ [iris-corpus] getIrisCorpusPrompt erro:",
      (e as Error)?.message,
    );
    return "";
  }
}

export interface IrisContextResult {
  /** Texto selecionado para este turno; nunca contém documentos não pontuados. */
  text: string;
  selectedKeys: string[];
  totalKeys: number;
}

/**
 * Seleciona uma fatia pequena do corpus para a pergunta atual.
 *
 * O corpus completo continua sendo carregado/cacheado para preservar a fonte e
 * o fallback Storin/disco. O que muda é o que atravessa a fronteira paga do
 * modelo: apenas documentos cujo caminho ou conteúdo tem relação lexical com a
 * pergunta. A persona, as leis e o dicionário de ferramentas continuam nos
 * blocos fixos de `systemPrompt.ts`.
 *
 * Isto é recuperação determinística, não uma autorização de ferramenta: a
 * seleção só reduz contexto. A autorização continua nas tools e no escopo do
 * token. Sem correspondência, devolvemos corpus vazio e o modelo deve usar as
 * tools nomeadas ou declarar que não sabe.
 */
export function selectIrisContext(
  corpus: string,
  question: string,
): IrisContextResult {
  const docs = [
    ...corpus.matchAll(
      /<!-- corpus: (.+?) -->\n([\s\S]*?)(?=\n\n<!-- corpus: |$)/g,
    ),
  ]
    .map((m) => ({ key: m[1] ?? "", text: m[2] ?? "" }))
    .filter((d) => d.key && d.text);

  if (!docs.length) return { text: "", selectedKeys: [], totalKeys: 0 };

  const normalizar = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-BR");
  const stop = new Set([
    "para",
    "como",
    "qual",
    "quais",
    "quando",
    "onde",
    "quem",
    "porque",
    "isso",
    "este",
    "esta",
    "esse",
    "essa",
    "mais",
    "menos",
    "minha",
    "meus",
    "meu",
    "uma",
    "umas",
    "uns",
    "dos",
    "das",
    "com",
    "sem",
    "sobre",
    "entre",
    "pelos",
    "pelas",
    "todos",
    "todas",
    "hoje",
    "ano",
  ]);
  const tokens = normalizar(question)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4 && !stop.has(t));
  const uniqueTokens = [...new Set(tokens)];
  if (!uniqueTokens.length)
    return { text: "", selectedKeys: [], totalKeys: docs.length };

  // O caminho OpenAI não faz uma segunda chamada só para classificar a pergunta.
  // Quando há sinais claros de cruzamento/relatório, force o dicionário detalhado
  // (se estiver no corpus) para não deixar a seleção lexical remover justamente
  // a referência usada pela tool de SQL livre.
  const perguntaComplexa = isPerguntaComplexa(question);
  const dicionario = perguntaComplexa
    ? docs.find((d) =>
        d.key.toLowerCase().includes("dicionario-consulta-livre"),
      )
    : undefined;

  /* 🔴 OS OFÍCIOS, protegidos do corte (2026-08-31 — achado do Curador).
     ─────────────────────────────────────────────────────────────────────────
     O score é LEXICAL: conta quantas palavras da pergunta aparecem no texto.
     Ele não sabe distinguir "documento que descreve o sistema" de "documento
     que ensina a DECIDIR" — e os primeiros são grandes.

     Medido pelo Curador numa pergunta de julgamento real: `regras-negocio.md`
     (12KB) e `mapa-sistema-completo.md` (17KB) consumiram 29 dos 60KB do
     orçamento e empurraram para fora o `oficio-decisoes.md` — justamente o que
     responderia "vale a pena ligar?".

     Um documento de 2KB que ensina a julgar não pode perder espaço para um de
     17KB que lista telas. Quando a pergunta pede DECISÃO, os ofícios entram
     antes do corte — o mesmo mecanismo que já protegia o dicionário. */
  const oficiosForcados = ehPerguntaDeJulgamento(question)
    ? docs.filter((d) => /(^|\/)oficio[-_]/i.test(d.key))
    : [];

  const scored = docs
    .map((doc) => {
      const key = normalizar(doc.key);
      const body = normalizar(doc.text);
      let score = 0;
      for (const token of uniqueTokens) {
        if (key.includes(token)) score += 4;
        if (body.includes(token)) score += 1;
      }
      return { ...doc, score };
    })
    .filter((doc) => doc.score > 0)
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));

  /* Os documentos forçados entram antes do corte e não podem ser descartados
     por falta de espaço; o restante da seleção continua sujeito ao orçamento. */
  const forcados = [...(dicionario ? [dicionario] : []), ...oficiosForcados];
  if (forcados.length > 0) {
    const chaves = new Set(forcados.map((d) => d.key));
    const resto = scored.filter((doc) => !chaves.has(doc.key));
    scored.splice(
      0,
      scored.length,
      ...forcados.map((d) => ({ ...d, score: Number.MAX_SAFE_INTEGER })),
      ...resto,
    );
  }

  const maxChars = Number(process.env.IRIS_CONTEXT_MAX_CHARS || 60000);
  const limite = Number.isFinite(maxChars) && maxChars > 0 ? maxChars : 60000;
  const escolhidos: typeof scored = [];
  let chars = 0;
  for (const doc of scored) {
    const trecho = `<!-- corpus: ${doc.key} -->\n${doc.text}`;
    const forcado = dicionario?.key === doc.key;
    if (!forcado && escolhidos.length > 0 && chars + trecho.length > limite)
      continue;
    escolhidos.push(doc);
    chars += trecho.length + 2;
    if (chars >= limite) break;
  }

  return {
    text: escolhidos
      .map((d) => `<!-- corpus: ${d.key} -->\n${d.text}`)
      .join("\n\n"),
    selectedKeys: escolhidos.map((d) => d.key),
    totalKeys: docs.length,
  };
}

export async function getIrisContextForQuestion(
  question: string,
): Promise<IrisContextResult> {
  return selectIrisContext(await getIrisCorpusPrompt(), question);
}

/** Estado do corpus para health/prova — STATS + o DETECTOR DE FALLBACK SILENCIOSO
    (ADR-0016). Devolve nomes de arquivo (keys), NUNCA o conteúdo.

    Regra do detector:
    - `mode` = a fonte REAL de onde o prompt foi montado ('storin' | 'disk').
    - credencial presente MAS `mode==='disk'` → o Storin FALHOU e caímos no disco
      sem ninguém pedir → **fallback silencioso** → `ok:false` + `warning`.
    - sem credencial → 'disk' é o esperado → `ok:true`.
    - corpus vazio (nem nuvem nem disco deram conteúdo) → `ok:false` (algo quebrou). */
export async function getIrisCorpusStatus() {
  const text = await getIrisCorpusPrompt();
  const keys = [...text.matchAll(/<!-- corpus: (.+?) -->/g)].map((m) => m[1]);
  const mode: "storin" | "disk" = _cache?.source ?? "disk";
  const credsPresent = storinEnabled();
  const empty = text.length === 0;
  const silentFallback = credsPresent && mode === "disk";
  const warning = silentFallback
    ? "fallback silencioso — credencial presente mas leitura Storin falhou"
    : empty
      ? "corpus vazio — nem Storin nem disco retornaram conteúdo"
      : undefined;
  return {
    ok: !silentFallback && !empty,
    mode,
    docs: keys.length,
    bytes: text.length,
    slots: [...new Set(keys.map((k) => k.split("/")[0]))].sort(),
    bucket: corpusBucket() ?? null,
    geradoEm: new Date().toISOString(),
    credsPresent,
    ...(warning ? { warning } : {}),
    // detalhe de fatia (prova de seleção por produto — critério de aceite do provider)
    keys,
    hasReadonlyPattern: keys.includes(
      "knowledge/PADRAO-usuario-banco-readonly.md",
    ),
    hasReponeContexto: keys.includes("products/repone/contexto.md"),
    hasQuickcash: keys.some((k) => k.startsWith("products/quickcash/")),
  };
}

/** Força releitura na próxima chamada (ex.: pra provar o zero-deploy sem esperar o TTL). */
export function clearIrisCorpusCache(): void {
  _cache = null;
}
