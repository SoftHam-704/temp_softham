import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { maskCNPJ, onlyDigits } from "@/lib/br-format";

/* ============================================================
   finCabecalho — nome, CNPJ e logotipo da empresa no CABEÇALHO DO PAPEL do Financeiro (item 4, 03/11/2026).
   Fonte: GET /financeiro/empresa-cabecalho (projeção mínima: nome, cnpj, logotipo). Busca UMA vez (cache do React Query)
   e todas as folhas reusam. Se falhar, ou não houver logotipo, o papel sai só com o que houver — sem erro e sem
   imagem quebrada. A lógica de formatar/validar/dimensionar é PURA (testada); só `reduzirLogo` toca o navegador.
   ============================================================ */

export type EmpresaCabecalho = {
  nome: string | null;
  cnpj: string | null;
  /** data URL PNG/JPEG já validado e reduzido para o papel; `null` = sem logotipo */
  logotipo: string | null;
};

/** Peso máximo da imagem no PDF (data URL, em caracteres ≈ bytes). */
export const LIMITE_LOGO_PAPEL = 200_000;
/** Caixa máxima do logotipo no papel, em pixels CSS (a imagem é gravada em 2x para ficar nítida na impressão). */
export const LOGO_MAX_W = 220;
export const LOGO_MAX_H = 56;

const LOGO_OK = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

export const logoValido = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= 700_000 && LOGO_OK.test(v);

/** CNPJ (14 dígitos) mascarado; qualquer outra coisa volta como veio (nunca inventa dígitos). */
export function cnpjDoPapel(v: unknown): string | null {
  if (typeof v !== "string" || v.trim() === "") return null;
  return onlyDigits(v).length === 14 ? maskCNPJ(v) : v.trim();
}

/** Resposta crua da rota → cabeçalho. Só lê os 3 campos esperados; `null` se não houver nome nem CNPJ. */
export function normalizarCabecalho(raw: unknown): EmpresaCabecalho | null {
  const d = ((raw as { data?: unknown } | null)?.data ?? raw) as Record<string, unknown> | null;
  if (!d || typeof d !== "object") return null;
  const nome = typeof d.nome === "string" && d.nome.trim() !== "" ? d.nome.trim() : null;
  const cnpj = cnpjDoPapel(d.cnpj);
  const logotipo = logoValido(d.logotipo) ? d.logotipo : null;
  if (!nome && !cnpj) return null;
  return { nome, cnpj, logotipo };
}

/** Tamanho do logotipo dentro da caixa, sem ampliar e sem deformar. */
export function dimensionarLogo(
  w: number,
  h: number,
  maxW = LOGO_MAX_W,
  maxH = LOGO_MAX_H,
): { w: number; h: number } {
  if (!(w > 0) || !(h > 0)) return { w: 0, h: 0 };
  const f = Math.min(1, maxW / w, maxH / h);
  return { w: Math.max(1, Math.round(w * f)), h: Math.max(1, Math.round(h * f)) };
}

/** Linhas de texto do cabeçalho do papel (a ordem em que aparecem). */
export function linhasCabecalho(e: EmpresaCabecalho | null): string[] {
  if (!e) return [];
  const l: string[] = [];
  if (e.nome) l.push(e.nome);
  if (e.cnpj) l.push(`CNPJ ${e.cnpj}`);
  return l;
}

/** Linhas acima da tabela da planilha: título do relatório, empresa (nome · CNPJ) quando houver, e o período/filtros. */
export function topoPlanilha(
  titulo: string,
  empresa: EmpresaCabecalho | null,
  extras: readonly string[] = [],
): string[] {
  const emp = linhasCabecalho(empresa).join(" · ");
  return [titulo, ...(emp ? [emp] : []), ...extras.filter((x) => x.trim() !== "")];
}

function carregarImagem(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, falha) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => falha(new Error("imagem inválida"));
    img.src = src;
  });
}

/**
 * Reduz o logotipo ao tamanho do papel (2x da caixa) e garante o peso: PNG primeiro (mantém transparência); se passar
 * de `LIMITE_LOGO_PAPEL`, JPEG sobre branco com qualidade decrescente; se mesmo assim não couber, `null` (sem logotipo).
 */
export async function reduzirLogo(dataUrl: string): Promise<string | null> {
  try {
    const img = await carregarImagem(dataUrl);
    const alvo = dimensionarLogo(
      img.naturalWidth,
      img.naturalHeight,
      LOGO_MAX_W * 2,
      LOGO_MAX_H * 2,
    );
    if (alvo.w === 0) return null;
    const cv = document.createElement("canvas");
    cv.width = alvo.w;
    cv.height = alvo.h;
    const ctx = cv.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, alvo.w, alvo.h);
    const png = cv.toDataURL("image/png");
    if (png.length <= LIMITE_LOGO_PAPEL) return png;
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, alvo.w, alvo.h);
    for (const q of [0.85, 0.7, 0.5]) {
      const jpg = cv.toDataURL("image/jpeg", q);
      if (jpg.length <= LIMITE_LOGO_PAPEL) return jpg;
    }
    return null;
  } catch {
    return null;
  }
}

/** Busca o cabeçalho UMA vez (cache de 30 min, sem nova tentativa) e reduz o logotipo. Falha = `null`, nunca erro. */
export function useEmpresaCabecalho() {
  const q = useQuery({
    queryKey: ["financeiro", "empresa-cabecalho"],
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<EmpresaCabecalho | null> => {
      try {
        const { data } = await api.get("/financeiro/empresa-cabecalho");
        const e = normalizarCabecalho(data);
        if (!e) return null;
        return { ...e, logotipo: e.logotipo ? await reduzirLogo(e.logotipo) : null };
      } catch {
        return null;
      }
    },
  });
  return React.useMemo(
    () => ({ empresa: q.data ?? null, pronto: !q.isPending }),
    [q.data, q.isPending],
  );
}
