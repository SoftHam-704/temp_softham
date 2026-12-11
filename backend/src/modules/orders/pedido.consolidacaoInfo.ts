/**
 * LEITURA da consolidação (D-31): o papel do pedido (mestre / origem) e se o «Desfazer» é possível. Módulo à parte, só com
 * repositório e regras, para a leitura do pedido (`pedido.leitura.ts`) não importar a rotina de escrita (sem ciclo).
 */
import { SITUACAO_CONSOLIDADA } from "../../shared/situacaoPedido";
import { rotuloDaSituacao, textoDaConsolidacao } from "./pedido.regras";
import * as repo from "./pedido.repositorio";
import type { Cx } from "./pedido.repositorio";
import type { InfoDaConsolidacao } from "./pedido.tipos";

/** Por que o mestre NÃO se desfaz (`null` = pode). A mesma regra na leitura (botão) e na escrita (422). */
export async function porQueNaoDesfaz(
  cx: Cx,
  pedido: string,
  industria: number,
  situacao: string,
  transmissao: string,
): Promise<string | null> {
  if (situacao !== "P") {
    return `O pedido ${pedido} não está mais como Pedido (agora ${rotuloDaSituacao(situacao)}): volte-o a Pedido antes de desfazer a consolidação.`;
  }
  if (transmissao !== "sem_registro") {
    return `O pedido ${pedido} já foi enviado à indústria: a consolidação não se desfaz mais.`;
  }
  if ((await repo.contarNotasDoPedido(cx, pedido, industria)) > 0) {
    return `O pedido ${pedido} já tem nota fiscal lançada: a consolidação não se desfaz mais.`;
  }
  return null;
}

/** O papel do pedido numa consolidação (para a leitura e a tela). `null` = não participa (ou a DDL não está instalada). */
export async function infoDaConsolidacao(
  cx: Cx,
  pedido: string,
  industria: number,
  situacao: string,
  transmissao: string,
): Promise<InfoDaConsolidacao | null> {
  if (!(await repo.consolidacaoInstalada(cx))) return null;
  const s = situacao.trim();
  if (s === SITUACAO_CONSOLIDADA) {
    const mestre = (await repo.mestreDaOrigem(cx, pedido, industria)) ?? "";
    return {
      papel: "origem",
      mestre,
      origens: [],
      texto: textoDaConsolidacao(mestre, [pedido]).origem,
      pode_desfazer: false,
      motivo: `A consolidação se desfaz no pedido ${mestre}.`,
    };
  }
  const origens = (await repo.origensDoMestre(cx, pedido, industria)).map(
    (o) => o.ped_pedido!,
  );
  if (origens.length === 0) return null;
  const motivo = await porQueNaoDesfaz(cx, pedido, industria, s, transmissao);
  return {
    papel: "mestre",
    mestre: pedido,
    origens,
    texto: textoDaConsolidacao(pedido, origens).mestre,
    pode_desfazer: motivo === null,
    motivo,
  };
}
