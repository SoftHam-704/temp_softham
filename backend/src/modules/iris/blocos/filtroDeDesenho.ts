/**
 * Gráfico desenhado com caracteres não sai no texto: parece dado e os tamanhos são inventados pelo modelo.
 *
 * Duas regras, em fluxo: bloco cercado por ``` que contenha caractere de barra é descartado inteiro (sem barra, sai
 * como veio); fora de cerca, os próprios caracteres de barra são apagados. Só o que pode ser cerca fica retido.
 *
 * Imagem em markdown também não sai: o modelo já montou o endereço de um gerador de gráficos externo com as vendas
 * dentro (ensaio de 11/12) — carregar a imagem mandaria os números para terceiro.
 */
const BARRA = /[▁-█▉-▏░-▓■▬▮]/g;
const temBarra = (s: string) => s.search(BARRA) >= 0;
const CERCA = "```";

/** `![…](…)` completa? Os parênteses do endereço são contados (um `(R$)` na URL não a encerra). */
function imagemFechada(s: string): boolean {
  const meio = s.indexOf("](");
  if (meio < 0) return false;
  let abertos = 0;
  for (const ch of s.slice(meio + 1)) {
    if (ch === "(") abertos += 1;
    else if (ch === ")" && --abertos === 0) return true;
  }
  return false;
}

export function criarFiltroDeDesenho(enviar: (texto: string) => void) {
  let inicio = true; // no começo de uma linha, ainda sem saber se é cerca
  let pendente = ""; // começo de linha retido
  let cerca: string | null = null; // conteúdo retido do bloco cercado
  let linha = ""; // linha corrente dentro da cerca
  let saida = "";
  let descartados = 0;
  let imagem = ""; // «!…» retido até se saber se é imagem

  /** Texto fora de cerca: passa por aqui antes de sair, para a imagem não escapar em pedaços. */
  const soltar = (texto: string) => {
    for (const ch of texto) {
      if (imagem === "") {
        if (ch === "!") imagem = ch;
        else saida += ch;
        continue;
      }
      if (imagem === "!" && ch !== "[") {
        saida += imagem;
        imagem = "";
        soltar(ch);
        continue;
      }
      imagem += ch;
      if (imagemFechada(imagem)) {
        imagem = "";
        descartados += 1;
      } else if (ch === "\n") fecharImagem();
    }
  };

  /** Linha ou turno acabou: com endereço começado, descarta; senão era texto. */
  const fecharImagem = () => {
    if (imagem.includes("](")) {
      descartados += 1;
      if (imagem.endsWith("\n")) saida += "\n";
    } else saida += imagem;
    imagem = "";
  };

  const despachar = () => {
    const t = saida.replace(BARRA, "");
    saida = "";
    if (t !== "") enviar(t);
  };

  const fecharCerca = () => {
    if (cerca === null) return;
    if (temBarra(cerca)) descartados += 1;
    else {
      /* sem desenho: sai como veio */
      soltar(cerca);
    }
    cerca = null;
    linha = "";
  };

  return {
    onTexto(texto: string): void {
      for (const ch of texto) {
        if (cerca !== null) {
          cerca += ch;
          if (ch === "\n") {
            const fecha = linha.trim().startsWith(CERCA);
            linha = "";
            if (fecha) {
              fecharCerca();
              inicio = true;
            }
          } else linha += ch;
        } else if (inicio) {
          pendente += ch;
          const t = pendente.trimStart();
          if (t.startsWith(CERCA)) {
            if (ch === "\n") {
              cerca = pendente;
              pendente = "";
              linha = "";
            }
          } else if (ch === "\n" || !CERCA.startsWith(t)) {
            soltar(pendente);
            pendente = "";
            inicio = ch === "\n";
          }
        } else {
          soltar(ch);
          inicio = ch === "\n";
        }
      }
      despachar();
    },
    /** Fim do turno: solta o que ficou retido (cerca sem fechamento também é julgada). Idempotente. */
    finalizar({ enviar: enviarAgora = true } = {}): { descartados: number } {
      fecharCerca();
      soltar(pendente);
      fecharImagem();
      pendente = "";
      inicio = true;
      if (enviarAgora) despachar();
      else saida = "";
      return { descartados };
    },
  };
}
