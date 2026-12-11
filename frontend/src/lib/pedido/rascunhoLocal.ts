/* ============================================================
   Índice LOCAL dos rascunhos do pedido (F8). O rascunho em si mora no SERVIDOR (D-22: tabela própria, sem número); aqui fica
   só o apontador (id + rótulo) para a janela, ao reabrir, achar o que ficou pela metade — o servidor ainda não tem rota que
   LISTE os rascunhos do dono (lacuna da F7, registrada no relatório da F8). Por EMPRESA e usuário; sem dado de preço.
   localStorage pode faltar ou lançar (janela privada, dados bloqueados): tudo em try/catch, a tela funciona sem ele.
   ============================================================ */

import { gravarDaEmpresa, lerDaEmpresa } from "../armazemDaEmpresa";

export interface EntradaRascunhoLocal {
  id: string;
  tipo: "novo" | "edicao";
  /** só em tipo "edicao": `pedido/industria` */
  alvo?: string;
  em: string;
  rotulo: string;
}

const chave = (usuario: number | string) => `repone.ped.rascunhos.v1:${usuario}`;

export function listarRascunhosLocais(usuario: number | string): EntradaRascunhoLocal[] {
  try {
    const bruto = lerDaEmpresa(localStorage, chave(usuario));
    const v: unknown = bruto ? JSON.parse(bruto) : [];
    return Array.isArray(v)
      ? (v as EntradaRascunhoLocal[]).filter((e) => e && typeof e.id === "string")
      : [];
  } catch {
    return [];
  }
}

function gravar(usuario: number | string, lista: EntradaRascunhoLocal[]): void {
  try {
    gravarDaEmpresa(localStorage, chave(usuario), JSON.stringify(lista.slice(0, 20)));
  } catch {
    /* sem localStorage: a janela continua, só não reencontra o rascunho sozinha */
  }
}

export function registrarRascunhoLocal(usuario: number | string, e: EntradaRascunhoLocal): void {
  const resto = listarRascunhosLocais(usuario).filter((x) => x.id !== e.id);
  gravar(usuario, [e, ...resto]);
}

export function removerRascunhoLocal(usuario: number | string, id: string): void {
  gravar(
    usuario,
    listarRascunhosLocais(usuario).filter((x) => x.id !== id),
  );
}

/** Rascunhos já anexados a uma janela aberta: a 2ª janela de pedido não oferece o que a 1ª está usando. */
export const rascunhosEmUso = new Set<string>();
