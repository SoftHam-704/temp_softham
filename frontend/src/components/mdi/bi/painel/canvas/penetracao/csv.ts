/**
 * CSV da lista "Não compra", gerado no NAVEGADOR a partir da resposta (sem pedir nada ao servidor, sem dependência).
 * Formato para Excel em português: UTF-8 com BOM, separador ";", decimal com vírgula, quebra CRLF, aspas duplicadas.
 */
import type { LinhaDeNaoCompra } from "../../rotinas/penetracao.tipos";

export const BOM = "﻿";
const SEP = ";";

export const CABECALHO_NAO_COMPRA = [
  "Indústria",
  "Código",
  "Descrição",
  "Classe",
  "Valor na curva (R$)",
  "Posição na curva",
  "% acumulado",
] as const;

/** Número com vírgula decimal, sem separador de milhar (a planilha converte em número). */
export const decimalBR = (v: number, casas = 2) => v.toFixed(casas).replace(".", ",");

/** Texto de célula: aspas se tiver `;`, aspas, quebra de linha; fórmula (=, +, @) é neutralizada com apóstrofo. */
export function campo(texto: string): string {
  const t = /^[=+@\t\r]|^-(?![\d.,])/.test(texto) ? `'${texto}` : texto;
  return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function gerarCsvNaoCompra(linhas: readonly LinhaDeNaoCompra[]): string {
  const corpo = linhas.map((l) =>
    [
      campo(l.industria),
      campo(l.codigo),
      campo(l.produto),
      l.classe,
      decimalBR(l.valor),
      String(l.posicao),
      decimalBR(l.acumuladoPct),
    ].join(SEP),
  );
  return BOM + [CABECALHO_NAO_COMPRA.join(SEP), ...corpo].join("\r\n") + "\r\n";
}

const doisDigitos = (n: number) => String(n).padStart(2, "0");
export const dataIso = (d: Date) =>
  `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;

/** `nao-compra-<cliente>-<AAAA-MM-DD>.csv`; o nome do cliente vira texto simples (sem acento nem símbolo). */
export function nomeDoArquivoNaoCompra(cliente: string, quando: Date): string {
  const slug = cliente
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return `nao-compra-${slug || "cliente"}-${dataIso(quando)}.csv`;
}

/** Entrega o arquivo pelo navegador (Blob + link temporário). */
export function baixarCsv(texto: string, nome: string): void {
  const url = URL.createObjectURL(new Blob([texto], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
