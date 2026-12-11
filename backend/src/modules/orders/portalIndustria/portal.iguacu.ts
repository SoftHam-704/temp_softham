/**
 * IGUAÇU (Metalúrgica Iguaçu) — o XML `PED_ONLINE` do portal dela. Porte byte a byte do V1
 * (E:\Sistemas_ia\RepOne, `backend/src/modules/portal/portal.controller.ts:176-239`, `exportIguacuHandler`): mesmas tags,
 * mesma ordem, mesmo recuo (2 espaços), `\n` entre linhas e NENHUM `\n` depois de `</PED_ONLINE>`; CNPJ do cliente e da
 * transportadora só dígitos; `T_ENTREGA` fixo 1; limites PED_CLI 20, PED_REPRS 10, PRAZOS 40, OBS 500, COD_PRODUTO 20.
 *
 * As 4 correções do V1 (plano R4 §1.2), e só elas:
 *  1. XML com escape (`&`, `<`, `>`, `"`, `'`) e sem caractere que o XML não aceita: o V1 jogava o texto cru e uma
 *     observação com `&` quebrava o arquivo;
 *  2. a chave é `(pedido, indústria)` (na leitura, `portal.leitura.ts`): o V1 buscava só pelo número, que se repete entre
 *     indústrias, e podia mandar o cabeçalho de um pedido com os itens de outro;
 *  3. quantidade fracionada BLOQUEIA o arquivo com aviso («a IGUAÇU só aceita peças inteiras»): o V1 truncava calado;
 *  4. nada é gravado em disco do servidor (o V1 gravava cópia se `IGUACU_EXPORT_PATH`): o arquivo sai só no download.
 * E, no mesmo espírito do 3: campo cortado no limite vira AVISO (o V1 cortava calado); código de produto maior que o limite
 * BLOQUEIA (cortado, seria outro produto).
 */
import {
  cortar,
  escaparXml,
  limparParaXml,
  quantidadeBR,
  quantidadeInteira,
  soDigitos,
  type AvisoDoPortal,
  type DadosDoPortal,
  type FormatoDoPortal,
} from "./portal.apoio";

const LIMITES = {
  PED_CLI: { max: 20, nome: "O pedido do cliente" },
  PED_REPRS: { max: 10, nome: "O número do pedido" },
  PRAZOS: { max: 40, nome: "A condição de pagamento" },
  OBS: { max: 500, nome: "A observação" },
} as const;
const MAX_COD_PRODUTO = 20;

export const IGUACU: FormatoDoPortal = {
  id: "iguacu",
  rotulo: "IGUAÇU",
  extensao: "xml",
  conferidoEm: "2026-11-30",
  fonteV1: "backend/src/modules/portal/portal.controller.ts:176-239",
  reconhece: (nome) => nome.includes("IGUACU"),
  montar: (d: DadosDoPortal) => {
    const avisos: AvisoDoPortal[] = [];

    /** Campo de texto do cabeçalho: limpa, corta no limite (com aviso) e escapa. */
    const campo = (valor: string | null, tag: keyof typeof LIMITES): string => {
      const { max, nome } = LIMITES[tag];
      const c = cortar(limparParaXml(valor), max);
      if (c.cortado)
        avisos.push({
          codigo: "CAMPO_CORTADO",
          mensagem: `${nome} tem ${c.tamanho} caracteres e a IGUAÇU aceita ${max}: vão só os ${max} primeiros.`,
          bloqueia: false,
        });
      return escaparXml(c.texto);
    };

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<PED_ONLINE>\n`;
    xml += `  <PEDIDO>\n`;
    xml += `    <CNPJ_CLI>${soDigitos(d.cli_cnpj)}</CNPJ_CLI>\n`;
    xml += `    <CNPJ_TRANSP>${soDigitos(d.tra_cgc)}</CNPJ_TRANSP>\n`;
    xml += `    <PED_CLI>${campo(d.ped_cliind, "PED_CLI")}</PED_CLI>\n`;
    xml += `    <PED_REPRS>${campo(d.ped_pedido, "PED_REPRS")}</PED_REPRS>\n`;
    xml += `    <PRAZOS>${campo(d.ped_condpag, "PRAZOS")}</PRAZOS>\n`;
    xml += `    <T_ENTREGA>1</T_ENTREGA>\n`;
    xml += `    <OBS>${campo(d.ped_obs, "OBS")}</OBS>\n`;
    xml += `  </PEDIDO>\n`;
    xml += `  <PRODUTOS>\n`;
    xml += `    <ITENS_PEDIDO>\n`;

    d.itens.forEach((item, index) => {
      const codigo = limparParaXml(item.codigo);
      const c = cortar(codigo, MAX_COD_PRODUTO);
      if (c.cortado)
        avisos.push({
          codigo: "CODIGO_LONGO",
          mensagem: `O produto ${codigo} tem ${c.tamanho} caracteres e a IGUAÇU aceita ${MAX_COD_PRODUTO}: cortado, seria outro produto. Corrija o código no pedido antes de gerar o arquivo.`,
          bloqueia: true,
        });
      const qde = quantidadeInteira(item.quantidade);
      if (qde === null)
        avisos.push({
          codigo: "QUANTIDADE_FRACIONADA",
          mensagem: `O produto ${codigo} está com ${quantidadeBR(item.quantidade)} unidades: a IGUAÇU só aceita peças inteiras. Corrija a quantidade no pedido antes de gerar o arquivo.`,
          bloqueia: true,
        });
      xml += `      <ITENS nItem="${index + 1}">\n`;
      xml += `        <COD_PRODUTO>${escaparXml(c.texto)}</COD_PRODUTO>\n`;
      xml += `        <QDE>${qde ?? ""}</QDE>\n`;
      xml += `      </ITENS>\n`;
    });

    xml += `    </ITENS_PEDIDO>\n`;
    xml += `  </PRODUTOS>\n`;
    xml += `</PED_ONLINE>`;

    if (d.itens.length === 0)
      avisos.push({
        codigo: "PEDIDO_SEM_ITENS",
        mensagem:
          "O pedido não tem itens: o portal da IGUAÇU receberia um pedido vazio.",
        bloqueia: true,
      });

    return {
      nome: `${d.ped_pedido.trim()}.xml`,
      tipo: "application/xml; charset=UTF-8",
      conteudo: xml,
      avisos,
    };
  },
};
