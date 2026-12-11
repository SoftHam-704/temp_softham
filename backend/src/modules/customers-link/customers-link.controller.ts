/**
 * `POST /customers/link` (fora: `/api/customers/link`) — emite o link assinado que abre o Customers (PartsCRM) para o usuário
 * LOGADO. Contrato e motivos: `customers-link.util.ts`.
 *
 * Desligado por padrão (503), como a API `/v1`: precisa de `CUSTOMERS_LINK_PRIVATE_KEY` e de `CUSTOMERS_LINK_EMPRESAS` (lista
 * de CNPJ liberados; no piloto, só a R.O Consult). Fail-closed: exige sessão ATIVA em `sessoes_ativas` (o `authMiddleware` sozinho
 * só confere a assinatura do JWT), porque este link dá ENTRADA em outro sistema.
 */
import { Request, Response } from "express";
import { sessionRepository } from "../auth/postgres-gateways";
import { emitirLink, lerChavePrivada } from "./customers-link.util";

const URL_PADRAO = "https://partscrm.softham.com.br";
const LIMITE_POR_MINUTO = 10;
const recentes = new Map<string, number[]>(); // empresa:usuário

/**
 * `CUSTOMERS_LINK_EMPRESAS` = lista separada por vírgula de `CNPJ_NO_REPONE=CNPJ_NO_CUSTOMERS` (só `CNPJ` vale como `CNPJ=CNPJ`).
 * O mapa existe porque o CNPJ com que a pessoa ENTRA no RepOne nem sempre é o do tenant dela no Customers: no piloto, o RepOne V2 tem
 * UMA empresa no porteiro (SOFTHAM SISTEMAS, 00000000000001, schema `softhamdev`) cujo tenant carrega os dados da R.O Consult, e o
 * Customers registrou a RO pelo CNPJ dela (00000000000002). O `emp` do link é o do CUSTOMERS; o `sub` continua sendo o id da pessoa
 * no RepOne (é o `id_repone` de lá).
 *
 * ⚠️ É ARRANJO DE TESTE: `softhamdev` é um tenant de testes com os dados da RO sob o CNPJ real do Hamilton. Quando a RO entrar em produção com
 * empresa PRÓPRIA no porteiro, troque a linha por `00000000000002` (ou `00000000000002=00000000000002`) e tire a do Hamilton.
 */
export function lerConfig(env: NodeJS.ProcessEnv = process.env) {
  const bruta = env.CUSTOMERS_LINK_PRIVATE_KEY;
  const empresas = new Map<string, string>();
  for (const parte of (env.CUSTOMERS_LINK_EMPRESAS ?? "").split(",")) {
    const [origem, destino] = parte.split("=").map((x) => x.replace(/\D/g, ""));
    if (origem?.length === 14)
      empresas.set(origem, destino?.length === 14 ? destino : origem);
  }
  if (!bruta || empresas.size === 0) return null;
  try {
    return {
      chave: lerChavePrivada(bruta),
      kid: env.CUSTOMERS_LINK_KID || "k1",
      base: (env.CUSTOMERS_LINK_URL || URL_PADRAO).replace(/\/+$/, ""),
      empresas,
    };
  } catch {
    return null;
  }
}

function excedeuLimite(chave: string, agora = Date.now()): boolean {
  const janela = (recentes.get(chave) ?? []).filter((t) => agora - t < 60_000);
  janela.push(agora);
  recentes.set(chave, janela);
  return janela.length > LIMITE_POR_MINUTO;
}

/**
 * `GET /customers/disponivel` — diz ao front se ESTA empresa tem o CRM liberado (e portanto se o item do menu deve aparecer).
 * Não toca em banco nem emite nada: só confere a configuração e o CNPJ do token. Quem não é da lista não vê o item.
 */
export function disponivelHandler(req: Request, res: Response): void {
  res.setHeader("Cache-Control", "no-store");
  const cfg = lerConfig();
  const cnpj = String(req.user?.cnpj ?? "").replace(/\D/g, "");
  res.json({
    disponivel: !!cfg && cnpj.length === 14 && cfg.empresas.has(cnpj),
  });
}

export async function emitirLinkHandler(
  req: Request,
  res: Response,
): Promise<void> {
  res.setHeader("Cache-Control", "no-store");
  const cfg = lerConfig();
  if (!cfg) {
    res.status(503).json({
      code: "CUSTOMERS_LINK_DESLIGADO",
      message: "O acesso ao CRM não está configurado.",
    });
    return;
  }
  const u = req.user;
  const cnpj = String(u?.cnpj ?? "").replace(/\D/g, "");
  if (!u?.userId || !cnpj) {
    res
      .status(401)
      .json({ code: "INVALID_TOKEN", message: "Sessão inválida." });
    return;
  }
  try {
    const token = req.headers.authorization?.slice("Bearer ".length) ?? "";
    const sessao = await sessionRepository.findByToken(token);
    if (!sessao || !sessao.ativo) {
      res.status(401).json({
        code: "SESSION_REVOKED",
        message: "Sessão encerrada. Faça login novamente.",
      });
      return;
    }
    const emp = cfg.empresas.get(cnpj);
    if (!emp) {
      res.status(403).json({
        code: "CUSTOMERS_LINK_EMPRESA_NAO_LIBERADA",
        message: "Esta empresa não tem o CRM liberado.",
      });
      return;
    }
    if (excedeuLimite(`${u.schema ?? "-"}:${u.userId}`)) {
      res.status(429).json({
        code: "CUSTOMERS_LINK_LIMITE",
        message: "Muitas tentativas. Aguarde um minuto.",
      });
      return;
    }
    const e = emitirLink(cfg.chave, cfg.kid, String(u.userId), emp);
    // log SEM o token: só quem, de qual empresa e o jti (permite cruzar com o uso do outro lado)
    console.log(
      `[customers-link] emitido jti=${e.jti} user=${u.userId} empresa=${cnpj} emp=${emp}`,
    );
    res.json({ url: `${cfg.base}/entrar#t=${e.token}`, expira_em: e.exp });
  } catch (err) {
    console.error(
      "❌ [customers-link]",
      err instanceof Error ? err.message : err,
    );
    res.status(500).json({
      code: "ERRO_INTERNO",
      message: "Não foi possível abrir o CRM agora.",
    });
  }
}
