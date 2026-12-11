/**
 * GERADOR DO PDF DO PEDIDO (F10e-1, RN-ENV-P6/P9): `pdfmake` no servidor, A4, retrato ou paisagem, cabeçalho da tabela repetido,
 * quebra só entre linhas, rodapé em TODA página com número, página x/y e código de conferência. Inter no texto e nos
 * números (variante «Inter Tab»: algarismos de largura igual, `fontes/gerar-fonte-tabular.py`), JetBrains Mono nos códigos e na conferência — TTF
 * embutidos em `./fontes` (licença OFL ao lado). Letra do corpo da tabela: 8 pt.
 *
 * Só desenha a `Fotografia`: não consulta banco, não calcula dinheiro, não decide conteúdo. Sem acesso a URL externa.
 */
import path from "node:path";
import type {
  Content,
  ContentTable,
  TableCell,
  TDocumentDefinitions,
} from "pdfmake/interfaces";
import { dataHoraBR } from "./documento.formatacao";
import type {
  ColunaFoto,
  Fotografia,
  ImagensDoDocumento,
} from "./documento.fotografia";
import type { FormatoDocumento } from "./documento.formato";

const PASTA_FONTES = path.join(__dirname, "fontes");

/*
 * CARREGAMENTO TARDIO (deploy de 25/11/2026): o pdfmake puxa pdfkit → fontkit, que é ESM; o `require()` de ESM só existe a
 * partir do Node 22.12 e o servidor da frota roda 22.11 — importado no topo, derrubava o backend INTEIRO na partida (o deploy
 * voltou sozinho). Carregado só quando um PDF é pedido, a partida não depende dele (o PDF segue atrás do interruptor
 * `VITE_PEDIDO_PDF_SERVIDOR`). Ligar o PDF em produção exige Node ≥ 22.12 no processo da API.
 */
type ModuloPdfmake = typeof import("pdfmake");
type Pdfmake = ModuloPdfmake extends { default: infer D } ? D : ModuloPdfmake;
let pdfmakeCarregado: Pdfmake | null = null;

async function carregarPdfmake(): Promise<Pdfmake> {
  if (pdfmakeCarregado) return pdfmakeCarregado;
  const m = (await import("pdfmake")) as unknown as { default?: Pdfmake };
  const pdfmake = (m.default ?? (m as unknown as Pdfmake)) as Pdfmake;
  configurar(pdfmake);
  pdfmakeCarregado = pdfmake;
  return pdfmake;
}

function configurar(pdfmake: Pdfmake): void {
  pdfmake.setFonts({
    Inter: {
      normal: path.join(PASTA_FONTES, "InterTab_400Regular.ttf"),
      bold: path.join(PASTA_FONTES, "InterTab_600SemiBold.ttf"),
      italics: path.join(PASTA_FONTES, "InterTab_400Regular.ttf"),
      bolditalics: path.join(PASTA_FONTES, "InterTab_600SemiBold.ttf"),
    },
    Mono: {
      normal: path.join(PASTA_FONTES, "JetBrainsMono_400Regular.ttf"),
      bold: path.join(PASTA_FONTES, "JetBrainsMono_700Bold.ttf"),
      italics: path.join(PASTA_FONTES, "JetBrainsMono_400Regular.ttf"),
      bolditalics: path.join(PASTA_FONTES, "JetBrainsMono_700Bold.ttf"),
    },
  });
  // nada de rede; do disco, só as fontes embutidas
  pdfmake.setUrlAccessPolicy(() => false);
  pdfmake.setLocalAccessPolicy((p: string) =>
    path.resolve(p).startsWith(path.resolve(PASTA_FONTES)),
  );
}

const TINTA = "#1a1a1a";
const CINZA = "#5f6368";
const LINHA = "#d4d4d4";
const FAIXA = "#efefef";
const ALERTA = "#b45309"; // âmbar: sinal de atenção (divergência real)
const ACENTO = "#0f766e"; // o ÚNICO acento (teal do tema): só no número do documento

const CORPO = 8;

export interface OpcoesGerador {
  geradoEm: Date;
  conferencia: string;
}

/** Larguras em pontos: colunas fixas escaladas ao papel; a descrição fica com o que sobra (mínimo 90 pt). */
function larguras(colunas: ColunaFoto[], util: number): (number | "*")[] {
  const fixa = colunas.reduce((s, c) => s + (c.largura ?? 0), 0);
  const fator = Math.min(1, (util - 90) / fixa);
  return colunas.map((c) =>
    c.largura === null ? "*" : Math.round(c.largura * fator * 10) / 10,
  );
}

function texto(
  t: string,
  c: ColunaFoto,
  extra: Record<string, unknown> = {},
): TableCell {
  return {
    text: t,
    alignment: c.alinhar,
    font: c.codigo ? "Mono" : "Inter",
    fontSize: CORPO,
    ...extra,
  } as TableCell;
}

function tabela(foto: Fotografia, util: number): ContentTable {
  const cols = foto.colunas;
  const n = cols.length;
  const idxTotal = cols.findIndex((c) => c.id === "total");
  const corpo: TableCell[][] = [];
  corpo.push(
    cols.map((c): TableCell => ({
      text: c.titulo,
      bold: true,
      fontSize: CORPO,
      alignment: c.alinhar,
      fillColor: FAIXA,
      color: TINTA,
    })),
  );
  for (const g of foto.grupos) {
    if (g.titulo !== null) {
      corpo.push([
        {
          text: g.titulo,
          colSpan: n,
          bold: true,
          fontSize: CORPO,
          color: TINTA,
          margin: [0, 3, 0, 1],
        } as TableCell,
        ...Array.from({ length: n - 1 }, (): TableCell => ({})),
      ]);
    }
    for (const linha of g.linhas) {
      corpo.push(cols.map((c, i) => texto(linha[i] ?? "", c)));
    }
    if (g.subtotal && idxTotal > 0) {
      const rotulo = `Subtotal — ${g.subtotal.itens}, ${g.subtotal.pecas} peças`;
      const fim = n - idxTotal - 1;
      corpo.push([
        {
          text: rotulo,
          colSpan: idxTotal,
          alignment: "right",
          fontSize: CORPO,
          color: CINZA,
        } as TableCell,
        ...Array.from({ length: idxTotal - 1 }, (): TableCell => ({})),
        {
          text: g.subtotal.total,
          alignment: "right",
          bold: true,
          fontSize: CORPO,
        } as TableCell,
        ...Array.from({ length: fim }, (): TableCell => ({})),
      ]);
    }
  }
  return {
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths: larguras(cols, util),
      body: corpo,
    },
    layout: {
      hLineWidth: (i: number, node: { table: { body: unknown[] } }) =>
        i === 0 || i === node.table.body.length ? 0.6 : 0.3,
      vLineWidth: () => 0,
      hLineColor: (i: number) => (i <= 1 ? "#7a7a7a" : LINHA),
      paddingTop: () => 2.2,
      paddingBottom: () => 2.2,
      paddingLeft: () => 3,
      paddingRight: () => 3,
    },
  } as ContentTable;
}

const par = (rotulo: string, valor: string): Content => ({
  text: [
    { text: `${rotulo}: `, color: CINZA },
    { text: valor, color: TINTA },
  ],
  fontSize: 8.5,
  margin: [0, 0, 0, 1.5],
});

/** Monta e devolve o PDF. Lança se o pdfmake falhar (o chamador traduz). */
export async function gerarPdf(
  foto: Fotografia,
  imagens: ImagensDoDocumento,
  formato: FormatoDocumento,
  op: OpcoesGerador,
): Promise<Buffer> {
  const pdfmake = await carregarPdfmake();
  const paisagem = formato.orientacao === "paisagem";
  const largPagina = paisagem ? 841.89 : 595.28;
  const margem = 28;
  const util = largPagina - margem * 2;

  const cabecalhoRep: Content[] = [];
  if (imagens.rep)
    cabecalhoRep.push({
      image: imagens.rep,
      fit: [120, 46],
      margin: [0, 0, 0, 4],
    });
  cabecalhoRep.push({
    text: foto.rep.nome,
    bold: true,
    fontSize: 11,
    color: TINTA,
  });
  for (const l of foto.rep.linhas)
    cabecalhoRep.push({ text: l, fontSize: 8, color: CINZA });

  const tituloBloco: Content = {
    stack: [
      {
        text: foto.titulo,
        fontSize: 9,
        bold: true,
        color: CINZA,
        alignment: "right",
        characterSpacing: 1,
      },
      {
        text: `nº ${foto.numero}`,
        font: "Mono",
        bold: true,
        fontSize: 18,
        color: ACENTO,
        alignment: "right",
      },
    ],
  };

  const meta = foto.meta;
  const colunasMeta = paisagem ? 4 : 2;
  const linhasMeta: Content[][] = [];
  for (let i = 0; i < meta.length; i += colunasMeta) {
    linhasMeta.push(
      meta.slice(i, i + colunasMeta).map(([r, v]) => ({
        stack: [
          { text: r, fontSize: 7.5, color: CINZA },
          { text: v, fontSize: 9, color: TINTA, bold: false },
        ],
        margin: [0, 0, 6, 4],
      })),
    );
  }
  const faltam = (linhasMeta.at(-1)?.length ?? colunasMeta) % colunasMeta;
  if (faltam !== 0)
    for (let k = faltam; k < colunasMeta; k++)
      linhasMeta.at(-1)!.push({ text: "" });

  const blocoIndustria: Content = {
    stack: [
      {
        text: "REPRESENTADA",
        fontSize: 7.5,
        bold: true,
        color: CINZA,
        characterSpacing: 0.6,
        margin: [0, 0, 0, 2],
      },
      ...(imagens.industria
        ? [
            {
              image: imagens.industria,
              fit: [90, 34],
              margin: [0, 0, 0, 3],
            } as Content,
          ]
        : []),
      { text: foto.industria.nome, bold: true, fontSize: 10 },
      ...foto.industria.linhas.map((l): Content => ({
        text: l,
        fontSize: 8.5,
        color: CINZA,
      })),
    ],
  };
  const blocoCliente: Content = {
    stack: [
      {
        text: "CLIENTE",
        fontSize: 7.5,
        bold: true,
        color: CINZA,
        characterSpacing: 0.6,
        margin: [0, 0, 0, 2],
      },
      { text: foto.cliente.nome, bold: true, fontSize: 10 },
      ...foto.cliente.linhas.map((l): Content => ({
        text: l,
        fontSize: 8.5,
        color: CINZA,
      })),
      ...(foto.cobranca ? [par("Cobrança", foto.cobranca)] : []),
    ],
  };
  const blocoTransp: Content[] = foto.transportadora
    ? [
        {
          stack: [
            {
              text: "TRANSPORTADORA",
              fontSize: 7.5,
              bold: true,
              color: CINZA,
              characterSpacing: 0.6,
              margin: [0, 0, 0, 2],
            },
            { text: foto.transportadora.nome, bold: true, fontSize: 9.5 },
            ...foto.transportadora.linhas.map((l): Content => ({
              text: l,
              fontSize: 8.5,
              color: CINZA,
            })),
          ],
          margin: [0, 6, 0, 0],
        },
      ]
    : [];

  const totais: Content = {
    table: {
      widths: [paisagem ? 130 : 120, 90],
      body: foto.totais.map((t): TableCell[] =>
        t.alerta
          ? [
              {
                text: t.rotulo,
                colSpan: 2,
                bold: true,
                fontSize: 8.5,
                color: ALERTA,
                margin: [0, 2, 0, 2],
              } as TableCell,
              {},
            ]
          : [
              {
                text: t.rotulo,
                fontSize: t.forte ? 10 : 8.5,
                bold: t.forte,
                color: t.forte ? TINTA : CINZA,
              },
              {
                text: t.valor,
                alignment: "right",
                fontSize: t.forte ? 10.5 : 8.5,
                bold: t.forte,
              },
            ],
      ),
    },
    layout: {
      hLineWidth: (i: number, node: { table: { body: unknown[] } }) =>
        i === 0 || i === node.table.body.length ? 0.6 : 0,
      vLineWidth: () => 0,
      hLineColor: () => "#7a7a7a",
      paddingTop: () => 2,
      paddingBottom: () => 2,
      paddingLeft: () => 2,
      paddingRight: () => 2,
    },
  } as Content;

  const rodapeDoCorpo: Content[] = [];
  const obs: Content = foto.observacao
    ? {
        stack: [
          {
            text: foto.observacao_titulo.toUpperCase(),
            fontSize: 7.5,
            bold: true,
            color: CINZA,
            characterSpacing: 0.6,
            margin: [0, 0, 0, 2],
          },
          { text: foto.observacao, fontSize: 8.5 },
        ],
      }
    : { text: "" };
  rodapeDoCorpo.push({
    columns: [
      { width: "*", stack: [obs] },
      { width: "auto", stack: [totais] },
    ],
    columnGap: 18,
    margin: [0, 10, 0, 0],
    unbreakable: true,
  } as Content);
  if (foto.secoes.assinatura) {
    rodapeDoCorpo.push({
      columns: [
        {
          text: "Assinatura do comprador: ________________________________",
          fontSize: 8.5,
          margin: [0, 26, 0, 0],
        },
        {
          text: "Data: ____/____/______",
          fontSize: 8.5,
          margin: [0, 26, 0, 0],
          width: 130,
        },
      ],
      unbreakable: true,
    } as Content);
  }
  if (foto.secoes.nao_recibo) {
    rodapeDoCorpo.push({
      text: "Este documento não vale como recibo.",
      fontSize: 8,
      italics: true,
      color: CINZA,
      margin: [0, 8, 0, 0],
    });
  }

  const doc: TDocumentDefinitions = {
    pageSize: "A4",
    pageOrientation:
      formato.orientacao === "paisagem" ? "landscape" : "portrait",
    pageMargins: [margem, 40, margem, 36],
    info: {
      title: `${foto.titulo} nº ${foto.numero}`,
      creator: "RepOne",
      producer: "RepOne",
    },
    defaultStyle: { font: "Inter", fontSize: CORPO, color: TINTA },
    header: (pagina: number): Content =>
      pagina > 1
        ? {
            text: foto.resumo,
            fontSize: 8,
            color: CINZA,
            margin: [margem, 18, margem, 0],
          }
        : { text: "" },
    footer: (pagina: number, total: number): Content => ({
      margin: [margem, 12, margem, 0],
      fontSize: 7.5,
      color: CINZA,
      text: [
        `Pedido nº ${foto.numero} · página ${pagina}/${total} · conferência `,
        { text: op.conferencia, font: "Mono", bold: true, color: TINTA },
        ` · gerado pelo RepOne em ${dataHoraBR(op.geradoEm)}`,
      ],
    }),
    content: [
      {
        columns: [
          { width: "*", stack: cabecalhoRep },
          { width: 200, stack: [tituloBloco] },
        ],
        margin: [0, 0, 0, 8],
      },
      {
        table: {
          widths: Array.from({ length: colunasMeta }, () => "*"),
          body: linhasMeta,
        },
        layout: {
          hLineWidth: (i: number, n: { table: { body: unknown[] } }) =>
            i === 0 || i === n.table.body.length ? 0.5 : 0,
          vLineWidth: () => 0,
          hLineColor: () => LINHA,
          paddingTop: () => 4,
          paddingBottom: () => 0,
          paddingLeft: () => 0,
          paddingRight: () => 0,
        },
        margin: [0, 0, 0, 6],
      } as Content,
      {
        columns: [
          { width: "*", stack: [blocoIndustria, ...blocoTransp] },
          { width: "*", stack: [blocoCliente] },
        ],
        columnGap: 18,
        margin: [0, 0, 0, 10],
      },
      tabela(foto, util),
      ...rodapeDoCorpo,
    ],
  };

  const out = pdfmake.createPdf(doc);
  return out.getBuffer();
}
