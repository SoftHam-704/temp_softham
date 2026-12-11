/**
 * CABEÇALHO DO PAPEL do Financeiro (item 4, 03/11/2026): o nome, o CNPJ e o logotipo da empresa para os relatórios
 * impressos. A rota `/empresa` é só do MASTER e devolve o cadastro inteiro; a impressão do roteiro e da ficha (gerência) também
 * o usa, então esta é uma rota ADITIVA, fora da trava MASTER do Financeiro, em GERENCIA+, com projeção MÍNIMA e FECHADA: 3 campos, escritos um a um (nunca `SELECT *`). Endereço, telefones,
 * inscrição, configuração fiscal e credenciais NÃO saem daqui.
 *
 * Logotipo: a coluna `emp_logotipo` guarda um data URL (texto). Só passa PNG ou JPEG em base64 estrito e até
 * `LIMITE_LOGO` caracteres; SVG fica de fora (pode carregar script) e qualquer outra coisa vira `null` — o papel sai só
 * com nome e CNPJ, sem erro.
 */
import { Request, Response } from "express";
import { db } from "../../shared/db";

/** O envio da tela de Empresa já limita o arquivo a 512 KB; em base64 isso é ~683 mil caracteres. */
export const LIMITE_LOGO = 700_000;

const LOGO_OK = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Devolve o logotipo só se for imagem segura e dentro do limite; senão `null`. */
export function logoSeguro(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const v = valor.trim();
  if (v.length === 0 || v.length > LIMITE_LOGO) return null;
  return LOGO_OK.test(v) ? v : null;
}

export type CabecalhoEmpresa = {
  nome: string | null;
  cnpj: string | null;
  logotipo: string | null;
};

/** A projeção: a ÚNICA forma de montar a resposta. Campo novo no banco não entra sozinho. */
export function montarCabecalho(
  linha: Record<string, unknown> | undefined,
): CabecalhoEmpresa {
  const txt = (v: unknown) =>
    typeof v === "string" && v.trim() !== "" ? v.trim() : null;
  return {
    nome: txt(linha?.emp_nome),
    cnpj: txt(linha?.emp_cnpj),
    logotipo: logoSeguro(linha?.emp_logotipo),
  };
}

export async function empresaCabecalhoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const r = await db(req).query(
      "SELECT emp_nome, emp_cnpj, emp_logotipo FROM empresa_status ORDER BY emp_id LIMIT 1",
    );
    /* Muda pouco: o navegador guarda por 5 min (privado, por usuário). */
    res.setHeader("Cache-Control", "private, max-age=300");
    res.json({ success: true, data: montarCabecalho(r.rows[0]) });
  } catch (error: any) {
    console.error("❌ [FINANCEIRO] empresa-cabecalho:", error.message);
    res.status(500).json({
      success: false,
      message: "Não foi possível ler o cabeçalho da empresa.",
    });
  }
}
