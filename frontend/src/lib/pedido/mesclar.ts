/* ============================================================
   MESCLA da RECUPERAÇÃO de um rascunho de EDIÇÃO (I-11). Função pura, sem React nem rede.

   O rascunho de edição guarda, no JSON `conteudo` (sem DDL), a VERSÃO e a BASE (cabeçalho e itens) de onde o REP partiu.
   Ao recuperar:
     - versão do servidor == versão-base  → aplica o rascunho como está;
     - versão diferente                   → NÃO aplica às cegas: MESCLA por campo/item. Aplica só o que o REP alterou E o servidor
                                            NÃO alterou desde a base; o que conflitou fica com o valor do servidor e é listado
                                            pelo NOME (campo pelo rótulo, item pelo código);
     - sem base (rascunho antigo) ou base de versão futura → RECUSA (não dá para decidir com segurança).
   O resultado é o pedido do servidor + o que foi aplicado; o hook rebaseia o rascunho na versão atual.
   ============================================================ */

export interface ItemMescla {
  chave?: string;
  lancto?: number;
  produto: string;
  nome?: string;
  quantidade: string;
  [outro: string]: unknown;
}

export type RegMescla = Record<string, string>;

export interface ConteudoEdicaoRascunho {
  baseVersao?: number;
  baseReg?: RegMescla;
  baseItens?: ItemMescla[];
  reg: RegMescla;
  itens: ItemMescla[];
  removidos: number[];
}

export interface EstadoDoServidor {
  versao: number;
  reg: RegMescla;
  itens: ItemMescla[];
}

export type ResultadoMescla =
  | { acao: "recusar"; motivo: string }
  | {
      acao: "aplicar" | "mesclar";
      reg: RegMescla;
      itens: ItemMescla[];
      removidos: number[];
      /** o que conflitou e FICOU com o valor do servidor, pelo nome (campo pelo rótulo, item pelo código) */
      conflitos: string[];
      /** o que foi aplicado por cima do servidor, pelo nome */
      aplicados: string[];
    };

/** O que o REP pode alterar num item JÁ gravado (e, portanto, o que a mescla compara): quantidade, complemento, preço-base e
 *  o IPI/ST manual (raspa R3b). */
const CAMPOS_DO_ITEM = [
  ["quantidade", "quantidade"],
  ["complemento", "complemento"],
  ["bruto", "preço-base"],
  ["ipi", "IPI"],
  ["st", "ST"],
] as const;
const texto = (v: unknown): string => (v == null ? "" : String(v));

/** O item gravado foi mexido pelo REP desde a base? (quantidade, complemento, preço-base ou IPI/ST manual) */
type CamposDoItem = {
  quantidade: string;
  complemento?: string;
  bruto?: string;
  ipi?: string;
  st?: string;
};

export function itemFoiAlterado(atual: CamposDoItem, base: CamposDoItem | undefined): boolean {
  return (
    base !== undefined &&
    CAMPOS_DO_ITEM.some(([campo]) => texto(atual[campo]) !== texto(base[campo]))
  );
}

/** Campos só de exibição: nunca entram na comparação (derivam do código escolhido). */
const SO_EXIBICAO = new Set(["clienteNome", "clienteCnpj", "clienteCidade", "industriaNome"]);

export function mesclarRecuperacao(
  c: ConteudoEdicaoRascunho,
  s: EstadoDoServidor,
  rotulo: (campo: string) => string = (k) => k,
): ResultadoMescla {
  if (c.baseVersao === undefined || !c.baseReg || !c.baseItens) {
    return {
      acao: "recusar",
      motivo:
        "este rascunho não guarda a versão do pedido de onde partiu (foi salvo por uma versão antiga da tela), então não dá para saber o que mudou desde então",
    };
  }
  if (c.baseVersao > s.versao) {
    return {
      acao: "recusar",
      motivo: `o rascunho parte da versão ${c.baseVersao}, mas o pedido está na versão ${s.versao}`,
    };
  }
  if (c.baseVersao === s.versao) {
    return {
      acao: "aplicar",
      reg: { ...c.reg },
      itens: c.itens.map((i) => ({ ...i })),
      removidos: [...c.removidos],
      conflitos: [],
      aplicados: [],
    };
  }

  const conflitos: string[] = [];
  const aplicados: string[] = [];
  const baseItens = c.baseItens;

  // ---- cabeçalho, campo a campo
  const reg: RegMescla = { ...s.reg };
  const chaves = new Set([...Object.keys(c.reg), ...Object.keys(s.reg)]);
  for (const k of chaves) {
    if (SO_EXIBICAO.has(k)) continue;
    const meu = c.reg[k];
    const base = c.baseReg[k];
    const servidor = s.reg[k];
    if (meu === base) continue; // o REP não mexeu: vale o servidor
    if (servidor === meu) continue; // os dois chegaram ao mesmo valor: sem conflito
    if (servidor !== base) {
      conflitos.push(rotulo(k)); // o REP e o servidor mudaram o MESMO campo: fica o do servidor
      continue;
    }
    reg[k] = meu ?? "";
    aplicados.push(rotulo(k));
  }

  // ---- itens
  const baseDe = (lancto: number | undefined) => baseItens.find((b) => b.lancto === lancto);
  const itens: ItemMescla[] = s.itens.map((i) => ({ ...i }));
  const removidos: number[] = [];

  for (const mine of c.itens) {
    if (mine.lancto === undefined) {
      // item novo digitado pelo REP
      const jaTem = s.itens.some(
        (g) => g.produto === mine.produto && !baseItens.some((b) => b.produto === mine.produto),
      );
      if (jaTem) {
        conflitos.push(`incluir ${mine.produto} (outra pessoa já incluiu)`);
        continue;
      }
      itens.push({ ...mine });
      aplicados.push(`incluir ${mine.produto}`);
      continue;
    }
    const b = baseDe(mine.lancto);
    if (!b) continue;
    const noServidor = itens.find((g) => g.lancto === mine.lancto);
    // cada campo que o REP pode alterar num item gravado é mesclado SOZINHO (quantidade, complemento, preço-base)
    for (const [campo, nome] of CAMPOS_DO_ITEM) {
      if (texto(mine[campo]) === texto(b[campo])) continue; // o REP não alterou este campo
      if (!noServidor) {
        conflitos.push(`${nome} de ${mine.produto} (outra pessoa removeu o item)`);
        break;
      }
      if (texto(noServidor[campo]) === texto(mine[campo])) continue;
      if (texto(noServidor[campo]) !== texto(b[campo])) {
        conflitos.push(`${nome} de ${mine.produto}`);
        continue;
      }
      (noServidor as Record<string, unknown>)[campo] = mine[campo];
      aplicados.push(`${nome} de ${mine.produto}`);
    }
  }

  for (const l of c.removidos) {
    const b = baseDe(l);
    const idx = itens.findIndex((g) => g.lancto === l);
    if (idx < 0) continue; // já não existe no servidor: o objetivo foi cumprido
    const cod = itens[idx]!.produto;
    const mexidos = b
      ? CAMPOS_DO_ITEM.filter(([campo]) => texto(itens[idx]![campo]) !== texto(b[campo]))
      : [];
    if (mexidos.length > 0) {
      const oQue =
        mexidos.length === 1 && mexidos[0]![0] === "quantidade" ? "a quantidade" : "o item";
      conflitos.push(`remover ${cod} (outra pessoa alterou ${oQue})`);
      continue;
    }
    itens.splice(idx, 1);
    removidos.push(l);
    aplicados.push(`remover ${cod}`);
  }

  return { acao: "mesclar", reg, itens, removidos, conflitos, aplicados };
}
