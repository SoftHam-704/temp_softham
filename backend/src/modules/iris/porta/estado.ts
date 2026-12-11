/**
 * PORTA SOMBRA — o ESTADO observável (achado 6 da auditoria da F5: os contadores
 * existiam e NINGUÉM os lia; "ligada sem chave" falhava calada).
 *
 * Só números e booleanos — nenhuma pergunta, nenhum nome, nenhum valor de
 * chave (só se ela EXISTE). Serve para o dono ver, com um GET, se a sombra está
 * viva e o que ela está fazendo: ligada, quantos tenants, quantas chamadas,
 * quantas falhas por classe, quantas linhas gravadas e quantas se perderam.
 */
import type { Request, Response } from "express";
import { contagemDoCliente } from "./clienteJev";
import { contagemDoExecutor } from "./executar";
import { PORTA_CONFIG, configVersao } from "./porta.config";
import { contagemDoRegistro } from "./registro";
import { contagem as contagemDaSombra, sombraLigada } from "./sombra";
import { catalogoAtivo } from "../chat.controller";
import { VERSAO_DO_PACOTE_VISUAL, contagemDoPlanoVisual, modoDoPlanoVisual } from "../planoVisualAtivo";

export function estadoDaPortaSombra() {
  const chavePresente = Boolean(process.env.JEV_API_KEY?.trim());
  const ligada = sombraLigada();
  const avisos: string[] = [];
  if (ligada && !chavePresente) avisos.push("sombra LIGADA mas JEV_API_KEY ausente: toda chamada é pulada em silêncio");
  if (ligada && !PORTA_CONFIG.precoUsdPorMilhaoDeTokens) avisos.push("sombra LIGADA mas o preço do Jev não está na config: a sombra NÃO roda (D-10)");
  if (ligada && PORTA_CONFIG.tenantsPermitidos.length === 0) avisos.push("sombra LIGADA mas a allowlist de tenants está vazia: nada é medido");
  return {
    ligada,
    chave_presente: chavePresente,
    tenants_permitidos: PORTA_CONFIG.tenantsPermitidos.length,
    modelo: PORTA_CONFIG.modelo,
    preco_conhecido: PORTA_CONFIG.precoUsdPorMilhaoDeTokens !== null,
    teto_custo_usd_por_dia: PORTA_CONFIG.tetos.custoUsdPorDia,
    config_versao: configVersao(catalogoAtivo()),
    avisos,
    sombra: { ...contagemDaSombra },
    executor: { ...contagemDoExecutor },
    cliente: { ...contagemDoCliente, pulos: { ...contagemDoCliente.pulos }, erros: { ...contagemDoCliente.erros } },
    registro: { ...contagemDoRegistro },
    /** O plano visual (alpha.39): o Jev escolhe como cada bloco é desenhado. `modo` vem de IRIS_PLANO_VISUAL. */
    plano_visual: { modo: modoDoPlanoVisual(), versao_pacote: VERSAO_DO_PACOTE_VISUAL, ...contagemDoPlanoVisual },
  };
}

export function portaSombraEstadoHandler(_req: Request, res: Response): void {
  res.json({ success: true, data: estadoDaPortaSombra() });
}
