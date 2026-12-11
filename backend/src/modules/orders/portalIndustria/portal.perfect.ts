/**
 * PERFECT — preenche a PLANILHA-MATRIZ de pedido EDI da indústria (porte de `shared/utils/edi-perfect.ts` do V1, E4:
 * em produção na Alca). A Perfect não tem portal: distribui uma planilha .xlsx que É o portal. O REP digita CNPJ, nº do
 * pedido e os pares código/quantidade; as fórmulas da própria planilha validam e montam o EDI de largura fixa na aba
 * `Arquivo RND`. Por isso a matriz é COPIADA e preenchida, nunca reconstruída: trocar o layout/catálogo/pares da Perfect é
 * trocar o arquivo em `backend/assets/edi/` (o deploy leva a pasta), sem mexer em código.
 *
 * Escreve só três lugares da aba `Pedido_Cliente`: B1 (CNPJ do cliente, só dígitos), B2 (nº do pedido) e A4:B(n)
 * (código | quantidade). As conferências vêm da PRÓPRIA matriz (catálogo, pares LD/LE, observações) e saem como AVISOS que
 * não bloqueiam (decisão do V1 mantida: «quem decide é o REP»), com amostra curta + total (o V1 já derrubou o nginx com a
 * lista inteira num cabeçalho; aqui é texto de aviso, mas a amostra segue).
 *
 * Correções: a chave é `(pedido, indústria)`; quantidade fracionada BLOQUEIA (o V1 arredondava calado com `Math.round`);
 * a leitura da matriz é adiada para o download (`conteudo` preguiçoso) e o catálogo fica em memória depois da 1ª leitura.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as XLSX from "xlsx";
import {
  SEM_ITENS,
  quantidadeBR,
  quantidadeInteira,
  soDigitos,
  type AvisoDoPortal,
  type DadosDoPortal,
  type FormatoDoPortal,
} from "./portal.apoio";

const NOME_MATRIZ = "perfect-pedido-edi.xlsx";
const LINHA_INICIAL = 4;
const AMOSTRA = 8;

/** Procura `assets/edi/<matriz>` subindo a partir deste arquivo (src em dev, dist/src em produção) e do cwd. */
function acharMatriz(): string | null {
  const partidas = [__dirname, process.cwd()];
  for (const p of partidas) {
    let dir = p;
    for (let i = 0; i < 8; i++) {
      const cand = path.join(dir, "assets", "edi", NOME_MATRIZ);
      if (fs.existsSync(cand)) return cand;
      const acima = path.dirname(dir);
      if (acima === dir) break;
      dir = acima;
    }
  }
  return null;
}

const normalizarCodigo = (v: unknown) =>
  String(v ?? "")
    .replace(/\s+/g, "")
    .toUpperCase();

interface Matriz {
  caminho: string;
  catalogo: Set<string>;
  obs: Map<string, string>;
  pares: Map<string, string>;
}
let CACHE: Matriz | null = null;

function lerMatriz(): Matriz | null {
  if (CACHE) return CACHE;
  const caminho = acharMatriz();
  if (!caminho) return null;
  const wb = XLSX.readFile(caminho, { cellFormula: true });
  const linhas = (aba: string) =>
    XLSX.utils.sheet_to_json(wb.Sheets[aba]!, {
      header: 1,
      defval: "",
    }) as unknown[][];
  const catalogo = new Set(
    linhas("Codigo")
      .map((r) => normalizarCodigo(r[0]))
      .filter(Boolean),
  );
  const obs = new Map<string, string>();
  linhas("Obs")
    .slice(1)
    .forEach((r) => {
      const cod = normalizarCodigo(r[0]);
      const t = String(r[4] ?? r[2] ?? "").trim();
      if (cod && t) obs.set(cod, t);
    });
  const pares = new Map<string, string>();
  linhas("Pares")
    .slice(1)
    .forEach((r) => {
      const a = normalizarCodigo(r[0]);
      const b = normalizarCodigo(r[2]);
      if (a && b) {
        pares.set(a, b);
        if (!pares.has(b)) pares.set(b, a);
      }
    });
  CACHE = { caminho, catalogo, obs, pares };
  return CACHE;
}

/** Só para os testes: esquece a matriz lida. */
export const esquecerMatrizDaPerfect = () => {
  CACHE = null;
};

const lista = (xs: string[]) =>
  xs.slice(0, AMOSTRA).join(", ") +
  (xs.length > AMOSTRA ? ` e mais ${xs.length - AMOSTRA}` : "");

export const PERFECT: FormatoDoPortal = {
  id: "perfect",
  rotulo: "PERFECT",
  extensao: "xlsx",
  conferidoEm: "2026-12-01",
  fonteV1:
    "backend/src/modules/portal/portal.controller.ts:890-975 + shared/utils/edi-perfect.ts",
  reconhece: (n) => n.includes("PERFECT"),
  montar: (d: DadosDoPortal) => {
    const avisos: AvisoDoPortal[] = [];
    const matriz = lerMatriz();
    if (!matriz)
      avisos.push({
        codigo: "MATRIZ_AUSENTE",
        mensagem:
          "A planilha-matriz da PERFECT não está no servidor. Avise a SoftHam.",
        bloqueia: true,
      });
    if (d.itens.length === 0) avisos.push(SEM_ITENS);

    /* consolida repetidos (a matriz não soma duplicata) e confere a quantidade (inteira e positiva) */
    const consolidado = new Map<string, bigint>();
    for (const it of d.itens) {
      const cod = normalizarCodigo(it.codigo);
      const q = quantidadeInteira(it.quantidade);
      if (q === null) {
        avisos.push({
          codigo: "QUANTIDADE_FRACIONADA",
          mensagem: `O produto ${it.codigo ?? ""} está com ${quantidadeBR(it.quantidade)} unidades: a PERFECT só aceita peças inteiras. Corrija a quantidade no pedido antes de gerar o arquivo.`,
          bloqueia: true,
        });
        continue;
      }
      const n = BigInt(q);
      if (!cod || n <= 0n) {
        avisos.push({
          codigo: "ITEM_SEM_QUANTIDADE",
          mensagem: `O produto ${it.codigo ?? "(sem código)"} está sem quantidade e ficou fora do arquivo.`,
          bloqueia: false,
        });
        continue;
      }
      consolidado.set(cod, (consolidado.get(cod) ?? 0n) + n);
    }
    const finais = [...consolidado.entries()];

    if (matriz) {
      const desconhecidos = finais
        .map(([c]) => c)
        .filter((c) => !matriz.catalogo.has(c));
      if (desconhecidos.length)
        avisos.push({
          codigo: "FORA_DO_CATALOGO",
          mensagem: `${desconhecidos.length} código(s) fora do catálogo da PERFECT, que vai recusar: ${lista(desconhecidos)}.`,
          bloqueia: false,
        });
      const noPedido = new Set(finais.map(([c]) => c));
      const incompletos = finais
        .filter(
          ([c]) => matriz.pares.has(c) && !noPedido.has(matriz.pares.get(c)!),
        )
        .map(([c]) => `${c} (falta ${matriz.pares.get(c)})`);
      if (incompletos.length)
        avisos.push({
          codigo: "PAR_INCOMPLETO",
          mensagem: `${incompletos.length} item(ns) vendido(s) aos pares sem o outro lado (meia aplicação): ${lista(incompletos)}.`,
          bloqueia: false,
        });
      const observados = finais
        .filter(([c]) => matriz.obs.has(c))
        .map(([c]) => `${c}: ${matriz.obs.get(c)}`);
      if (observados.length)
        avisos.push({
          codigo: "OBSERVACAO_DA_MATRIZ",
          mensagem: `A matriz da PERFECT marca ${observados.length} item(ns): ${lista(observados)}.`,
          bloqueia: false,
        });
    }

    const limpo = (s: string) =>
      s.replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "");
    const nome = `PedidoEDI_PERFECT_${limpo(d.ped_pedido.trim())}${
      d.cli_nome ? `_${limpo(d.cli_nome).slice(0, 24)}` : ""
    }.xlsx`;

    return {
      nome,
      tipo: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      avisos,
      conteudo: () => {
        const m = lerMatriz();
        if (!m) throw new Error("Matriz da PERFECT ausente");
        const wb = XLSX.readFile(m.caminho, {
          cellFormula: true,
          cellNF: true,
          cellStyles: true,
        });
        const ws = wb.Sheets["Pedido_Cliente"]!;
        XLSX.utils.sheet_add_aoa(ws, [[soDigitos(d.cli_cnpj)]], {
          origin: "B1",
        });
        XLSX.utils.sheet_add_aoa(ws, [[d.ped_pedido.trim()]], { origin: "B2" });
        XLSX.utils.sheet_add_aoa(
          ws,
          finais.map(([codigo, q]) => [codigo, Number(q)]),
          { origin: `A${LINHA_INICIAL}` },
        );
        /* sem `compression` a matriz de 240 KB sai com ~6 MB (o SheetJS grava o zip sem comprimir) */
        return XLSX.write(wb, {
          type: "buffer",
          bookType: "xlsx",
          compression: true,
        }) as Buffer;
      },
    };
  },
};
