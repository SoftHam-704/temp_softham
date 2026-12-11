/**
 * `pivotize` — organiza as linhas planas do cubo (com a máscara `GROUPING`) em linhas × colunas.
 *
 * Função PURA: sem React, sem rede, sem relógio. É o contrato testável do motor.
 *
 * ── O que ela faz e o que NÃO faz ──────────────────────────────────────────
 * Faz: posiciona cada célula no seu (linha, coluna), monta os cabeçalhos hierárquicos (folha, subtotal, total
 * geral), ordena, calcula medidas DERIVADAS por razão de agregados no nível de cada célula (ticket = valor ÷
 * pedidos, nunca média de tickets) e COMPLETA subtotais que faltem — mas SÓ de medida aditiva/composável.
 * NÃO faz: somar medida não aditiva. Contagem distinta de clientes num subtotal NÃO é a soma dos filhos (um
 * cliente em 2 indústrias seria contado 2×: o bug do V1). Se o servidor não mandou aquele subtotal, a célula
 * fica `null` e sai um aviso — errado em silêncio é pior que vazio avisado.
 */
import {
  ID_TOTAL,
  type Cabecalho,
  type CelulaPivot,
  type DefMedida,
  type LinhaCubo,
  type Ordenacao,
  type ResultadoPivot,
  type SpecPivot,
  type ValorDim,
} from "./tipos";

const SEP = "\u0001";
const MAX_DIMS = 30; // a máscara é um inteiro de 32 bits

/** Identidade de um caminho de valores. `null` e a string "null" NÃO colidem; 5 e "5" também não. */
export function idDoCaminho(caminho: ValorDim[]): string {
  if (caminho.length === 0) return ID_TOTAL;
  return caminho
    .map((v) => (v === null ? "\u0000" : typeof v === "number" ? `n:${v}` : `s:${v}`))
    .join(SEP);
}

export function rotuloDoMembro(v: ValorDim): string {
  return v === null || v === "" ? "(vazio)" : String(v);
}

interface No {
  id: string;
  caminho: ValorDim[];
  nivel: number;
  pai: string | null; // pai estrutural (nível acima); null no nível 1 e no total
}

/** Bit da dimensão `i` (0-based) na máscara de `n` dimensões: o 1º argumento de GROUPING é o mais significativo. */
function agregada(g: number, i: number, n: number): boolean {
  return ((g >>> (n - 1 - i)) & 1) === 1;
}

/** Quantas dimensões iniciais estão PRESENTES; `-1` se o padrão não é um prefixo (ex.: falta uma do meio). */
function prefixoPresente(g: number, deslocamento: number, tamanho: number, n: number): number {
  let k = 0;
  while (k < tamanho && !agregada(g, deslocamento + k, n)) k++;
  for (let i = k; i < tamanho; i++) if (!agregada(g, deslocamento + i, n)) return -1;
  return k;
}

function comparar(a: number | string | null, b: number | string | null, direcao: 1 | -1): number {
  const na = a === null || a === undefined;
  const nb = b === null || b === undefined;
  if (na && nb) return 0;
  if (na) return 1; // vazio sempre por último, em qualquer direção
  if (nb) return -1;
  if (typeof a === "number" && typeof b === "number") return (a - b) * direcao;
  return String(a).localeCompare(String(b), "pt-BR", { numeric: true }) * direcao;
}

export function pivotize(
  cubo: LinhaCubo[],
  spec: SpecPivot,
  defs: Record<string, DefMedida>,
): ResultadoPivot {
  const L = spec.linhas.length;
  const C = spec.colunas.length;
  const n = L + C;
  const avisos: string[] = [];
  if (n > MAX_DIMS) throw new Error(`No máximo ${MAX_DIMS} dimensões (veio ${n}).`);
  for (const id of spec.medidas) {
    if (!defs[id]) throw new Error(`Medida desconhecida "${id}".`);
  }

  /* Medidas BASE necessárias: as pedidas + numerador/denominador das razões. */
  const base = new Set<string>();
  for (const id of spec.medidas) {
    const d = defs[id];
    if (d.razao) {
      base.add(d.razao.num);
      base.add(d.razao.den);
    } else base.add(id);
  }

  const nosL = new Map<string, No>();
  const nosC = new Map<string, No>();
  /* Rótulo de exibição por membro (id do caminho). Ausente = o próprio valor da chave. */
  const rotL = new Map<string, string>();
  const rotC = new Map<string, string>();
  const celulas = new Map<string, Record<string, number | string | null>>();
  const k2 = (l: string, c: string) => l + "\u0002" + c;

  const registra = (mapa: Map<string, No>, caminho: ValorDim[]): string => {
    for (let k = 0; k <= caminho.length; k++) {
      const parcial = caminho.slice(0, k);
      const id = idDoCaminho(parcial);
      if (!mapa.has(id)) {
        mapa.set(id, {
          id,
          caminho: parcial,
          nivel: k,
          pai: k <= 1 ? null : idDoCaminho(caminho.slice(0, k - 1)),
        });
      }
    }
    return idDoCaminho(caminho);
  };

  let ignoradas = 0;
  for (const r of cubo) {
    const kr = prefixoPresente(r.g, 0, L, n);
    const kc = prefixoPresente(r.g, L, C, n);
    if (kr < 0 || kc < 0) {
      ignoradas++;
      continue;
    }
    const caminhoL = spec.linhas.slice(0, kr).map((dim) => r.d[dim] ?? null);
    const caminhoC = spec.colunas.slice(0, kc).map((dim) => r.d[dim] ?? null);
    const idL = registra(nosL, caminhoL);
    const idC = registra(nosC, caminhoC);
    if (r.r) {
      for (let k = 1; k <= kr; k++) {
        const t = r.r[spec.linhas[k - 1]];
        if (t != null) rotL.set(idDoCaminho(caminhoL.slice(0, k)), t);
      }
      for (let k = 1; k <= kc; k++) {
        const t = r.r[spec.colunas[k - 1]];
        if (t != null) rotC.set(idDoCaminho(caminhoC.slice(0, k)), t);
      }
    }
    const cel: Record<string, number | string | null> = {};
    for (const m of base) if (m in r.m) cel[m] = r.m[m];
    celulas.set(k2(idL, idC), { ...(celulas.get(k2(idL, idC)) ?? {}), ...cel });
  }
  if (ignoradas > 0) {
    avisos.push(
      `${ignoradas} linha(s) do cubo ignorada(s): o nível de agrupamento não é um prefixo das dimensões pedidas.`,
    );
  }
  /* Garante os totais mesmo sem célula (o cabeçalho "Total" sempre existe). */
  registra(nosL, []);
  registra(nosC, []);

  /* ── Completa subtotais ausentes — SÓ o que compõe ────────────────────── */
  if (spec.completarAditivos !== false) {
    const filhos = (mapa: Map<string, No>) => {
      const f = new Map<string, string[]>();
      for (const no of mapa.values()) {
        const pai = no.nivel === 1 ? ID_TOTAL : no.pai;
        if (pai === null) continue;
        f.set(pai, [...(f.get(pai) ?? []), no.id]);
      }
      return f;
    };
    const filhosL = filhos(nosL);
    const filhosC = filhos(nosC);
    const compoe = (
      valores: Array<number | string | null | undefined>,
      como: DefMedida["composicao"],
    ) => {
      const v = valores.filter((x): x is number | string => x !== null && x !== undefined);
      if (v.length === 0) return null;
      if (como === "soma") return v.reduce<number>((s, x) => s + Number(x), 0);
      if (como === "max") return v.reduce((a, b) => (a >= b ? a : b));
      if (como === "min") return v.reduce((a, b) => (a <= b ? a : b));
      return null;
    };
    const naoComposta = new Set<string>();

    const completaEixo = (
      porNivelDesc: No[],
      filhosDe: Map<string, string[]>,
      outroEixo: string[],
      chave: (eixo: string, outro: string) => string,
    ) => {
      for (const no of porNivelDesc) {
        const kids = filhosDe.get(no.id);
        if (!kids || kids.length === 0) continue;
        for (const outro of outroEixo) {
          const k = chave(no.id, outro);
          const atual = celulas.get(k) ?? {};
          let mudou = false;
          for (const m of base) {
            if (atual[m] !== undefined && atual[m] !== null) continue;
            const def = defs[m];
            const como = def?.composicao ?? "nenhuma";
            if (como === "nenhuma") {
              if (kids.some((kid) => celulas.get(chave(kid, outro))?.[m] != null))
                naoComposta.add(m);
              continue;
            }
            const v = compoe(
              kids.map((kid) => celulas.get(chave(kid, outro))?.[m]),
              como,
            );
            if (v !== null) {
              atual[m] = v;
              mudou = true;
            }
          }
          if (mudou) celulas.set(k, atual);
        }
      }
    };
    const desc = (mapa: Map<string, No>) => [...mapa.values()].sort((a, b) => b.nivel - a.nivel);
    // 1º as LINHAS (para todas as colunas existentes), depois as COLUNAS (para todas as linhas).
    completaEixo(desc(nosL), filhosL, [...nosC.keys()], (l, c) => k2(l, c));
    completaEixo(desc(nosC), filhosC, [...nosL.keys()], (c, l) => k2(l, c));
    for (const m of naoComposta) {
      avisos.push(
        `"${defs[m]?.rotulo ?? m}" não é aditiva: o servidor não enviou todos os subtotais e eles ficaram em branco (nunca somados).`,
      );
    }
  }

  /* ── Medidas derivadas (razão de agregados, NO NÍVEL da célula) e saída ─ */
  const saida = new Map<string, CelulaPivot>();
  for (const [k, cel] of celulas) {
    const o: CelulaPivot = {};
    for (const id of spec.medidas) {
      const d = defs[id];
      if (d.razao) {
        const num = Number(cel[d.razao.num]);
        const den = Number(cel[d.razao.den]);
        o[id] =
          cel[d.razao.num] == null ||
          cel[d.razao.den] == null ||
          !Number.isFinite(num) ||
          !Number.isFinite(den) ||
          den === 0
            ? null
            : num / den;
      } else o[id] = cel[id] ?? null;
    }
    saida.set(k, o);
  }
  const celula = (l: string, c: string) => saida.get(k2(l, c)) ?? null;

  /* ── Cabeçalhos ordenados ───────────────────────────────────────────── */
  /** Texto de ordenação do membro: o rótulo quando existe; senão a chave (`null` = vazio, sempre por último). */
  const chaveDeOrdem = (no: No, rot: Map<string, string>): number | string | null => {
    const chave = no.caminho[no.caminho.length - 1] ?? null;
    // O membro VAZIO vai por último mesmo quando tem rótulo ("(sem rede)").
    if (chave === null) return null;
    return rot.get(no.id) ?? chave;
  };

  const ordenaPor = (ord: Ordenacao | undefined, eixo: "linha" | "coluna") => {
    const rot = eixo === "linha" ? rotL : rotC;
    if (!ord || ord === "rotulo") {
      return (a: No, b: No) => comparar(chaveDeOrdem(a, rot), chaveDeOrdem(b, rot), 1);
    }
    const dir = ord.direcao === "desc" ? -1 : 1;
    return (a: No, b: No) => {
      const ref = ord.coluna ?? ID_TOTAL;
      const va =
        eixo === "linha" ? celula(a.id, ref)?.[ord.medida] : celula(ref, a.id)?.[ord.medida];
      const vb =
        eixo === "linha" ? celula(b.id, ref)?.[ord.medida] : celula(ref, b.id)?.[ord.medida];
      const c = comparar(va ?? null, vb ?? null, dir as 1 | -1);
      return c !== 0 ? c : comparar(chaveDeOrdem(a, rot), chaveDeOrdem(b, rot), 1);
    };
  };

  const monta = (
    mapa: Map<string, No>,
    profundidade: number,
    ord: Ordenacao | undefined,
    eixo: "linha" | "coluna",
    subtotal: "depois" | "antes",
  ): Cabecalho[] => {
    const comp = ordenaPor(ord, eixo);
    const filhosDe = new Map<string | null, No[]>();
    for (const no of mapa.values()) {
      if (no.nivel === 0) continue;
      filhosDe.set(no.pai, [...(filhosDe.get(no.pai) ?? []), no]);
    }
    const out: Cabecalho[] = [];
    const emite = (no: No) => {
      const kids = (filhosDe.get(no.id) ?? []).slice().sort(comp);
      const cab: Cabecalho = {
        id: no.id,
        caminho: no.caminho,
        nivel: no.nivel,
        tipo: no.nivel === profundidade ? "folha" : "subtotal",
        rotulo:
          (eixo === "linha" ? rotL : rotC).get(no.id) ??
          rotuloDoMembro(no.caminho[no.caminho.length - 1] ?? null),
        pai: no.pai,
      };
      if (kids.length === 0) {
        out.push({ ...cab, tipo: "folha" });
        return;
      }
      if (subtotal === "antes") out.push(cab);
      for (const k of kids) emite(k);
      if (subtotal === "depois") out.push(cab);
    };
    for (const raiz of (filhosDe.get(null) ?? []).slice().sort(comp)) emite(raiz);
    out.push({ id: ID_TOTAL, caminho: [], nivel: 0, tipo: "total", rotulo: "Total", pai: null });
    return out;
  };

  const pos = spec.posSubtotal ?? "depois";
  return {
    linhas: monta(nosL, L, spec.ordenarLinhas, "linha", pos),
    colunas: monta(nosC, C, spec.ordenarColunas, "coluna", "depois"),
    celula,
    avisos,
  };
}

/** Esconde os descendentes dos grupos colapsados (o próprio grupo continua visível). */
export function visiveis(cabs: Cabecalho[], colapsados: ReadonlySet<string>): Cabecalho[] {
  if (colapsados.size === 0) return cabs;
  const porId = new Map(cabs.map((c) => [c.id, c]));
  const escondido = (c: Cabecalho): boolean => {
    let p = c.pai;
    while (p !== null) {
      if (colapsados.has(p)) return true;
      p = porId.get(p)?.pai ?? null;
    }
    return false;
  };
  return cabs.filter((c) => !escondido(c));
}

/** Δ entre duas colunas para uma linha. Base zero/ausente: sem % (`pct = null`) e `novo = true` se o alvo > 0. */
export function calcularDelta(
  res: ResultadoPivot,
  medida: string,
  linhaId: string,
  baseColId: string,
  alvoColId: string,
): { abs: number | null; pct: number | null; novo: boolean } {
  const b = res.celula(linhaId, baseColId)?.[medida];
  const a = res.celula(linhaId, alvoColId)?.[medida];
  const base = b === null || b === undefined ? 0 : Number(b);
  const alvo = a === null || a === undefined ? 0 : Number(a);
  if (!Number.isFinite(base) || !Number.isFinite(alvo))
    return { abs: null, pct: null, novo: false };
  return {
    abs: alvo - base,
    pct: base === 0 ? null : (alvo - base) / base,
    novo: base === 0 && alvo > 0,
  };
}

export type ClasseAbc = "A" | "B" | "C";

/**
 * Curva ABC sobre as linhas FOLHA, pelo total geral da medida.
 * Regra: o item que CRUZA o limite pertence à classe mais alta (acumulado ANTES dele < limite). O V1 mandava
 * esse item para a classe de baixo — diferença deliberada, a confirmar com o Hamilton. Itens com valor ≤ 0 ficam
 * fora da curva (listados em `fora`), porque participação de brinde não é Pareto.
 */
export function curvaAbc(
  res: ResultadoPivot,
  medida: string,
  limites: { a: number; b: number } = { a: 0.8, b: 0.95 },
): {
  classes: Map<string, { classe: ClasseAbc; participacao: number; acumulado: number }>;
  fora: string[];
} {
  const folhas = res.linhas
    .filter((l) => l.tipo === "folha")
    .map((l) => ({ id: l.id, v: Number(res.celula(l.id, ID_TOTAL)?.[medida] ?? 0) }));
  const fora = folhas.filter((f) => !(f.v > 0)).map((f) => f.id);
  const dentro = folhas.filter((f) => f.v > 0).sort((x, y) => y.v - x.v);
  const total = dentro.reduce((s, f) => s + f.v, 0);
  const classes = new Map<string, { classe: ClasseAbc; participacao: number; acumulado: number }>();
  let acum = 0;
  for (const f of dentro) {
    const antes = total === 0 ? 0 : acum / total;
    acum += f.v;
    classes.set(f.id, {
      classe: antes < limites.a ? "A" : antes < limites.b ? "B" : "C",
      participacao: total === 0 ? 0 : f.v / total,
      acumulado: total === 0 ? 0 : acum / total,
    });
  }
  return { classes, fora };
}
