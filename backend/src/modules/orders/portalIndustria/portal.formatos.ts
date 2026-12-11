/**
 * ARQUIVO PARA O PORTAL DA INDÚSTRIA — registro dos formatos (onda R4, fase A1; plano `war-games/inventario-v2-100/R4-PLANO.md` §1).
 *
 * O REP baixa do RepOne o arquivo que o portal da indústria aceita e sobe lá. Cada formato vive AQUI, em código (sem DDL:
 * coluna nova em tabela do V1 para um formato em uso seria YAGNI): `reconhece` olha o nome da indústria (como o V1 fazia na
 * tela, `PortalsDialog.tsx:235-239`), mas no SERVIDOR e com casamento ÚNICO (dois formatos casando = nenhum arquivo + aviso).
 * O formato só MONTA o texto: não lê banco, não grava nada (nem em disco: o V1 gravava cópia com `IGUACU_EXPORT_PATH`; o
 * V2 entrega o arquivo no download e pronto).
 *
 * Portados (01/12/2026, ordem de Hamilton: «precisamos portar todas»): IGUAÇU, STAHL, POLO, OSPINA, SINALSUL, PHINIA, BORG,
 * TSA, VIEMAR, SAMPEL e PERFECT, as 11 marcas com arquivo no V1. PARAFLU (importa faturamento) e FANIA/PATRAL/ARCA (importam
 * pedido) são o caminho INVERSO e vivem na Importar Pedido; NINO, DRIVEWAY e 3RHO estão na lista do V1 sem rotina nenhuma.
 * Vocabulário (lei VENDAS): o arquivo leva código e quantidade; nada de comissão.
 */
import type { FormatoDoPortal } from "./portal.apoio";
import { IGUACU } from "./portal.iguacu";
import { PERFECT } from "./portal.perfect";
import { SAMPEL, TSA, VIEMAR } from "./portal.planilhas";
import { BORG, OSPINA, PHINIA, POLO, SINALSUL, STAHL } from "./portal.textos";

export type {
  ArquivoDoPortal,
  AvisoDoPortal,
  DadosDoPortal,
  FormatoDoPortal,
  ItemDoPortal,
} from "./portal.apoio";

/** Os formatos ativos. Novo formato = um arquivo `portal.<marca>.ts` + uma linha aqui. */
export const FORMATOS: readonly FormatoDoPortal[] = [
  IGUACU,
  STAHL,
  POLO,
  OSPINA,
  SINALSUL,
  PHINIA,
  BORG,
  TSA,
  VIEMAR,
  SAMPEL,
  PERFECT,
];

/** Sem acento e em maiúsculas (o `normalize` do `PortalsDialog.tsx:235-236` do V1). */
export const normalizarNome = (s: string | null | undefined): string =>
  (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

/**
 * O formato da indústria pelo nome reduzido + razão social. Casamento ÚNICO: nenhum = `null`; dois ou mais = `null` com os
 * rótulos em `ambiguos` (a tela diz que o cadastro casa com mais de um formato, em vez de escolher um calado).
 */
export function formatoDaIndustria(
  nomes: { nomered: string | null; nome: string | null },
  formatos: readonly FormatoDoPortal[] = FORMATOS,
): { formato: FormatoDoPortal | null; ambiguos: string[] } {
  const alvo = normalizarNome(`${nomes.nomered ?? ""} ${nomes.nome ?? ""}`);
  const casados = formatos.filter((f) => f.reconhece(alvo));
  if (casados.length === 1) return { formato: casados[0]!, ambiguos: [] };
  return { formato: null, ambiguos: casados.map((f) => f.rotulo) };
}
