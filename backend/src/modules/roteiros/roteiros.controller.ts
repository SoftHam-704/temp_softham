import { Request, Response } from "express";
import { ErroDeEntrada } from "../../shared/entrada";
import {
  calcularRoteiros,
  clientesDoRoteiro,
  lerFiltros,
  lerOpcoes,
  trajetoDasCidades,
  vendedoresDaViagem,
} from "./roteiros.service";

/** `?cidades=1,2,3` → ids validados (até 200). Mantém a ordem e tira repetidos. */
function lerCidades(req: Request): number[] {
  const bruto = String(req.query.cidades ?? "").trim();
  const partes = bruto ? bruto.split(",") : [];
  if (!partes.length)
    throw new ErroDeEntrada('Informe as cidades em "cidades" (ex.: 1,2,3).');
  if (partes.length > 200)
    throw new ErroDeEntrada("No máximo 200 cidades por viagem.");
  const ids = partes.map((p) => {
    const s = p.trim();
    if (!/^\d{1,9}$/.test(s))
      throw new ErroDeEntrada(
        '"cidades" deve ter só números separados por vírgula.',
      );
    return Number(s);
  });
  return [...new Set(ids)];
}

// ─── GET /roteiros/trajeto?cidades=1,2,3 ─────────────────────────────────────
/** A ordem de visita e os km (linha reta) só das cidades marcadas. A primeira é a âncora. */
export async function trajetoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    res.json({
      success: true,
      data: await trajetoDasCidades(req, lerCidades(req)),
    });
  } catch (error) {
    responderErro(res, error, "trajeto");
  }
}

// ─── GET /roteiros/vendedores ────────────────────────────────────────────────
/** Para o seletor do gerente: vendedores com cliente ativo em algum roteiro, com a contagem. */
export async function vendedoresDaViagemHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    res.json({ success: true, data: await vendedoresDaViagem(req) });
  } catch (error) {
    responderErro(res, error, "vendedores");
  }
}

/**
 * `roteiros` — a porta HTTP. Toda a regra vive em `roteiros.service.ts`, que é
 * a FONTE ÚNICA compartilhada com a IRIS (`/iris/environment?q=rota`). Ler o
 * cabeçalho do service para o desenho e o ofício que o governa.
 */

function responderErro(res: Response, error: unknown, onde: string): void {
  if (error instanceof ErroDeEntrada) {
    res.status(400).json({ success: false, message: error.message });
    return;
  }
  const msg = error instanceof Error ? error.message : String(error);
  console.error(`❌ [ROTEIROS] ${onde}:`, msg);
  res.status(500).json({ success: false, message: msg });
}

// ─── GET /roteiros/sugeridos?raio=&dias=&ordem=&vendedor=&industria= ─────────
export async function sugerirRoteirosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const opcoes = lerOpcoes(req.query as Record<string, unknown>);
    const filtros = await lerFiltros(req);
    const r = await calcularRoteiros(req, { ...opcoes, ...filtros });

    res.json({
      success: true,
      data: r.roteiros,
      meta: {
        raioKm: r.raioKm,
        diasParaEsfriar: r.diasParaEsfriar,
        pracas: r.pracas,
        // Quem NÃO entrou em roteiro nenhum, e por quê. A soma tem que fechar.
        foraDoMapa: r.foraDoMapa,
        ...(r.valorEmRiscoTotal !== undefined
          ? { valorEmRiscoTotal: r.valorEmRiscoTotal }
          : null),
        // O recorte que VALEU (o vendedor pedido por quem não vê a empresa toda é ignorado).
        filtros,
        // Honestidade sobre o que NÃO entrou na conta:
        aviso:
          "Distâncias são entre CIDADES (centroide do município), em linha reta. " +
          "Dentro da cidade a ordem ainda não é calculada — depende de geocodificar " +
          "o endereço dos clientes.",
      },
    });
  } catch (error) {
    responderErro(res, error, "sugeridos");
  }
}

// ─── GET /roteiros/clientes?cidades=1,2,3&vendedor=&industria= ───────────────
/** Os clientes das cidades de uma viagem, cada um com a situação e o motivo. Só leitura. Teto de 200 cidades. */
export async function clientesDoRoteiroHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cidades = lerCidades(req);
    const filtros = await lerFiltros(req);
    const r = await clientesDoRoteiro(req, cidades, filtros);
    res.json({
      success: true,
      data: r.clientes,
      meta: { hoje: r.hoje, filtros },
    });
  } catch (error) {
    responderErro(res, error, "clientes");
  }
}
