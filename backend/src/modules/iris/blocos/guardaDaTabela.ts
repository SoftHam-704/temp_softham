/* ============================================================================
   A GUARDA DA TABELA NO TEXTO — só com os blocos (F2, item 21).

   Medido em 08/12/2026 (provedor OpenAI): mesmo com o lembrete no prompt, o modelo escreveu a tabela em
   markdown no texto em 3 de 4 respostas, e a tela já desenhava a mesma tabela como bloco. Esta guarda tira a
   tabela do TEXTO quando (e só quando) o envelope do turno traz uma `relacao`.

   Funciona por linha, sem esperar o fim da resposta:
     · texto de linha que NÃO começa (depois de espaços) com `|` sai na hora;
     · linha que começa com `|` espera o `\n`; um bloco de linhas assim que tem cabeçalho + separador (`|---|`)
       é tabela e fica RETIDO; o que não é tabela sai (no fim do bloco), nunca fica retido para sempre;
     · no fim do turno, com `relacao` no envelope o retido é descartado; sem ela, o retido sai como texto
       (nada se perde). Cliente fora ou turno cancelado: nada é enviado.

   A GUARDA DE LISTA (rodada única da F2, R1; achados P4, P6 e P7). O modelo passou a repetir a mesma tabela como
   LISTA (um item por linha, ou item numerado com sublinhas):
     · linha que pode abrir uma lista (`N.`, `N)`, `-`, `*`, `•`), o título logo antes dela e a frase que termina em
       `:` antes dela ficam retidos; o que vem antes sai na hora (a linha corrente sai frase a frase);
     · lista com menos de 3 itens de topo sai no lugar; com 3 ou mais, espera o fim do turno;
     · no fim, é DUPLICATA se 80% dos itens trazem o texto de uma célula de uma `relacao` do envelope: sai ela, o
       título e a frase de chamada (nunca a frase anterior na mesma linha). Senão, sai intacta, no lugar
       dela (o texto que veio depois também espera, para a ordem não mudar).
   ============================================================================ */

/** Separador GFM: `|---|:--:|` (mesma regra do `tabelaDoTexto.ts`). */
const SEPARADOR = /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/;

function celulasDe(linha: string): number {
  return linha
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split("|")
    .filter((c) => c.trim() !== "").length;
}

/** Índice do cabeçalho da tabela dentro do bloco de linhas com `|` (-1 = não é tabela). */
function inicioDaTabela(linhas: string[]): number {
  for (let i = 0; i < linhas.length - 1; i++) {
    if (
      celulasDe(linhas[i]) >= 2 &&
      SEPARADOR.test(linhas[i + 1].replace(/\r?\n$/, ""))
    )
      return i;
  }
  return -1;
}

/* ------------------------------------------------------------------ a lista (R1) */

const ITEM = /^\s*(\d+[.)]|[-*•])\s+\S/;
const TITULO = /^\s*(#{1,6}\s+\S.*|\*\*[^*\n]+\*\*\s*)$/;

function tipoDaLinha(linha: string): "item" | "titulo" | "outro" {
  const t = linha.replace(/\r?\n$/, "");
  if (ITEM.test(t)) return "item";
  return TITULO.test(t) ? "titulo" : "outro";
}

/** Começo de linha ainda incompleta: `false` = com certeza não é item nem título (pode sair já). */
function podeSerLista(inicio: string): boolean {
  const t = inicio.trimStart();
  if (/^(\d+[.)]|[-*•]|#{1,6})(\s|$)/.test(t) || /^\d+$/.test(t)) return true;
  return /^\*\*/.test(t) && !/^\*\*[^*\n]+\*\*\s*\S/.test(t);
}

const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\*/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** O que se compara com as tabelas: os itens de topo; numa lista ANINHADA («- Top clientes:» com os nomes embaixo,
 *  panorama visto em 08/12) com menos de 3 de topo, as linhas de item, sem as que só abrem um grupo (terminam em `:`). */
function unidades(l: { itens: string[]; texto: string }): string[] {
  if (l.itens.length >= 3) return l.itens;
  return l.texto.split("\n").filter((x) => ITEM.test(x) && !/:\**\s*$/.test(x));
}

/** 80% dos itens de topo trazem o texto de alguma célula (4+ caracteres) das tabelas desenhadas, ou o número
 *  inteiro de um cartão de indicador. */
function ehDuplicata(
  itens: string[],
  celulas: string[],
  numeros: readonly string[],
): boolean {
  const comCelula = itens.filter((item) => {
    const t = normalizar(item);
    return (
      celulas.some((c) => t.includes(c)) ||
      /* «281» não casa dentro de «12.810»: o número do item é comparado inteiro */
      (t.match(/\d+(?:[.,]\d+)*/g) ?? []).some((n) => numeros.includes(n))
    );
  });
  return comCelula.length / itens.length >= 0.8;
}

/** As células de TEXTO das `relacao` do envelope (o que a lista do modelo repetiria). */
export function celulasDasRelacoes(
  blocos: ReadonlyArray<{ tipo: string; dados: unknown }>,
): string[] {
  return blocos
    .filter((b) => b.tipo === "relacao")
    .flatMap(
      (b) => (b.dados as { linhas: Array<Record<string, unknown>> }).linhas,
    )
    .flatMap((linha) => Object.values(linha))
    .filter((v): v is string => typeof v === "string");
}

/** Os números que a tela já desenha, como o texto os escreveria: «73.735.499,67», «4.259», «281». O panorama
 *  repetia em lista os cartões e depois os meses do gráfico (tela e prova de 08/12). Fora do cartão, só números
 *  longos (5+ caracteres): um «8» ou «281» solto numa tabela casaria com frase que não é repetição. */
export function numerosDesenhados(
  blocos: ReadonlyArray<{ tipo: string; dados: unknown }>,
): string[] {
  const achados = new Set<string>();
  const andar = (v: unknown, minimo: number) => {
    if (typeof v === "number") {
      const formas = [v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })];
      formas.push(v.toLocaleString("pt-BR", { minimumFractionDigits: 2 }));
      for (const n of formas) if (n.length >= minimo) achados.add(n);
    } else if (v && typeof v === "object")
      for (const x of Object.values(v)) andar(x, minimo);
  };
  for (const b of blocos) andar(b.dados, b.tipo === "metrica" ? 3 : 5);
  return [...achados];
}

/** Pedaço retido que antecede a lista; sai junto com ela se for duplicata. */
interface Antes {
  tipo: "chamada" | "titulo" | "branco";
  texto: string;
  /** `chamada`: havia frase anterior, já enviada, na mesma linha. */
  meioDaLinha?: boolean;
}

interface Lista {
  antes: Antes[];
  texto: string;
  /** Um texto por item de topo (com as sublinhas dele). */
  itens: string[];
  numerada: boolean;
  recuo: number;
}

/* O vocabulário do REP é VENDAS. O lembrete no prompt não segura o modelo («já faturou», prova de 08/12), então a
   troca é feita no texto que sai. «valor de vendas» mantém o masculino singular de «faturamento». «faturado» e
   «fatura» ficam: são situação de pedido e documento financeiro. */
const VOCABULARIO: Record<string, string> = {
  faturamento: "valor de vendas",
  faturou: "vendeu",
  faturando: "vendendo",
  faturaram: "venderam",
  faturamos: "vendemos",
};

export function falarEmVendas(texto: string): string {
  return texto.replace(
    /fatur(?:amento|ou|ando|aram|amos)(?![A-Za-zÀ-ÿ])/gi,
    (achado) => {
      const troca = VOCABULARIO[achado.toLowerCase()];
      if (achado === achado.toUpperCase()) return troca.toUpperCase();
      return achado[0] === "F"
        ? troca[0].toUpperCase() + troca.slice(1)
        : troca;
    },
  );
}

/** Fim de um pedaço que ainda pode virar uma das palavras acima (o delta corta a palavra no meio). */
const PALAVRA_PELA_METADE = /(?:f|fa|fat|fatu|fatur[a-z]*)$/i;

export function criarGuardaDaTabela(enviar: (texto: string) => void) {
  type Modo = "inicio" | "livre" | "bloco" | "candidata";
  let modo: Modo = "inicio";
  let espacos = "";
  let linhaAtual = "";
  let bloco: string[] = [];
  let retido = "";
  let linhasRetidas = 0;
  let colapsar = false;
  let nlFinais = 0; // quebras de linha seguidas no fim do que já saiu
  let encerrada = false;
  let saida = "";
  let frase = ""; // frase em curso da linha livre (pode ser a chamada de uma lista)
  let meioDaLinha = false; // já saiu frase desta linha
  let candidata = ""; // linha que pode ser item ou título
  let antes: Antes[] = [];
  let preTabela: Antes[] = [];
  let lista: Lista | null = null;
  let brancos = ""; // linhas em branco depois do último item
  /* Depois da primeira lista retida, TUDO espera aqui e sai na ordem original: soltar o texto seguinte e mandar a
     lista no fim embaralhava a resposta (visto na prova com o modelo real, 08/12). */
  const fila: Array<string | Lista> = [];

  const emitir = (texto: string) => {
    let t = texto;
    if (colapsar && t !== "") {
      /* depois de retirar uma tabela, nunca mais de uma linha em branco seguida */
      while (t.startsWith("\n") && nlFinais >= 2) t = t.slice(1);
      if (t !== "") colapsar = false;
    }
    if (t === "") return;
    if (fila.length) fila.push(t);
    else saida += t;
    const m = /\n*$/.exec(t);
    nlFinais =
      m && m[0].length === t.length
        ? nlFinais + t.length
        : (m?.[0].length ?? 0);
  };

  const fecharBloco = () => {
    if (bloco.length === 0) return;
    const i = inicioDaTabela(bloco);
    /* o título e a frase «…:» logo antes da tabela são dela: saem ou ficam juntos (S4) */
    const pre = preTabela.map((a) => a.texto).join("");
    const meio = preTabela.some((a) => a.meioDaLinha);
    preTabela = [];
    if (i < 0) {
      emitir(pre + bloco.join(""));
    } else if (i > 0) {
      emitir(pre + bloco.slice(0, i).join(""));
      const tabela = bloco.slice(i);
      retido += tabela.join("");
      linhasRetidas += tabela.length;
      colapsar = true;
    } else {
      if (meio) emitir("\n");
      const tabela = bloco;
      retido += pre + tabela.join("");
      linhasRetidas += tabela.length;
      colapsar = true;
    }
    bloco = [];
  };

  /** Fecha o que está retido antes de uma linha que não continua a lista. */
  const encerrarRegiao = () => {
    const pre = antes;
    antes = [];
    const textoAntes = pre.map((a) => a.texto).join("");
    if (!lista) {
      emitir(textoAntes);
      return;
    }
    if (unidades(lista).length < 3) {
      emitir(textoAntes + lista.texto);
    } else {
      fila.push({ ...lista, antes: pre });
      /* a frase anterior já saiu sem quebra: o texto seguinte não pode colar nela */
      if (pre.some((a) => a.meioDaLinha)) emitir("\n");
      colapsar = true;
    }
    lista = null;
    emitir(brancos);
    brancos = "";
  };

  /** Solta o título retido: o que veio depois dele é texto normal, não uma lista. */
  const soltarAntes = () => {
    const textoAntes = antes.map((a) => a.texto).join("");
    antes = [];
    emitir(textoAntes);
  };

  const charLivre = (ch: string) => {
    /* o espaço que separa duas frases sai junto, qualquer que seja o corte dos deltas */
    if (frase === "" && meioDaLinha && (ch === " " || ch === "	")) {
      emitir(ch);
      return;
    }
    frase += ch;
    if (ch === "\n") {
      /* título → «frase:» → lista: o título fica retido com a frase (S4) */
      if (frase.trimEnd().endsWith(":"))
        antes.push({ tipo: "chamada", texto: frase, meioDaLinha });
      else {
        soltarAntes();
        emitir(frase);
      }
      frase = "";
      meioDaLinha = false;
      modo = "inicio";
    } else if (/\s/.test(ch) && /[.!?]\s$/.test(frase)) {
      soltarAntes();
      emitir(frase);
      frase = "";
      meioDaLinha = true;
    }
  };

  const comoLivre = (texto: string) => {
    /* só um título (e brancos) retido: espera para ver se esta linha é a chamada de uma lista */
    if (lista || antes.some((a) => a.tipo === "chamada")) encerrarRegiao();
    modo = "livre";
    frase = "";
    meioDaLinha = false;
    for (const ch of texto) charLivre(ch);
  };

  /** Linha indentada dentro da lista é continuação do item, mesmo sem marcador. */
  const continuaItem = (linha: string) =>
    lista !== null && /^[ \t]{2,}/.test(linha);

  const linhaCandidata = (linha: string) => {
    const tipo = tipoDaLinha(linha);
    if (tipo === "item" || (tipo === "outro" && continuaItem(linha))) {
      const recuo = linha.length - linha.trimStart().length;
      const numerada = /^\s*\d/.test(linha);
      lista ??= { antes: [], texto: "", itens: [], numerada, recuo };
      const deTopo =
        tipo === "item" &&
        (lista.itens.length === 0 ||
          (numerada === lista.numerada && recuo <= lista.recuo));
      if (deTopo) lista.itens.push(linha);
      else lista.itens[lista.itens.length - 1] += linha;
      lista.texto += brancos + linha;
      brancos = "";
      modo = "inicio";
    } else if (tipo === "titulo") {
      if (lista || antes.some((a) => a.tipo === "titulo")) encerrarRegiao();
      antes.push({ tipo: "titulo", texto: linha });
      modo = "inicio";
    } else {
      comoLivre(linha);
    }
  };

  const despachar = (fim = false) => {
    if (saida === "") return;
    const resto = fim ? null : PALAVRA_PELA_METADE.exec(saida);
    const s = resto ? saida.slice(0, resto.index) : saida;
    saida = resto ? resto[0] : "";
    if (s !== "") enviar(falarEmVendas(s));
  };

  return {
    onTexto(texto: string): void {
      if (encerrada) return;
      for (const ch of texto) {
        if (modo === "inicio") {
          if (ch === " " || ch === "\t") {
            espacos += ch;
          } else if (ch === "\n") {
            if (lista) brancos += espacos + ch;
            else if (antes.length)
              antes.push({ tipo: "branco", texto: espacos + ch });
            else {
              fecharBloco();
              emitir(espacos + ch);
            }
            espacos = "";
          } else if (ch === "|") {
            if (!lista && bloco.length === 0) {
              preTabela = antes;
              antes = [];
            } else encerrarRegiao();
            linhaAtual = espacos + ch;
            espacos = "";
            modo = "bloco";
          } else {
            fecharBloco();
            const inicio = espacos + ch;
            espacos = "";
            if (podeSerLista(inicio) || continuaItem(inicio)) {
              candidata = inicio;
              modo = "candidata";
            } else comoLivre(inicio);
          }
        } else if (modo === "livre") {
          charLivre(ch);
        } else if (modo === "candidata") {
          candidata += ch;
          const linha = candidata;
          if (ch === "\n") {
            candidata = "";
            linhaCandidata(linha);
          } else if (!podeSerLista(linha) && !continuaItem(linha)) {
            candidata = "";
            comoLivre(linha);
          }
        } else {
          linhaAtual += ch;
          if (ch === "\n") {
            bloco.push(linhaAtual);
            linhaAtual = "";
            modo = "inicio";
          }
        }
      }
      /* o delta acabou numa frase completa: ela não termina em `:`, sai já (número com ponto espera) */
      if (modo === "livre" && /[^\d\s][.!?]$/.test(frase)) {
        soltarAntes();
        emitir(frase);
        frase = "";
        meioDaLinha = true;
      }
      despachar();
    },
    /**
     * Fim do turno. `tabelaDesenhada`: o envelope saiu com `relacao`; `celulas`: o texto das linhas delas (R1).
     * `enviar: false`: nada sai. Devolve quantas linhas de tabela e itens de lista foram descartados. Idempotente.
     */
    finalizar({
      tabelaDesenhada,
      celulas = [],
      numeros = [],
      enviar: enviarAgora = true,
    }: {
      tabelaDesenhada: boolean;
      celulas?: readonly string[];
      numeros?: readonly string[];
      enviar?: boolean;
    }): { descartadas: number; itensDeLista: number } {
      if (encerrada) return { descartadas: 0, itensDeLista: 0 };
      encerrada = true;
      if (candidata !== "") {
        linhaCandidata(candidata);
        candidata = "";
      }
      if (frase !== "") soltarAntes();
      emitir(frase);
      frase = "";
      if (linhaAtual !== "") {
        bloco.push(linhaAtual);
        linhaAtual = "";
      }
      fecharBloco();
      encerrarRegiao();
      if (espacos !== "") {
        emitir(espacos);
        espacos = "";
      }
      const descartadas = tabelaDesenhada ? linhasRetidas : 0;
      const alvos = celulas.map(normalizar).filter((c) => c.length >= 4);
      let itensDeLista = 0;
      let emOrdem = "";
      for (const parte of fila) {
        if (typeof parte === "string") emOrdem += parte;
        else if (ehDuplicata(unidades(parte), alvos, numeros))
          itensDeLista += unidades(parte).length;
        else emOrdem += parte.antes.map((a) => a.texto).join("") + parte.texto;
      }
      fila.length = 0;
      saida += emOrdem;
      if (!tabelaDesenhada && retido !== "") saida += retido;
      retido = "";
      if (enviarAgora) despachar(true);
      else saida = "";
      return { descartadas, itensDeLista };
    },
  };
}
