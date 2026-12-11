/* FIXTURE ANÔNIMA E FICTÍCIA do documento do fechamento (F9b-casca) — SÓ para a prévia de desenvolvimento
   (`routes/fech-previa.tsx`). Clientes, indústrias, vendedores e redes por CÓDIGO; valores e telefones INVENTADOS
   (nada aqui é dado de empresa real). Gerada por script a partir de literais; nenhum número é calculado na tela. */
import type { DocumentoDoFechamento } from "@/lib/fechamentoDocumento";

export const DOCUMENTO_FICTICIO: DocumentoDoFechamento = {
  cabecalho: {
    titulo: "Plano de fechamento de novembro/2026",
    empresa: "Empresa Exemplo",
    subtitulo:
      "Dados de venda até 24/11/2026 às 15h12 (o dia 24 está parcial). Venda é pedido P ou F com itens, pela visão canônica de vendas. Ficam 4 dias úteis: 25, 26, 27 e 30/11.",
    geradoEm: "2026-11-24T15:12:00",
    escopo: "gestor",
  },
  retrato: {
    cartoes: [
      {
        id: "vendido",
        rotulo: "Novembro até 24/11 (15 dias úteis)",
        valor: {
          n: 3012000,
          formato: "moeda_curta",
        },
        detalhe: "176 pedidos · 91 clientes",
        sinal: "neutro",
      },
      {
        id: "mes_anterior",
        rotulo: "Outubro no mesmo ponto (até 22/10, 15 d.u.)",
        valor: {
          n: -11,
          formato: "variacao",
        },
        detalhe: "R$ 3,39 mi em out · 97 clientes",
        sinal: "risco",
      },
      {
        id: "ano_anterior",
        rotulo: "Novembro/2025 no mesmo ponto (até 24/11/25)",
        valor: {
          n: 14,
          formato: "variacao",
        },
        detalhe: "R$ 2,64 mi · mês fechou em R$ 5,2 mi",
        sinal: "ok",
      },
      {
        id: "meta",
        rotulo: "Meta do mês (indústrias ativas)",
        valor: {
          n: 6900000,
          formato: "moeda_curta",
        },
        detalhe: "44% feito · faltam R$ 3,89 mi",
        sinal: "aviso",
      },
      {
        id: "projecao",
        rotulo: "Onde o mês deve chegar (projeção do BI)",
        valor: {
          n: 4780000,
          formato: "moeda_curta",
        },
        detalhe: "faixa R$ 3,1 mi a R$ 6,4 mi · 12 meses de perfil",
        sinal: "neutro",
      },
    ],
    leitura: [
      {
        texto:
          "Novembro não está fraco contra o ano passado (+14% sobre nov/2025 no mesmo ponto); está fraco contra o ritmo de 2026 (-11% sobre outubro no mesmo dia útil) e longe da meta: faltam R$ 3,89 mi em 4 dias úteis, contra a média de R$ 200 mil por dia útil feita em novembro. ",
      },
      {
        texto: "A queda tem endereço: IND-03.",
        forte: true,
      },
      {
        texto:
          " Vendeu R$ 77.900 contra R$ 551.300 em outubro no mesmo ponto (-86%; 9 clientes contra 14). ",
      },
      {
        texto: "E a queda de IND-03 é, quase toda, um pedido só:",
        forte: true,
      },
      {
        texto:
          " a REDE 01 (9 lojas, carteira do VENDEDOR B) comprou IND-03 em todos os meses de maio a outubro (mediana R$ 515 mil por mês; a última foi em 09/10) e ainda não comprou IND-03 em novembro. A rede continua comprando IND-01 e IND-02 normalmente. IND-04 (+28%) e IND-01 (84% da meta já feitos) seguram o mês.",
      },
    ],
    tituloDasAcoes: "O que fazer amanhã cedo",
    acoes: [
      {
        titulo: "Ligar para o comprador da REDE 01 e fechar o pedido mensal de IND-03",
        texto:
          "(9 lojas; mediana R$ 515 mil por mês; o último foi em 09/10). Sozinho, ele recupera a queda de novembro contra outubro.",
        lista: "l2b",
      },
      {
        titulo: "Transformar em pedido as 8 cotações já CONFIRMADAS",
        texto:
          "(R$ 181.900): CLIENTE 0171 IND-01 · CLIENTE 0249 IND-02 · CLIENTE 0096 IND-01 · CLIENTE 0126 IND-01 · e mais 4.",
        lista: "l1",
      },
      {
        titulo: "Fechar as cotações grandes em aberto:",
        texto:
          "CLIENTE 0247 IND-04 R$ 470.100 (VENDEDOR A) · CLIENTE 0257 IND-04 R$ 168.300 (VENDEDOR D). Ao todo são 46 cotações vivas, R$ 1.104.000.",
        lista: "l1",
      },
      {
        titulo: "Cobrar quem compra todo mês e ainda não comprou:",
        texto:
          "30 clientes não compraram nada em novembro (média somada R$ 889.000/mês) e 40 lojas têm a indústria de sempre faltando. IND-04 é onde cabe mais.",
        lista: "l2",
      },
      {
        titulo: "Cada vendedor abre a sua lista",
        texto:
          "(seção «Por vendedor»): VENDEDOR A tem R$ 1,45 mi em 46 clientes; VENDEDOR B tem R$ 780 mil em 25 clientes. Na planilha, marcar «liguei» e «vendeu» para medir o resultado na segunda.",
        lista: "vend",
      },
    ],
  },
  quantoVale: {
    linhas: [
      {
        id: "em_jogo",
        rotulo: "Dinheiro em jogo nas listas, por cliente, sem contar o mesmo cliente duas vezes",
        valor: 3640000,
        destaque: true,
        nota: "140 clientes (70 aparecem em mais de uma lista; somar as listas daria R$ 7.310.000)",
      },
      {
        id: "esperado",
        rotulo:
          "Quanto disso costuma virar venda numa última semana comum (taxas medidas nos meses anteriores)",
        valor: 2240000,
        destaque: true,
        nota: "R$ 2.320.000 se todas as cotações confirmadas virarem pedido",
      },
      {
        id: "projecao",
        rotulo: "O que a projeção do BI já espera do resto do mês",
        valor: 1760000,
        destaque: false,
        nota: "o mês fecharia em R$ 4.780.000",
      },
    ],
    leitura: [
      {
        texto:
          "a meta não fecha nem convertendo tudo o que está mapeado. O que um esforço concentrado pode mudar é sair do fechamento comum para perto do mesmo mês do ano passado. As taxas de conversão vêm de amostras pequenas (cotação: 21 casos), então são estimativa, não promessa.",
      },
    ],
  },
  porIndustria: {
    periodos: {
      atual: "Nov até 24/11",
      mesAnterior: "Out até 22/10",
      anoAnterior: "Nov/25 até 24/11",
    },
    linhas: [
      {
        industria: {
          id: 1,
          nome: "IND-01",
        },
        vendido: 1240000,
        mesAnterior: 930000,
        anoAnterior: 992000,
        variacaoPct: 33,
        meta: 1488000,
        pctMeta: 83,
        projecao: 1798000,
        falta: 248000,
        clientes: {
          atual: 48,
          anterior: 50,
        },
      },
      {
        industria: {
          id: 2,
          nome: "IND-02",
        },
        vendido: 729411,
        mesAnterior: 656469,
        anoAnterior: 583528,
        variacaoPct: 11,
        meta: 1057645,
        pctMeta: 69,
        projecao: 1057645,
        falta: 328234,
        clientes: {
          atual: 43,
          anterior: 45,
        },
      },
      {
        industria: {
          id: 3,
          nome: "IND-03",
        },
        vendido: 516666,
        mesAnterior: 542499,
        anoAnterior: 413332,
        variacaoPct: -5,
        meta: 878332,
        pctMeta: 59,
        projecao: 749165,
        falta: 361666,
        clientes: {
          atual: 38,
          anterior: 40,
        },
      },
      {
        industria: {
          id: 4,
          nome: "IND-04",
        },
        vendido: 400000,
        mesAnterior: 480000,
        anoAnterior: 320000,
        variacaoPct: -17,
        meta: 780000,
        pctMeta: 51,
        projecao: 580000,
        falta: 380000,
        clientes: {
          atual: 33,
          anterior: 35,
        },
      },
      {
        industria: {
          id: 5,
          nome: "IND-05",
        },
        vendido: 326315,
        mesAnterior: 244736,
        anoAnterior: 261052,
        variacaoPct: 33,
        meta: 717893,
        pctMeta: 45,
        projecao: 473156,
        falta: 391578,
        clientes: {
          atual: 28,
          anterior: 30,
        },
      },
      {
        industria: {
          id: 6,
          nome: "IND-06",
        },
        vendido: 275555,
        mesAnterior: 247999,
        anoAnterior: 220444,
        variacaoPct: 11,
        meta: 675109,
        pctMeta: 41,
        projecao: 399554,
        falta: 399554,
        clientes: {
          atual: 23,
          anterior: 25,
        },
      },
      {
        industria: {
          id: 7,
          nome: "IND-07",
        },
        vendido: 238461,
        mesAnterior: 250384,
        anoAnterior: 190768,
        variacaoPct: -5,
        meta: 643844,
        pctMeta: 37,
        projecao: 345768,
        falta: 405383,
        clientes: {
          atual: 18,
          anterior: 20,
        },
      },
      {
        industria: {
          id: 8,
          nome: "IND-08",
        },
        vendido: 210169,
        mesAnterior: 252202,
        anoAnterior: 168135,
        variacaoPct: -17,
        meta: 619998,
        pctMeta: 34,
        projecao: null,
        falta: 409829,
        clientes: {
          atual: 13,
          anterior: 15,
        },
      },
    ],
    nota: "IND-08 tem meta mas está inativa e sem venda: fica fora da meta total, como no BI. A projeção divide o vendido até o dia 24 pela fração do mês que costuma estar vendida no dia 24 (mediana de 12 meses).",
  },
  porVendedor: {
    periodos: {
      atual: "Nov até 24/11",
      mesAnterior: "Out até 22/10",
      anoAnterior: "Nov/25 até 24/11",
      media: "Média mensal mai–out",
    },
    linhas: [
      {
        vendedor: {
          id: 10,
          nome: "VENDEDOR A",
        },
        clientesAtivos: 118,
        vendido: 1080000,
        mesAnterior: 1296000,
        variacaoPct: -17,
        anoAnterior: 972000,
        mediaMensal: 2808000,
        emJogo: 1404000,
        clientesParaProcurar: 47,
      },
      {
        vendedor: {
          id: 11,
          nome: "VENDEDOR B",
        },
        clientesAtivos: 104,
        vendido: 675000,
        mesAnterior: 810000,
        variacaoPct: -17,
        anoAnterior: 607500,
        mediaMensal: 1755000,
        emJogo: 877500,
        clientesParaProcurar: 41,
      },
      {
        vendedor: {
          id: 12,
          nome: "VENDEDOR C",
        },
        clientesAtivos: 90,
        vendido: 490909,
        mesAnterior: 589090,
        variacaoPct: -17,
        anoAnterior: 441818,
        mediaMensal: 1276363,
        emJogo: 638181,
        clientesParaProcurar: 35,
      },
      {
        vendedor: {
          id: 13,
          nome: "VENDEDOR D",
        },
        clientesAtivos: 76,
        vendido: 385714,
        mesAnterior: 462856,
        variacaoPct: -17,
        anoAnterior: 347142,
        mediaMensal: 1002856,
        emJogo: 501428,
        clientesParaProcurar: 29,
      },
      {
        vendedor: {
          id: 14,
          nome: "VENDEDOR E",
        },
        clientesAtivos: 62,
        vendido: 317647,
        mesAnterior: 381176,
        variacaoPct: -17,
        anoAnterior: 285882,
        mediaMensal: 825882,
        emJogo: 412941,
        clientesParaProcurar: 23,
      },
      {
        vendedor: {
          id: 15,
          nome: "VENDEDOR F",
        },
        clientesAtivos: 48,
        vendido: 270000,
        mesAnterior: 324000,
        variacaoPct: -17,
        anoAnterior: 243000,
        mediaMensal: 702000,
        emJogo: 351000,
        clientesParaProcurar: 17,
      },
      {
        vendedor: {
          id: null,
          nome: "Sem dono (sem vendedor)",
        },
        clientesAtivos: 34,
        vendido: 234782,
        mesAnterior: 281738,
        variacaoPct: -17,
        anoAnterior: 211303,
        mediaMensal: 610433,
        emJogo: 305216,
        clientesParaProcurar: 11,
      },
    ],
  },
  listas: {
    converter: {
      numero: "1",
      titulo: "Converter — cotações dos últimos 60 dias que ainda não viraram venda",
      nota: [
        {
          texto:
            "Situações C (cotação), A (cotação confirmada) e J (pedido do portal); clientes e indústrias ativos; sai a cotação quando o cliente já comprou daquela indústria depois dela. Das 21 cotações que ficaram paradas mais de 60 dias, 6 (29%) tiveram compra da mesma indústria em até 30 dias: a taxa é só um piso.",
        },
      ],
      recorte: null,
      linhas: [
        {
          situacao: {
            codigo: "A",
            rotulo: "CONFIRMADA",
          },
          numero: "EX921000",
          data: "2026-11-24",
          cliente: {
            codigo: 56,
            nome: "CLIENTE 0056",
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          itens: 73,
          valor: 369430,
          ultimaCompra: "2026-07-10",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(31) 3100-1000",
            whatsapp: "(31) 91000-1000",
          },
        },
        {
          situacao: {
            codigo: "A",
            rotulo: "CONFIRMADA",
          },
          numero: "EX921037",
          data: "2026-11-23",
          cliente: {
            codigo: 785,
            nome: "CLIENTE 0785",
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          itens: 274,
          valor: 208950,
          ultimaCompra: "2026-11-02",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "3131011037",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "A",
            rotulo: "CONFIRMADA",
          },
          numero: "EX921074",
          data: "2026-11-22",
          cliente: {
            codigo: 476,
            nome: "CLIENTE 0476",
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          itens: 88,
          valor: 145623,
          ultimaCompra: "2026-11-03",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "A",
            rotulo: "CONFIRMADA",
          },
          numero: "EX921111",
          data: "2026-11-21",
          cliente: {
            codigo: 407,
            nome: "CLIENTE 0407",
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          itens: 167,
          valor: 111870,
          ultimaCompra: "2026-11-04",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "31 3103-1111",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "A",
            rotulo: "CONFIRMADA",
          },
          numero: "EX921148",
          data: "2026-11-20",
          cliente: {
            codigo: 1517,
            nome: "CLIENTE 1517",
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          itens: 141,
          valor: 90806,
          ultimaCompra: "2026-11-05",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: null,
            whatsapp: "31911481040",
          },
        },
        {
          situacao: {
            codigo: "A",
            rotulo: "CONFIRMADA",
          },
          numero: "EX921185",
          data: "2026-11-19",
          cliente: {
            codigo: 1418,
            nome: "CLIENTE 1418",
          },
          industria: {
            id: 6,
            nome: "IND-06",
          },
          itens: 406,
          valor: 76408,
          ultimaCompra: "2026-07-15",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "(35) 3105-1185",
            whatsapp: "35 91050-1185",
          },
        },
        {
          situacao: {
            codigo: "A",
            rotulo: "CONFIRMADA",
          },
          numero: "EX921222",
          data: "2026-11-18",
          cliente: {
            codigo: 100,
            nome: "CLIENTE 0100",
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          itens: 182,
          valor: 66028,
          ultimaCompra: "2026-11-07",
          vendedor: {
            id: null,
            nome: "Sem dono (sem vendedor)",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "A",
            rotulo: "CONFIRMADA",
          },
          numero: "EX921259",
          data: "2026-11-17",
          cliente: {
            codigo: 844,
            nome: "CLIENTE 0844",
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          itens: 132,
          valor: 58703,
          ultimaCompra: "2026-11-08",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(31) 3107-1259",
            whatsapp: "(31) 91259-1070",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921296",
          data: "2026-11-16",
          cliente: {
            codigo: 1934,
            nome: "CLIENTE 1934",
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          itens: 478,
          valor: 51965,
          ultimaCompra: "2026-11-09",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "3131081296",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921333",
          data: "2026-11-15",
          cliente: {
            codigo: 1223,
            nome: "CLIENTE 1223",
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          itens: 585,
          valor: 47257,
          ultimaCompra: "2026-11-10",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921370",
          data: "2026-11-14",
          cliente: {
            codigo: 1007,
            nome: "CLIENTE 1007",
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          itens: 348,
          valor: 42995,
          ultimaCompra: "2026-07-20",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "31 3110-1370",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921407",
          data: "2026-11-13",
          cliente: {
            codigo: 1899,
            nome: "CLIENTE 1899",
          },
          industria: {
            id: 6,
            nome: "IND-06",
          },
          itens: 498,
          valor: 39764,
          ultimaCompra: "2026-11-12",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: null,
            whatsapp: "31914071110",
          },
        },
        {
          situacao: {
            codigo: "J",
            rotulo: "portal",
          },
          numero: "EX921444",
          data: "2026-11-12",
          cliente: {
            codigo: 214,
            nome: "CLIENTE 0214",
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          itens: 535,
          valor: 36408,
          ultimaCompra: "2026-11-13",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "(35) 3112-1444",
            whatsapp: "35 91120-1444",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921481",
          data: "2026-11-11",
          cliente: {
            codigo: 1201,
            nome: "CLIENTE 1201",
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          itens: 393,
          valor: 34346,
          ultimaCompra: "2026-11-14",
          vendedor: {
            id: null,
            nome: "Sem dono (sem vendedor)",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921518",
          data: "2026-11-10",
          cliente: {
            codigo: 1147,
            nome: "CLIENTE 1147",
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          itens: 195,
          valor: 31995,
          ultimaCompra: "2026-11-15",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(31) 3114-1518",
            whatsapp: "(31) 91518-1140",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921555",
          data: "2026-11-09",
          cliente: {
            codigo: 1312,
            nome: "CLIENTE 1312",
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          itens: 467,
          valor: 30162,
          ultimaCompra: "2026-07-10",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "3131151555",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921592",
          data: "2026-11-08",
          cliente: {
            codigo: 866,
            nome: "CLIENTE 0866",
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          itens: 498,
          valor: 28070,
          ultimaCompra: "2026-11-17",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921629",
          data: "2026-11-07",
          cliente: {
            codigo: 1717,
            nome: "CLIENTE 1717",
          },
          industria: {
            id: 6,
            nome: "IND-06",
          },
          itens: 31,
          valor: 26379,
          ultimaCompra: "2026-11-18",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "31 3117-1629",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921666",
          data: "2026-11-06",
          cliente: {
            codigo: 400,
            nome: "CLIENTE 0400",
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          itens: 191,
          valor: 25485,
          ultimaCompra: "2026-11-19",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: null,
            whatsapp: "31916661180",
          },
        },
        {
          situacao: {
            codigo: "J",
            rotulo: "portal",
          },
          numero: "EX921703",
          data: "2026-11-05",
          cliente: {
            codigo: 817,
            nome: "CLIENTE 0817",
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          itens: 354,
          valor: 24111,
          ultimaCompra: "2026-11-20",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "(35) 3119-1703",
            whatsapp: "35 91190-1703",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921740",
          data: "2026-11-24",
          cliente: {
            codigo: 1735,
            nome: "CLIENTE 1735",
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          itens: 51,
          valor: 23041,
          ultimaCompra: "2026-07-15",
          vendedor: {
            id: null,
            nome: "Sem dono (sem vendedor)",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921777",
          data: "2026-11-23",
          cliente: {
            codigo: 1920,
            nome: "CLIENTE 1920",
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          itens: 289,
          valor: 22004,
          ultimaCompra: "2026-11-22",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(31) 3121-1777",
            whatsapp: "(31) 91777-1210",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921814",
          data: "2026-11-22",
          cliente: {
            codigo: 417,
            nome: "CLIENTE 0417",
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          itens: 30,
          valor: 20951,
          ultimaCompra: "2026-11-23",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "3131221814",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921851",
          data: "2026-11-21",
          cliente: {
            codigo: 716,
            nome: "CLIENTE 0716",
          },
          industria: {
            id: 6,
            nome: "IND-06",
          },
          itens: 382,
          valor: 19885,
          ultimaCompra: "2026-11-01",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921888",
          data: "2026-11-20",
          cliente: {
            codigo: 384,
            nome: "CLIENTE 0384",
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          itens: 166,
          valor: 19849,
          ultimaCompra: "2026-11-02",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "31 3124-1888",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921925",
          data: "2026-11-19",
          cliente: {
            codigo: 618,
            nome: "CLIENTE 0618",
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          itens: 113,
          valor: 18773,
          ultimaCompra: "2026-07-20",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: null,
            whatsapp: "31919251250",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921962",
          data: "2026-11-18",
          cliente: {
            codigo: 1047,
            nome: "CLIENTE 1047",
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          itens: 401,
          valor: 17991,
          ultimaCompra: "2026-11-04",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "(35) 3126-1962",
            whatsapp: "35 91260-1962",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX921999",
          data: "2026-11-17",
          cliente: {
            codigo: 1130,
            nome: "CLIENTE 1130",
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          itens: 528,
          valor: 17492,
          ultimaCompra: "2026-11-05",
          vendedor: {
            id: null,
            nome: "Sem dono (sem vendedor)",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922036",
          data: "2026-11-16",
          cliente: {
            codigo: 403,
            nome: "CLIENTE 0403",
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          itens: 319,
          valor: 17180,
          ultimaCompra: "2026-11-06",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(31) 3128-2036",
            whatsapp: "(31) 92036-1280",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922073",
          data: "2026-11-15",
          cliente: {
            codigo: 1260,
            nome: "CLIENTE 1260",
          },
          industria: {
            id: 6,
            nome: "IND-06",
          },
          itens: 170,
          valor: 16275,
          ultimaCompra: "2026-11-07",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "3131292073",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922110",
          data: "2026-10-10",
          cliente: {
            codigo: 65,
            nome: "CLIENTE 0065",
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          itens: 403,
          valor: 16170,
          ultimaCompra: "2026-07-10",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922147",
          data: "2026-10-11",
          cliente: {
            codigo: 347,
            nome: "CLIENTE 0347",
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          itens: 366,
          valor: 15065,
          ultimaCompra: "2026-11-09",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "31 3131-2147",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922184",
          data: "2026-10-12",
          cliente: {
            codigo: 29,
            nome: "CLIENTE 0029",
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          itens: 170,
          valor: 15044,
          ultimaCompra: "2026-11-10",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: null,
            whatsapp: "31921841320",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922221",
          data: "2026-10-13",
          cliente: {
            codigo: 375,
            nome: "CLIENTE 0375",
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          itens: 527,
          valor: 14383,
          ultimaCompra: "2026-11-11",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "(35) 3133-2221",
            whatsapp: "35 91330-2221",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922258",
          data: "2026-10-14",
          cliente: {
            codigo: 1372,
            nome: "CLIENTE 1372",
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          itens: 300,
          valor: 14362,
          ultimaCompra: "2026-11-12",
          vendedor: {
            id: null,
            nome: "Sem dono (sem vendedor)",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922295",
          data: "2026-10-15",
          cliente: {
            codigo: 918,
            nome: "CLIENTE 0918",
          },
          industria: {
            id: 6,
            nome: "IND-06",
          },
          itens: 516,
          valor: 13718,
          ultimaCompra: "2026-07-15",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(31) 3135-2295",
            whatsapp: "(31) 92295-1350",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922332",
          data: "2026-10-16",
          cliente: {
            codigo: 1463,
            nome: "CLIENTE 1463",
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          itens: 596,
          valor: 13588,
          ultimaCompra: "2026-11-14",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "3131362332",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922369",
          data: "2026-10-17",
          cliente: {
            codigo: 705,
            nome: "CLIENTE 0705",
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          itens: 521,
          valor: 12954,
          ultimaCompra: "2026-11-15",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922406",
          data: "2026-10-18",
          cliente: {
            codigo: 945,
            nome: "CLIENTE 0945",
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          itens: 62,
          valor: 12823,
          ultimaCompra: "2026-11-16",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "31 3138-2406",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922480",
          data: "2026-10-20",
          cliente: {
            codigo: 1322,
            nome: "CLIENTE 1322",
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          itens: 570,
          valor: 12340,
          ultimaCompra: "2026-07-20",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "(35) 3140-2480",
            whatsapp: "35 91400-2480",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922443",
          data: "2026-10-19",
          cliente: {
            codigo: 725,
            nome: "CLIENTE 0725",
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          itens: 369,
          valor: 12252,
          ultimaCompra: "2026-11-17",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: null,
            whatsapp: "31924431390",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922517",
          data: "2026-10-21",
          cliente: {
            codigo: 718,
            nome: "CLIENTE 0718",
          },
          industria: {
            id: 6,
            nome: "IND-06",
          },
          itens: 481,
          valor: 12085,
          ultimaCompra: "2026-11-19",
          vendedor: {
            id: null,
            nome: "Sem dono (sem vendedor)",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922591",
          data: "2026-10-23",
          cliente: {
            codigo: 1940,
            nome: "CLIENTE 1940",
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          itens: 576,
          valor: 11536,
          ultimaCompra: "2026-11-21",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "3131432591",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922554",
          data: "2026-10-22",
          cliente: {
            codigo: 235,
            nome: "CLIENTE 0235",
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          itens: 595,
          valor: 11259,
          ultimaCompra: "2026-11-20",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(31) 3142-2554",
            whatsapp: "(31) 92554-1420",
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922628",
          data: "2026-10-24",
          cliente: {
            codigo: 1703,
            nome: "CLIENTE 1703",
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          itens: 163,
          valor: 10905,
          ultimaCompra: "2026-11-22",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          situacao: {
            codigo: "C",
            rotulo: "cotação",
          },
          numero: "EX922665",
          data: "2026-10-25",
          cliente: {
            codigo: 550,
            nome: "CLIENTE 0550",
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          itens: 102,
          valor: 10668,
          ultimaCompra: "2026-07-10",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "31 3145-2665",
            whatsapp: null,
          },
        },
      ],
    },
    fieis: {
      numero: "2",
      titulo: "Cobrar os fiéis — compraram em 4 ou mais dos últimos 6 meses e nada em novembro",
      nota: [
        {
          texto:
            "30 clientes, média somada de R$ 889.000 por mês. Nos últimos 8 meses, 52% dos fiéis que chegavam ao dia 24 sem comprar acabavam comprando até o fim do mês.",
        },
      ],
      recorte: null,
      linhas: [
        {
          cliente: {
            codigo: 1382,
            nome: "CLIENTE 1382",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 110000,
          ultimaCompra: "2026-10-01",
          diasParado: 25,
          industriasHabituais: ["IND-01"],
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "3131502850",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 741,
            nome: "CLIENTE 0741",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 81481,
          ultimaCompra: "2026-10-04",
          diasParado: 26,
          industriasHabituais: ["IND-02", "IND-04"],
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 566,
            nome: "CLIENTE 0566",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 64705,
          ultimaCompra: "2026-10-07",
          diasParado: 27,
          industriasHabituais: ["IND-03"],
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "31 3152-2924",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1721,
            nome: "CLIENTE 1721",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 53658,
          ultimaCompra: "2026-10-10",
          diasParado: 28,
          industriasHabituais: ["IND-04", "IND-01"],
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: null,
            whatsapp: "31929611530",
          },
        },
        {
          cliente: {
            codigo: 1364,
            nome: "CLIENTE 1364",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 45833,
          ultimaCompra: "2026-10-13",
          diasParado: 29,
          industriasHabituais: ["IND-01"],
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "(35) 3154-2998",
            whatsapp: "35 91540-2998",
          },
        },
        {
          cliente: {
            codigo: 1015,
            nome: "CLIENTE 1015",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 40000,
          ultimaCompra: "2026-10-16",
          diasParado: 30,
          industriasHabituais: ["IND-02", "IND-03"],
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1748,
            nome: "CLIENTE 1748",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 35483,
          ultimaCompra: "2026-10-19",
          diasParado: 31,
          industriasHabituais: ["IND-03"],
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(31) 3156-3072",
            whatsapp: "(31) 93072-1560",
          },
        },
        {
          cliente: {
            codigo: 196,
            nome: "CLIENTE 0196",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 31884,
          ultimaCompra: "2026-10-22",
          diasParado: 32,
          industriasHabituais: ["IND-04", "IND-05"],
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "3131573109",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 42,
            nome: "CLIENTE 0042",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 28947,
          ultimaCompra: "2026-10-25",
          diasParado: 33,
          industriasHabituais: ["IND-01"],
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 728,
            nome: "CLIENTE 0728",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 26506,
          ultimaCompra: "2026-10-28",
          diasParado: 34,
          industriasHabituais: ["IND-02", "IND-02"],
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "31 3159-3183",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 623,
            nome: "CLIENTE 0623",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 24444,
          ultimaCompra: "2026-10-01",
          diasParado: 35,
          industriasHabituais: ["IND-03"],
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: null,
            whatsapp: "31932201600",
          },
        },
        {
          cliente: {
            codigo: 1074,
            nome: "CLIENTE 1074",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 22680,
          ultimaCompra: "2026-10-04",
          diasParado: 36,
          industriasHabituais: ["IND-04", "IND-04"],
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "(35) 3161-3257",
            whatsapp: "35 91610-3257",
          },
        },
        {
          cliente: {
            codigo: 854,
            nome: "CLIENTE 0854",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 21153,
          ultimaCompra: "2026-10-07",
          diasParado: 37,
          industriasHabituais: ["IND-01"],
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 738,
            nome: "CLIENTE 0738",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 19819,
          ultimaCompra: "2026-10-10",
          diasParado: 38,
          industriasHabituais: ["IND-02", "IND-01"],
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "(31) 3163-3331",
            whatsapp: "(31) 93331-1630",
          },
        },
        {
          cliente: {
            codigo: 1124,
            nome: "CLIENTE 1124",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 18644,
          ultimaCompra: "2026-10-13",
          diasParado: 39,
          industriasHabituais: ["IND-03"],
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "3131643368",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 806,
            nome: "CLIENTE 0806",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 17600,
          ultimaCompra: "2026-10-16",
          diasParado: 40,
          industriasHabituais: ["IND-04", "IND-03"],
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 147,
            nome: "CLIENTE 0147",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 16666,
          ultimaCompra: "2026-10-19",
          diasParado: 41,
          industriasHabituais: ["IND-01"],
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "31 3166-3442",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1646,
            nome: "CLIENTE 1646",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 15827,
          ultimaCompra: "2026-10-22",
          diasParado: 42,
          industriasHabituais: ["IND-02", "IND-05"],
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: null,
            whatsapp: "31934791670",
          },
        },
        {
          cliente: {
            codigo: 263,
            nome: "CLIENTE 0263",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 15068,
          ultimaCompra: "2026-10-25",
          diasParado: 43,
          industriasHabituais: ["IND-03"],
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(35) 3168-3516",
            whatsapp: "35 91680-3516",
          },
        },
        {
          cliente: {
            codigo: 1820,
            nome: "CLIENTE 1820",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 14379,
          ultimaCompra: "2026-10-28",
          diasParado: 44,
          industriasHabituais: ["IND-04", "IND-02"],
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 125,
            nome: "CLIENTE 0125",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 13750,
          ultimaCompra: "2026-10-01",
          diasParado: 45,
          industriasHabituais: ["IND-01"],
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "(31) 3170-3590",
            whatsapp: "(31) 93590-1700",
          },
        },
        {
          cliente: {
            codigo: 1746,
            nome: "CLIENTE 1746",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 13173,
          ultimaCompra: "2026-10-04",
          diasParado: 46,
          industriasHabituais: ["IND-02", "IND-04"],
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "3131713627",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 325,
            nome: "CLIENTE 0325",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 12643,
          ultimaCompra: "2026-10-07",
          diasParado: 47,
          industriasHabituais: ["IND-03"],
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1616,
            nome: "CLIENTE 1616",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 12154,
          ultimaCompra: "2026-10-10",
          diasParado: 48,
          industriasHabituais: ["IND-04", "IND-01"],
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "31 3173-3701",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 682,
            nome: "CLIENTE 0682",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 11702,
          ultimaCompra: "2026-10-13",
          diasParado: 49,
          industriasHabituais: ["IND-01"],
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: null,
            whatsapp: "31937381740",
          },
        },
        {
          cliente: {
            codigo: 163,
            nome: "CLIENTE 0163",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 11282,
          ultimaCompra: "2026-10-16",
          diasParado: 50,
          industriasHabituais: ["IND-02", "IND-03"],
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "(35) 3175-3775",
            whatsapp: "35 91750-3775",
          },
        },
        {
          cliente: {
            codigo: 252,
            nome: "CLIENTE 0252",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 10891,
          ultimaCompra: "2026-10-19",
          diasParado: 51,
          industriasHabituais: ["IND-03"],
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1104,
            nome: "CLIENTE 1104",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 10526,
          ultimaCompra: "2026-10-22",
          diasParado: 52,
          industriasHabituais: ["IND-04", "IND-05"],
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "(31) 3177-3849",
            whatsapp: "(31) 93849-1770",
          },
        },
        {
          cliente: {
            codigo: 1426,
            nome: "CLIENTE 1426",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 10185,
          ultimaCompra: "2026-10-25",
          diasParado: 53,
          industriasHabituais: ["IND-01"],
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "3131783886",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1831,
            nome: "CLIENTE 1831",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 9865,
          ultimaCompra: "2026-10-28",
          diasParado: 54,
          industriasHabituais: ["IND-02", "IND-02"],
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
      ],
    },
    faltou: {
      numero: "2b",
      titulo:
        "A indústria de sempre que faltou — cliente × indústria comprado em 4+ dos últimos 6 meses e não em novembro",
      nota: [
        {
          texto:
            "40 pares, média somada R$ 2.150.000/mês. Pega o cliente que comprou outras marcas em novembro mas deixou de comprar a de sempre. ",
        },
        {
          texto: "Nos últimos 8 meses, 51% desses pares compravam depois do dia 24.",
          forte: true,
        },
      ],
      recorte: null,
      porRede: [
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 01",
            cliente: null,
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          lojas: 9,
          mediaMensal: 570000,
          ultimaCompra: "2026-10-01",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 02",
            cliente: null,
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          lojas: 9,
          mediaMensal: 356250,
          ultimaCompra: "2026-10-02",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
        },
        {
          grupo: {
            tipo: "cliente",
            nome: "CLIENTE 0146",
            cliente: {
              codigo: 146,
              nome: "CLIENTE 0146",
            },
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          lojas: 1,
          mediaMensal: 259090,
          ultimaCompra: "2026-10-03",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 04",
            cliente: null,
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          lojas: 8,
          mediaMensal: 203571,
          ultimaCompra: "2026-10-04",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 05",
            cliente: null,
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          lojas: 8,
          mediaMensal: 167647,
          ultimaCompra: "2026-10-05",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
        },
        {
          grupo: {
            tipo: "cliente",
            nome: "CLIENTE 0879",
            cliente: {
              codigo: 879,
              nome: "CLIENTE 0879",
            },
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          lojas: 1,
          mediaMensal: 142500,
          ultimaCompra: "2026-10-06",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 07",
            cliente: null,
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          lojas: 7,
          mediaMensal: 123913,
          ultimaCompra: "2026-10-07",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 08",
            cliente: null,
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          lojas: 7,
          mediaMensal: 109615,
          ultimaCompra: "2026-10-08",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
        },
        {
          grupo: {
            tipo: "cliente",
            nome: "CLIENTE 0258",
            cliente: {
              codigo: 258,
              nome: "CLIENTE 0258",
            },
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          lojas: 1,
          mediaMensal: 98275,
          ultimaCompra: "2026-10-09",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 10",
            cliente: null,
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          lojas: 6,
          mediaMensal: 89062,
          ultimaCompra: "2026-10-10",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 11",
            cliente: null,
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          lojas: 6,
          mediaMensal: 81428,
          ultimaCompra: "2026-10-11",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
        },
        {
          grupo: {
            tipo: "cliente",
            nome: "CLIENTE 1050",
            cliente: {
              codigo: 1050,
              nome: "CLIENTE 1050",
            },
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          lojas: 1,
          mediaMensal: 75000,
          ultimaCompra: "2026-10-12",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 13",
            cliente: null,
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          lojas: 5,
          mediaMensal: 69512,
          ultimaCompra: "2026-10-13",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 14",
            cliente: null,
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          lojas: 5,
          mediaMensal: 64772,
          ultimaCompra: "2026-10-14",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
        },
        {
          grupo: {
            tipo: "cliente",
            nome: "CLIENTE 0708",
            cliente: {
              codigo: 708,
              nome: "CLIENTE 0708",
            },
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          lojas: 1,
          mediaMensal: 60638,
          ultimaCompra: "2026-10-15",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 16",
            cliente: null,
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          lojas: 4,
          mediaMensal: 57000,
          ultimaCompra: "2026-10-16",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 17",
            cliente: null,
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          lojas: 4,
          mediaMensal: 53773,
          ultimaCompra: "2026-10-17",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
        },
        {
          grupo: {
            tipo: "cliente",
            nome: "CLIENTE 1160",
            cliente: {
              codigo: 1160,
              nome: "CLIENTE 1160",
            },
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          lojas: 1,
          mediaMensal: 50892,
          ultimaCompra: "2026-10-18",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 19",
            cliente: null,
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          lojas: 3,
          mediaMensal: 48305,
          ultimaCompra: "2026-10-19",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 20",
            cliente: null,
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          lojas: 3,
          mediaMensal: 45967,
          ultimaCompra: "2026-10-20",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
        },
        {
          grupo: {
            tipo: "cliente",
            nome: "CLIENTE 1960",
            cliente: {
              codigo: 1960,
              nome: "CLIENTE 1960",
            },
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          lojas: 1,
          mediaMensal: 43846,
          ultimaCompra: "2026-10-21",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 22",
            cliente: null,
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          lojas: 1,
          mediaMensal: 41911,
          ultimaCompra: "2026-10-22",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
        },
        {
          grupo: {
            tipo: "rede",
            nome: "REDE 23",
            cliente: null,
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          lojas: 1,
          mediaMensal: 40140,
          ultimaCompra: "2026-10-23",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
        },
        {
          grupo: {
            tipo: "cliente",
            nome: "CLIENTE 1541",
            cliente: {
              codigo: 1541,
              nome: "CLIENTE 1541",
            },
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          lojas: 1,
          mediaMensal: 38513,
          ultimaCompra: "2026-10-24",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
        },
      ],
      porLoja: [
        {
          cliente: {
            codigo: 1676,
            nome: "CLIENTE 1676",
          },
          rede: null,
          industria: {
            id: 1,
            nome: "IND-01",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 290000,
          ultimaCompra: "2026-10-01",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "3132205440",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 736,
            nome: "CLIENTE 0736",
          },
          rede: "REDE 02",
          industria: {
            id: 2,
            nome: "IND-02",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 193333,
          ultimaCompra: "2026-10-02",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1220,
            nome: "CLIENTE 1220",
          },
          rede: "REDE 03",
          industria: {
            id: 3,
            nome: "IND-03",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 145000,
          ultimaCompra: "2026-10-03",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "31 3222-5514",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 843,
            nome: "CLIENTE 0843",
          },
          rede: "REDE 04",
          industria: {
            id: 4,
            nome: "IND-04",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 116000,
          ultimaCompra: "2026-10-04",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: null,
            whatsapp: "31955512230",
          },
        },
        {
          cliente: {
            codigo: 901,
            nome: "CLIENTE 0901",
          },
          rede: null,
          industria: {
            id: 5,
            nome: "IND-05",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 96666,
          ultimaCompra: "2026-10-05",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "(35) 3224-5588",
            whatsapp: "35 92240-5588",
          },
        },
        {
          cliente: {
            codigo: 930,
            nome: "CLIENTE 0930",
          },
          rede: "REDE 06",
          industria: {
            id: 1,
            nome: "IND-01",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 82857,
          ultimaCompra: "2026-10-06",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 900,
            nome: "CLIENTE 0900",
          },
          rede: "REDE 07",
          industria: {
            id: 2,
            nome: "IND-02",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 72500,
          ultimaCompra: "2026-10-07",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(31) 3226-5662",
            whatsapp: "(31) 95662-2260",
          },
        },
        {
          cliente: {
            codigo: 606,
            nome: "CLIENTE 0606",
          },
          rede: "REDE 08",
          industria: {
            id: 3,
            nome: "IND-03",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 64444,
          ultimaCompra: "2026-10-08",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "3132275699",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1645,
            nome: "CLIENTE 1645",
          },
          rede: null,
          industria: {
            id: 4,
            nome: "IND-04",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 58000,
          ultimaCompra: "2026-10-09",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1275,
            nome: "CLIENTE 1275",
          },
          rede: "REDE 02",
          industria: {
            id: 5,
            nome: "IND-05",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 52727,
          ultimaCompra: "2026-10-10",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "31 3229-5773",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 204,
            nome: "CLIENTE 0204",
          },
          rede: "REDE 03",
          industria: {
            id: 1,
            nome: "IND-01",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 48333,
          ultimaCompra: "2026-10-11",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: null,
            whatsapp: "31958102300",
          },
        },
        {
          cliente: {
            codigo: 704,
            nome: "CLIENTE 0704",
          },
          rede: "REDE 04",
          industria: {
            id: 2,
            nome: "IND-02",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 44615,
          ultimaCompra: "2026-10-12",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "(35) 3231-5847",
            whatsapp: "35 92310-5847",
          },
        },
        {
          cliente: {
            codigo: 1001,
            nome: "CLIENTE 1001",
          },
          rede: null,
          industria: {
            id: 3,
            nome: "IND-03",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 41428,
          ultimaCompra: "2026-10-13",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 37,
            nome: "CLIENTE 0037",
          },
          rede: "REDE 06",
          industria: {
            id: 4,
            nome: "IND-04",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 38666,
          ultimaCompra: "2026-10-14",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "(31) 3233-5921",
            whatsapp: "(31) 95921-2330",
          },
        },
        {
          cliente: {
            codigo: 141,
            nome: "CLIENTE 0141",
          },
          rede: "REDE 07",
          industria: {
            id: 5,
            nome: "IND-05",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 36250,
          ultimaCompra: "2026-10-15",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "3132345958",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1095,
            nome: "CLIENTE 1095",
          },
          rede: "REDE 08",
          industria: {
            id: 1,
            nome: "IND-01",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 34117,
          ultimaCompra: "2026-10-16",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1421,
            nome: "CLIENTE 1421",
          },
          rede: null,
          industria: {
            id: 2,
            nome: "IND-02",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 32222,
          ultimaCompra: "2026-10-17",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "31 3236-6032",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 796,
            nome: "CLIENTE 0796",
          },
          rede: "REDE 02",
          industria: {
            id: 3,
            nome: "IND-03",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 30526,
          ultimaCompra: "2026-10-18",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: null,
            whatsapp: "31960692370",
          },
        },
        {
          cliente: {
            codigo: 1373,
            nome: "CLIENTE 1373",
          },
          rede: "REDE 03",
          industria: {
            id: 4,
            nome: "IND-04",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 29000,
          ultimaCompra: "2026-10-19",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(35) 3238-6106",
            whatsapp: "35 92380-6106",
          },
        },
        {
          cliente: {
            codigo: 1510,
            nome: "CLIENTE 1510",
          },
          rede: "REDE 04",
          industria: {
            id: 5,
            nome: "IND-05",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 27619,
          ultimaCompra: "2026-10-20",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1296,
            nome: "CLIENTE 1296",
          },
          rede: null,
          industria: {
            id: 1,
            nome: "IND-01",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 26363,
          ultimaCompra: "2026-10-21",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "(31) 3240-6180",
            whatsapp: "(31) 96180-2400",
          },
        },
        {
          cliente: {
            codigo: 1311,
            nome: "CLIENTE 1311",
          },
          rede: "REDE 06",
          industria: {
            id: 2,
            nome: "IND-02",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 25217,
          ultimaCompra: "2026-10-22",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "3132416217",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1496,
            nome: "CLIENTE 1496",
          },
          rede: "REDE 07",
          industria: {
            id: 3,
            nome: "IND-03",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 24166,
          ultimaCompra: "2026-10-23",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 62,
            nome: "CLIENTE 0062",
          },
          rede: "REDE 08",
          industria: {
            id: 4,
            nome: "IND-04",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 23200,
          ultimaCompra: "2026-10-24",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "31 3243-6291",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1873,
            nome: "CLIENTE 1873",
          },
          rede: null,
          industria: {
            id: 5,
            nome: "IND-05",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 22307,
          ultimaCompra: "2026-10-25",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: null,
            whatsapp: "31963282440",
          },
        },
        {
          cliente: {
            codigo: 1580,
            nome: "CLIENTE 1580",
          },
          rede: "REDE 02",
          industria: {
            id: 1,
            nome: "IND-01",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 21481,
          ultimaCompra: "2026-10-26",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "(35) 3245-6365",
            whatsapp: "35 92450-6365",
          },
        },
        {
          cliente: {
            codigo: 227,
            nome: "CLIENTE 0227",
          },
          rede: "REDE 03",
          industria: {
            id: 2,
            nome: "IND-02",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 20714,
          ultimaCompra: "2026-10-27",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 297,
            nome: "CLIENTE 0297",
          },
          rede: "REDE 04",
          industria: {
            id: 3,
            nome: "IND-03",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 20000,
          ultimaCompra: "2026-10-28",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "(31) 3247-6439",
            whatsapp: "(31) 96439-2470",
          },
        },
        {
          cliente: {
            codigo: 1425,
            nome: "CLIENTE 1425",
          },
          rede: null,
          industria: {
            id: 4,
            nome: "IND-04",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 19333,
          ultimaCompra: "2026-10-01",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "3132486476",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1569,
            nome: "CLIENTE 1569",
          },
          rede: "REDE 06",
          industria: {
            id: 5,
            nome: "IND-05",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 18709,
          ultimaCompra: "2026-10-02",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1936,
            nome: "CLIENTE 1936",
          },
          rede: "REDE 07",
          industria: {
            id: 1,
            nome: "IND-01",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 18125,
          ultimaCompra: "2026-10-03",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "31 3250-6550",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1777,
            nome: "CLIENTE 1777",
          },
          rede: "REDE 08",
          industria: {
            id: 2,
            nome: "IND-02",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 17575,
          ultimaCompra: "2026-10-04",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: null,
            whatsapp: "31965872510",
          },
        },
        {
          cliente: {
            codigo: 1397,
            nome: "CLIENTE 1397",
          },
          rede: null,
          industria: {
            id: 3,
            nome: "IND-03",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 17058,
          ultimaCompra: "2026-10-05",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "(35) 3252-6624",
            whatsapp: "35 92520-6624",
          },
        },
        {
          cliente: {
            codigo: 1046,
            nome: "CLIENTE 1046",
          },
          rede: "REDE 02",
          industria: {
            id: 4,
            nome: "IND-04",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 16571,
          ultimaCompra: "2026-10-06",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 828,
            nome: "CLIENTE 0828",
          },
          rede: "REDE 03",
          industria: {
            id: 5,
            nome: "IND-05",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 16111,
          ultimaCompra: "2026-10-07",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "(31) 3254-6698",
            whatsapp: "(31) 96698-2540",
          },
        },
        {
          cliente: {
            codigo: 459,
            nome: "CLIENTE 0459",
          },
          rede: "REDE 04",
          industria: {
            id: 1,
            nome: "IND-01",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 15675,
          ultimaCompra: "2026-10-08",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "3132556735",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 475,
            nome: "CLIENTE 0475",
          },
          rede: null,
          industria: {
            id: 2,
            nome: "IND-02",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 15263,
          ultimaCompra: "2026-10-09",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 290,
            nome: "CLIENTE 0290",
          },
          rede: "REDE 06",
          industria: {
            id: 3,
            nome: "IND-03",
          },
          mesesComCompra: 5,
          mesesOlhados: 6,
          mediaMensal: 14871,
          ultimaCompra: "2026-10-10",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "31 3257-6809",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1909,
            nome: "CLIENTE 1909",
          },
          rede: "REDE 07",
          industria: {
            id: 4,
            nome: "IND-04",
          },
          mesesComCompra: 4,
          mesesOlhados: 6,
          mediaMensal: 14500,
          ultimaCompra: "2026-10-11",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: null,
            whatsapp: "31968462580",
          },
        },
        {
          cliente: {
            codigo: 965,
            nome: "CLIENTE 0965",
          },
          rede: "REDE 08",
          industria: {
            id: 5,
            nome: "IND-05",
          },
          mesesComCompra: 6,
          mesesOlhados: 6,
          mediaMensal: 14146,
          ultimaCompra: "2026-10-12",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "(35) 3259-6883",
            whatsapp: "35 92590-6883",
          },
        },
      ],
    },
    recompra: {
      numero: "3",
      titulo: "Recompra vencida — o ritmo de compra do cliente vence até 30/11",
      nota: [
        {
          texto:
            "Ritmo = mediana dos dias entre as compras do cliente (regra da Carteira em Risco). Valor esperado = compra média do cliente nos últimos 12 meses. Historicamente 60% desses clientes compram até o fim do mês.",
        },
      ],
      recorte: "Mostrando os 40 maiores; a lista inteira está na planilha.",
      linhas: [
        {
          cliente: {
            codigo: 579,
            nome: "CLIENTE 0579",
          },
          ritmoDias: 5,
          ultimaCompra: "2026-11-01",
          deviaComprarEm: "2026-11-10",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 80000,
          industriasPrincipais: ["IND-01", "IND-02"],
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: null,
            whatsapp: "31971052650",
          },
        },
        {
          cliente: {
            codigo: 687,
            nome: "CLIENTE 0687",
          },
          ritmoDias: 12,
          ultimaCompra: "2026-10-02",
          deviaComprarEm: "2026-11-11",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 61538,
          industriasPrincipais: ["IND-02"],
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "(35) 3266-7142",
            whatsapp: "35 92660-7142",
          },
        },
        {
          cliente: {
            codigo: 1506,
            nome: "CLIENTE 1506",
          },
          ritmoDias: 19,
          ultimaCompra: "2026-11-03",
          deviaComprarEm: "2026-11-12",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 50000,
          industriasPrincipais: ["IND-03"],
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1525,
            nome: "CLIENTE 1525",
          },
          ritmoDias: 26,
          ultimaCompra: "2026-10-04",
          deviaComprarEm: "2026-11-13",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 42105,
          industriasPrincipais: ["IND-04"],
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "(31) 3268-7216",
            whatsapp: "(31) 97216-2680",
          },
        },
        {
          cliente: {
            codigo: 658,
            nome: "CLIENTE 0658",
          },
          ritmoDias: 33,
          ultimaCompra: "2026-11-05",
          deviaComprarEm: "2026-11-14",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 36363,
          industriasPrincipais: ["IND-05", "IND-01"],
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "3132697253",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 887,
            nome: "CLIENTE 0887",
          },
          ritmoDias: 40,
          ultimaCompra: "2026-10-06",
          deviaComprarEm: "2026-11-15",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 32000,
          industriasPrincipais: ["IND-01"],
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1757,
            nome: "CLIENTE 1757",
          },
          ritmoDias: 47,
          ultimaCompra: "2026-11-07",
          deviaComprarEm: "2026-11-16",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 28571,
          industriasPrincipais: ["IND-02"],
          vendedor: {
            id: null,
            nome: "Sem dono (sem vendedor)",
          },
          contato: {
            telefone: "31 3271-7327",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 363,
            nome: "CLIENTE 0363",
          },
          ritmoDias: 54,
          ultimaCompra: "2026-10-08",
          deviaComprarEm: "2026-11-17",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 25806,
          industriasPrincipais: ["IND-03"],
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: null,
            whatsapp: "31973642720",
          },
        },
        {
          cliente: {
            codigo: 1159,
            nome: "CLIENTE 1159",
          },
          ritmoDias: 61,
          ultimaCompra: "2026-11-09",
          deviaComprarEm: "2026-11-18",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 23529,
          industriasPrincipais: ["IND-04", "IND-05"],
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "(35) 3273-7401",
            whatsapp: "35 92730-7401",
          },
        },
        {
          cliente: {
            codigo: 651,
            nome: "CLIENTE 0651",
          },
          ritmoDias: 8,
          ultimaCompra: "2026-10-10",
          deviaComprarEm: "2026-11-19",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 21621,
          industriasPrincipais: ["IND-05"],
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 907,
            nome: "CLIENTE 0907",
          },
          ritmoDias: 15,
          ultimaCompra: "2026-11-11",
          deviaComprarEm: "2026-11-20",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 20000,
          industriasPrincipais: ["IND-01"],
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "(31) 3275-7475",
            whatsapp: "(31) 97475-2750",
          },
        },
        {
          cliente: {
            codigo: 1767,
            nome: "CLIENTE 1767",
          },
          ritmoDias: 22,
          ultimaCompra: "2026-10-12",
          deviaComprarEm: "2026-11-21",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 18604,
          industriasPrincipais: ["IND-02"],
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "3132767512",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1064,
            nome: "CLIENTE 1064",
          },
          ritmoDias: 29,
          ultimaCompra: "2026-11-13",
          deviaComprarEm: "2026-11-22",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 17391,
          industriasPrincipais: ["IND-03", "IND-04"],
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 93,
            nome: "CLIENTE 0093",
          },
          ritmoDias: 36,
          ultimaCompra: "2026-10-14",
          deviaComprarEm: "2026-11-23",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 16326,
          industriasPrincipais: ["IND-04"],
          vendedor: {
            id: null,
            nome: "Sem dono (sem vendedor)",
          },
          contato: {
            telefone: "31 3278-7586",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 633,
            nome: "CLIENTE 0633",
          },
          ritmoDias: 43,
          ultimaCompra: "2026-11-15",
          deviaComprarEm: "2026-11-24",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 15384,
          industriasPrincipais: ["IND-05"],
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: null,
            whatsapp: "31976232790",
          },
        },
        {
          cliente: {
            codigo: 1264,
            nome: "CLIENTE 1264",
          },
          ritmoDias: 50,
          ultimaCompra: "2026-10-16",
          deviaComprarEm: "2026-11-25",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 14545,
          industriasPrincipais: ["IND-01"],
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "(35) 3280-7660",
            whatsapp: "35 92800-7660",
          },
        },
        {
          cliente: {
            codigo: 877,
            nome: "CLIENTE 0877",
          },
          ritmoDias: 57,
          ultimaCompra: "2026-11-17",
          deviaComprarEm: "2026-11-26",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 13793,
          industriasPrincipais: ["IND-02", "IND-03"],
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 613,
            nome: "CLIENTE 0613",
          },
          ritmoDias: 64,
          ultimaCompra: "2026-10-18",
          deviaComprarEm: "2026-11-27",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 13114,
          industriasPrincipais: ["IND-03"],
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "(31) 3282-7734",
            whatsapp: "(31) 97734-2820",
          },
        },
        {
          cliente: {
            codigo: 462,
            nome: "CLIENTE 0462",
          },
          ritmoDias: 11,
          ultimaCompra: "2026-11-19",
          deviaComprarEm: "2026-11-28",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 12500,
          industriasPrincipais: ["IND-04"],
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "3132837771",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1699,
            nome: "CLIENTE 1699",
          },
          ritmoDias: 18,
          ultimaCompra: "2026-10-20",
          deviaComprarEm: "2026-11-29",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 11940,
          industriasPrincipais: ["IND-05"],
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 289,
            nome: "CLIENTE 0289",
          },
          ritmoDias: 25,
          ultimaCompra: "2026-11-21",
          deviaComprarEm: "2026-11-10",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 11428,
          industriasPrincipais: ["IND-01", "IND-02"],
          vendedor: {
            id: null,
            nome: "Sem dono (sem vendedor)",
          },
          contato: {
            telefone: "31 3285-7845",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 557,
            nome: "CLIENTE 0557",
          },
          ritmoDias: 32,
          ultimaCompra: "2026-10-22",
          deviaComprarEm: "2026-11-11",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 10958,
          industriasPrincipais: ["IND-02"],
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: null,
            whatsapp: "31978822860",
          },
        },
        {
          cliente: {
            codigo: 1892,
            nome: "CLIENTE 1892",
          },
          ritmoDias: 39,
          ultimaCompra: "2026-11-23",
          deviaComprarEm: "2026-11-12",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 10526,
          industriasPrincipais: ["IND-03"],
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "(35) 3287-7919",
            whatsapp: "35 92870-7919",
          },
        },
        {
          cliente: {
            codigo: 1454,
            nome: "CLIENTE 1454",
          },
          ritmoDias: 46,
          ultimaCompra: "2026-10-24",
          deviaComprarEm: "2026-11-13",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 10126,
          industriasPrincipais: ["IND-04"],
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 43,
            nome: "CLIENTE 0043",
          },
          ritmoDias: 53,
          ultimaCompra: "2026-11-25",
          deviaComprarEm: "2026-11-14",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 9756,
          industriasPrincipais: ["IND-05", "IND-01"],
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "(31) 3289-7993",
            whatsapp: "(31) 97993-2890",
          },
        },
        {
          cliente: {
            codigo: 607,
            nome: "CLIENTE 0607",
          },
          ritmoDias: 60,
          ultimaCompra: "2026-10-26",
          deviaComprarEm: "2026-11-15",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 9411,
          industriasPrincipais: ["IND-01"],
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "3132908030",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 702,
            nome: "CLIENTE 0702",
          },
          ritmoDias: 7,
          ultimaCompra: "2026-11-27",
          deviaComprarEm: "2026-11-16",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 9090,
          industriasPrincipais: ["IND-02"],
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 654,
            nome: "CLIENTE 0654",
          },
          ritmoDias: 14,
          ultimaCompra: "2026-10-01",
          deviaComprarEm: "2026-11-17",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 8791,
          industriasPrincipais: ["IND-03"],
          vendedor: {
            id: null,
            nome: "Sem dono (sem vendedor)",
          },
          contato: {
            telefone: "31 3292-8104",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 51,
            nome: "CLIENTE 0051",
          },
          ritmoDias: 21,
          ultimaCompra: "2026-11-02",
          deviaComprarEm: "2026-11-18",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 8510,
          industriasPrincipais: ["IND-04", "IND-05"],
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: null,
            whatsapp: "31981412930",
          },
        },
        {
          cliente: {
            codigo: 596,
            nome: "CLIENTE 0596",
          },
          ritmoDias: 28,
          ultimaCompra: "2026-10-03",
          deviaComprarEm: "2026-11-19",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 8247,
          industriasPrincipais: ["IND-05"],
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "(35) 3294-8178",
            whatsapp: "35 92940-8178",
          },
        },
        {
          cliente: {
            codigo: 1094,
            nome: "CLIENTE 1094",
          },
          ritmoDias: 35,
          ultimaCompra: "2026-11-04",
          deviaComprarEm: "2026-11-20",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 8000,
          industriasPrincipais: ["IND-01"],
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 565,
            nome: "CLIENTE 0565",
          },
          ritmoDias: 42,
          ultimaCompra: "2026-10-05",
          deviaComprarEm: "2026-11-21",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 7766,
          industriasPrincipais: ["IND-02"],
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "(31) 3296-8252",
            whatsapp: "(31) 98252-2960",
          },
        },
        {
          cliente: {
            codigo: 1041,
            nome: "CLIENTE 1041",
          },
          ritmoDias: 49,
          ultimaCompra: "2026-11-06",
          deviaComprarEm: "2026-11-22",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 7547,
          industriasPrincipais: ["IND-03", "IND-04"],
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "3132978289",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1807,
            nome: "CLIENTE 1807",
          },
          ritmoDias: 56,
          ultimaCompra: "2026-10-07",
          deviaComprarEm: "2026-11-23",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 7339,
          industriasPrincipais: ["IND-04"],
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1323,
            nome: "CLIENTE 1323",
          },
          ritmoDias: 63,
          ultimaCompra: "2026-11-08",
          deviaComprarEm: "2026-11-24",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 7142,
          industriasPrincipais: ["IND-05"],
          vendedor: {
            id: null,
            nome: "Sem dono (sem vendedor)",
          },
          contato: {
            telefone: "31 3299-8363",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 612,
            nome: "CLIENTE 0612",
          },
          ritmoDias: 10,
          ultimaCompra: "2026-10-09",
          deviaComprarEm: "2026-11-25",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 6956,
          industriasPrincipais: ["IND-01"],
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: null,
            whatsapp: "31984003000",
          },
        },
        {
          cliente: {
            codigo: 36,
            nome: "CLIENTE 0036",
          },
          ritmoDias: 17,
          ultimaCompra: "2026-11-10",
          deviaComprarEm: "2026-11-26",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 6779,
          industriasPrincipais: ["IND-02", "IND-03"],
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "(35) 3301-8437",
            whatsapp: "35 93010-8437",
          },
        },
        {
          cliente: {
            codigo: 1336,
            nome: "CLIENTE 1336",
          },
          ritmoDias: 24,
          ultimaCompra: "2026-10-11",
          deviaComprarEm: "2026-11-27",
          situacao: {
            codigo: "atrasada",
            rotulo: "atrasada",
            dica: "parado há 1,5 a 3 vezes o ritmo",
          },
          compraMedia: 6611,
          industriasPrincipais: ["IND-03"],
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          cliente: {
            codigo: 1448,
            nome: "CLIENTE 1448",
          },
          ritmoDias: 31,
          ultimaCompra: "2026-11-12",
          deviaComprarEm: "2026-11-28",
          situacao: {
            codigo: "vence",
            rotulo: "vence até 30/11",
            dica: null,
          },
          compraMedia: 6451,
          industriasPrincipais: ["IND-04"],
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "(31) 3303-8511",
            whatsapp: "(31) 98511-3030",
          },
        },
        {
          cliente: {
            codigo: 862,
            nome: "CLIENTE 0862",
          },
          ritmoDias: 38,
          ultimaCompra: "2026-10-13",
          deviaComprarEm: "2026-11-29",
          situacao: {
            codigo: "venceu",
            rotulo: "vencida",
            dica: "passou da data em que costuma comprar",
          },
          compraMedia: 6299,
          industriasPrincipais: ["IND-05"],
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "3133048548",
            whatsapp: null,
          },
        },
      ],
    },
    abaixoDaMeta: {
      numero: "4",
      titulo:
        "Indústrias abaixo da meta — quem costuma comprar delas na última semana e ainda não comprou",
      nota: [
        {
          texto:
            "Indústria abaixo da meta = projeção do BI menor que a meta. Historicamente 47% desses pares cliente × indústria compram na última semana.",
        },
      ],
      recorte: null,
      industrias: [
        {
          industria: {
            id: 1,
            nome: "IND-01",
          },
          meta: 2800000,
          vendido: 280000,
          projecao: 448000,
          falta: 2520000,
          cotacoesAbertas: 560000,
          clientesDeUltimaSemana: 29,
          emJogo: 979999,
        },
        {
          industria: {
            id: 2,
            nome: "IND-02",
          },
          meta: 970000,
          vendido: 184300,
          projecao: 294880,
          falta: 785700,
          cotacoesAbertas: 194000,
          clientesDeUltimaSemana: 26,
          emJogo: 339500,
        },
        {
          industria: {
            id: 3,
            nome: "IND-03",
          },
          meta: 640000,
          vendido: 179200,
          projecao: 286720,
          falta: 460800,
          cotacoesAbertas: 128000,
          clientesDeUltimaSemana: 23,
          emJogo: 224000,
        },
        {
          industria: {
            id: 4,
            nome: "IND-04",
          },
          meta: 510000,
          vendido: 188700,
          projecao: 301920,
          falta: 321300,
          cotacoesAbertas: 102000,
          clientesDeUltimaSemana: 20,
          emJogo: 178500,
        },
        {
          industria: {
            id: 5,
            nome: "IND-05",
          },
          meta: 330000,
          vendido: 151800,
          projecao: 242880,
          falta: 178200,
          cotacoesAbertas: 66000,
          clientesDeUltimaSemana: 17,
          emJogo: 115499,
        },
        {
          industria: {
            id: 6,
            nome: "IND-06",
          },
          meta: 210000,
          vendido: 115499,
          projecao: 184798,
          falta: 94501,
          cotacoesAbertas: 42000,
          clientesDeUltimaSemana: 14,
          emJogo: 73500,
        },
        {
          industria: {
            id: 7,
            nome: "IND-07",
          },
          meta: 120000,
          vendido: 76800,
          projecao: 122880,
          falta: 43200,
          cotacoesAbertas: 24000,
          clientesDeUltimaSemana: 11,
          emJogo: 42000,
        },
      ],
      clientes: [
        {
          industria: {
            id: 1,
            nome: "IND-01",
          },
          cliente: {
            codigo: 65,
            nome: "CLIENTE 0065",
          },
          vezes: 2,
          mesesOlhados: 6,
          mediaPorVez: 295000,
          ultimaCompraDaIndustria: "2026-09-01",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 2,
            nome: "IND-02",
          },
          cliente: {
            codigo: 347,
            nome: "CLIENTE 0347",
          },
          vezes: 3,
          mesesOlhados: 6,
          mediaPorVez: 196666,
          ultimaCompraDaIndustria: "2026-10-02",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "31 3131-2147",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 3,
            nome: "IND-03",
          },
          cliente: {
            codigo: 29,
            nome: "CLIENTE 0029",
          },
          vezes: 4,
          mesesOlhados: 6,
          mediaPorVez: 147500,
          ultimaCompraDaIndustria: "2026-10-03",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: null,
            whatsapp: "31921841320",
          },
        },
        {
          industria: {
            id: 4,
            nome: "IND-04",
          },
          cliente: {
            codigo: 375,
            nome: "CLIENTE 0375",
          },
          vezes: 5,
          mesesOlhados: 6,
          mediaPorVez: 118000,
          ultimaCompraDaIndustria: "2026-09-04",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "(35) 3133-2221",
            whatsapp: "35 91330-2221",
          },
        },
        {
          industria: {
            id: 5,
            nome: "IND-05",
          },
          cliente: {
            codigo: 1372,
            nome: "CLIENTE 1372",
          },
          vezes: 2,
          mesesOlhados: 6,
          mediaPorVez: 98333,
          ultimaCompraDaIndustria: "2026-10-05",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 6,
            nome: "IND-06",
          },
          cliente: {
            codigo: 918,
            nome: "CLIENTE 0918",
          },
          vezes: 3,
          mesesOlhados: 6,
          mediaPorVez: 84285,
          ultimaCompraDaIndustria: "2026-10-06",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "(31) 3135-2295",
            whatsapp: "(31) 92295-1350",
          },
        },
        {
          industria: {
            id: 7,
            nome: "IND-07",
          },
          cliente: {
            codigo: 1463,
            nome: "CLIENTE 1463",
          },
          vezes: 4,
          mesesOlhados: 6,
          mediaPorVez: 73750,
          ultimaCompraDaIndustria: "2026-09-07",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "3131362332",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 1,
            nome: "IND-01",
          },
          cliente: {
            codigo: 705,
            nome: "CLIENTE 0705",
          },
          vezes: 5,
          mesesOlhados: 6,
          mediaPorVez: 65555,
          ultimaCompraDaIndustria: "2026-10-08",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 2,
            nome: "IND-02",
          },
          cliente: {
            codigo: 945,
            nome: "CLIENTE 0945",
          },
          vezes: 2,
          mesesOlhados: 6,
          mediaPorVez: 59000,
          ultimaCompraDaIndustria: "2026-10-09",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "31 3138-2406",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 3,
            nome: "IND-03",
          },
          cliente: {
            codigo: 725,
            nome: "CLIENTE 0725",
          },
          vezes: 3,
          mesesOlhados: 6,
          mediaPorVez: 53636,
          ultimaCompraDaIndustria: "2026-09-10",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: null,
            whatsapp: "31924431390",
          },
        },
        {
          industria: {
            id: 4,
            nome: "IND-04",
          },
          cliente: {
            codigo: 1322,
            nome: "CLIENTE 1322",
          },
          vezes: 4,
          mesesOlhados: 6,
          mediaPorVez: 49166,
          ultimaCompraDaIndustria: "2026-10-11",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "(35) 3140-2480",
            whatsapp: "35 91400-2480",
          },
        },
        {
          industria: {
            id: 5,
            nome: "IND-05",
          },
          cliente: {
            codigo: 718,
            nome: "CLIENTE 0718",
          },
          vezes: 5,
          mesesOlhados: 6,
          mediaPorVez: 45384,
          ultimaCompraDaIndustria: "2026-10-12",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 6,
            nome: "IND-06",
          },
          cliente: {
            codigo: 235,
            nome: "CLIENTE 0235",
          },
          vezes: 2,
          mesesOlhados: 6,
          mediaPorVez: 42142,
          ultimaCompraDaIndustria: "2026-09-13",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(31) 3142-2554",
            whatsapp: "(31) 92554-1420",
          },
        },
        {
          industria: {
            id: 7,
            nome: "IND-07",
          },
          cliente: {
            codigo: 1940,
            nome: "CLIENTE 1940",
          },
          vezes: 3,
          mesesOlhados: 6,
          mediaPorVez: 39333,
          ultimaCompraDaIndustria: "2026-10-14",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "3131432591",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 1,
            nome: "IND-01",
          },
          cliente: {
            codigo: 1703,
            nome: "CLIENTE 1703",
          },
          vezes: 4,
          mesesOlhados: 6,
          mediaPorVez: 36875,
          ultimaCompraDaIndustria: "2026-10-15",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 2,
            nome: "IND-02",
          },
          cliente: {
            codigo: 550,
            nome: "CLIENTE 0550",
          },
          vezes: 5,
          mesesOlhados: 6,
          mediaPorVez: 34705,
          ultimaCompraDaIndustria: "2026-09-16",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "31 3145-2665",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 3,
            nome: "IND-03",
          },
          cliente: {
            codigo: 1825,
            nome: "CLIENTE 1825",
          },
          vezes: 2,
          mesesOlhados: 6,
          mediaPorVez: 32777,
          ultimaCompraDaIndustria: "2026-10-17",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: null,
            whatsapp: "31927021460",
          },
        },
        {
          industria: {
            id: 4,
            nome: "IND-04",
          },
          cliente: {
            codigo: 938,
            nome: "CLIENTE 0938",
          },
          vezes: 3,
          mesesOlhados: 6,
          mediaPorVez: 31052,
          ultimaCompraDaIndustria: "2026-10-18",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "(35) 3147-2739",
            whatsapp: "35 91470-2739",
          },
        },
        {
          industria: {
            id: 5,
            nome: "IND-05",
          },
          cliente: {
            codigo: 577,
            nome: "CLIENTE 0577",
          },
          vezes: 4,
          mesesOlhados: 6,
          mediaPorVez: 29500,
          ultimaCompraDaIndustria: "2026-09-19",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 6,
            nome: "IND-06",
          },
          cliente: {
            codigo: 996,
            nome: "CLIENTE 0996",
          },
          vezes: 5,
          mesesOlhados: 6,
          mediaPorVez: 28095,
          ultimaCompraDaIndustria: "2026-10-20",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "(31) 3149-2813",
            whatsapp: "(31) 92813-1490",
          },
        },
        {
          industria: {
            id: 7,
            nome: "IND-07",
          },
          cliente: {
            codigo: 1382,
            nome: "CLIENTE 1382",
          },
          vezes: 2,
          mesesOlhados: 6,
          mediaPorVez: 26818,
          ultimaCompraDaIndustria: "2026-10-21",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "3131502850",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 1,
            nome: "IND-01",
          },
          cliente: {
            codigo: 741,
            nome: "CLIENTE 0741",
          },
          vezes: 3,
          mesesOlhados: 6,
          mediaPorVez: 25652,
          ultimaCompraDaIndustria: "2026-09-22",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 2,
            nome: "IND-02",
          },
          cliente: {
            codigo: 566,
            nome: "CLIENTE 0566",
          },
          vezes: 4,
          mesesOlhados: 6,
          mediaPorVez: 24583,
          ultimaCompraDaIndustria: "2026-10-23",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "31 3152-2924",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 3,
            nome: "IND-03",
          },
          cliente: {
            codigo: 1721,
            nome: "CLIENTE 1721",
          },
          vezes: 5,
          mesesOlhados: 6,
          mediaPorVez: 23600,
          ultimaCompraDaIndustria: "2026-10-24",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: null,
            whatsapp: "31929611530",
          },
        },
        {
          industria: {
            id: 4,
            nome: "IND-04",
          },
          cliente: {
            codigo: 1364,
            nome: "CLIENTE 1364",
          },
          vezes: 2,
          mesesOlhados: 6,
          mediaPorVez: 22692,
          ultimaCompraDaIndustria: "2026-09-25",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "(35) 3154-2998",
            whatsapp: "35 91540-2998",
          },
        },
        {
          industria: {
            id: 5,
            nome: "IND-05",
          },
          cliente: {
            codigo: 1015,
            nome: "CLIENTE 1015",
          },
          vezes: 3,
          mesesOlhados: 6,
          mediaPorVez: 21851,
          ultimaCompraDaIndustria: "2026-10-26",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 6,
            nome: "IND-06",
          },
          cliente: {
            codigo: 1748,
            nome: "CLIENTE 1748",
          },
          vezes: 4,
          mesesOlhados: 6,
          mediaPorVez: 21071,
          ultimaCompraDaIndustria: "2026-10-27",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "(31) 3156-3072",
            whatsapp: "(31) 93072-1560",
          },
        },
        {
          industria: {
            id: 7,
            nome: "IND-07",
          },
          cliente: {
            codigo: 196,
            nome: "CLIENTE 0196",
          },
          vezes: 5,
          mesesOlhados: 6,
          mediaPorVez: 20344,
          ultimaCompraDaIndustria: "2026-09-28",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "3131573109",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 1,
            nome: "IND-01",
          },
          cliente: {
            codigo: 42,
            nome: "CLIENTE 0042",
          },
          vezes: 2,
          mesesOlhados: 6,
          mediaPorVez: 19666,
          ultimaCompraDaIndustria: "2026-10-01",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 2,
            nome: "IND-02",
          },
          cliente: {
            codigo: 728,
            nome: "CLIENTE 0728",
          },
          vezes: 3,
          mesesOlhados: 6,
          mediaPorVez: 19032,
          ultimaCompraDaIndustria: "2026-10-02",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "31 3159-3183",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 3,
            nome: "IND-03",
          },
          cliente: {
            codigo: 623,
            nome: "CLIENTE 0623",
          },
          vezes: 4,
          mesesOlhados: 6,
          mediaPorVez: 18437,
          ultimaCompraDaIndustria: "2026-09-03",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: null,
            whatsapp: "31932201600",
          },
        },
        {
          industria: {
            id: 4,
            nome: "IND-04",
          },
          cliente: {
            codigo: 1074,
            nome: "CLIENTE 1074",
          },
          vezes: 5,
          mesesOlhados: 6,
          mediaPorVez: 17878,
          ultimaCompraDaIndustria: "2026-10-04",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: "(35) 3161-3257",
            whatsapp: "35 91610-3257",
          },
        },
        {
          industria: {
            id: 5,
            nome: "IND-05",
          },
          cliente: {
            codigo: 854,
            nome: "CLIENTE 0854",
          },
          vezes: 2,
          mesesOlhados: 6,
          mediaPorVez: 17352,
          ultimaCompraDaIndustria: "2026-10-05",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 6,
            nome: "IND-06",
          },
          cliente: {
            codigo: 738,
            nome: "CLIENTE 0738",
          },
          vezes: 3,
          mesesOlhados: 6,
          mediaPorVez: 16857,
          ultimaCompraDaIndustria: "2026-09-06",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "(31) 3163-3331",
            whatsapp: "(31) 93331-1630",
          },
        },
        {
          industria: {
            id: 7,
            nome: "IND-07",
          },
          cliente: {
            codigo: 1124,
            nome: "CLIENTE 1124",
          },
          vezes: 4,
          mesesOlhados: 6,
          mediaPorVez: 16388,
          ultimaCompraDaIndustria: "2026-10-07",
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          contato: {
            telefone: "3131643368",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 1,
            nome: "IND-01",
          },
          cliente: {
            codigo: 806,
            nome: "CLIENTE 0806",
          },
          vezes: 5,
          mesesOlhados: 6,
          mediaPorVez: 15945,
          ultimaCompraDaIndustria: "2026-10-08",
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          contato: {
            telefone: "-",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 2,
            nome: "IND-02",
          },
          cliente: {
            codigo: 147,
            nome: "CLIENTE 0147",
          },
          vezes: 2,
          mesesOlhados: 6,
          mediaPorVez: 15526,
          ultimaCompraDaIndustria: "2026-09-09",
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          contato: {
            telefone: "31 3166-3442",
            whatsapp: null,
          },
        },
        {
          industria: {
            id: 3,
            nome: "IND-03",
          },
          cliente: {
            codigo: 1646,
            nome: "CLIENTE 1646",
          },
          vezes: 3,
          mesesOlhados: 6,
          mediaPorVez: 15128,
          ultimaCompraDaIndustria: "2026-10-10",
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          contato: {
            telefone: null,
            whatsapp: "31934791670",
          },
        },
        {
          industria: {
            id: 4,
            nome: "IND-04",
          },
          cliente: {
            codigo: 263,
            nome: "CLIENTE 0263",
          },
          vezes: 4,
          mesesOlhados: 6,
          mediaPorVez: 14750,
          ultimaCompraDaIndustria: "2026-10-11",
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          contato: {
            telefone: "(35) 3168-3516",
            whatsapp: "35 91680-3516",
          },
        },
        {
          industria: {
            id: 5,
            nome: "IND-05",
          },
          cliente: {
            codigo: 1820,
            nome: "CLIENTE 1820",
          },
          vezes: 5,
          mesesOlhados: 6,
          mediaPorVez: 14390,
          ultimaCompraDaIndustria: "2026-09-12",
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          contato: {
            telefone: "",
            whatsapp: null,
          },
        },
      ],
    },
    ampliar: {
      numero: "5",
      titulo: "Ampliar — o que oferecer a mais aos 20 clientes mais prováveis",
      nota: [
        {
          texto:
            "Mesma regra do «Expandir mix» da tela de pedido: produtos da indústria que o cliente nunca comprou, que outros clientes ativos da mesma carteira compram, com preço ativo na tabela.",
        },
      ],
      recorte: null,
      linhas: [
        {
          cliente: {
            codigo: 1007,
            nome: "CLIENTE 1007",
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          produtos: [
            {
              codigo: "01X100",
              nome: null,
              clientes: 13,
              deClientes: 13,
              selo: "popular",
            },
          ],
        },
        {
          cliente: {
            codigo: 1899,
            nome: "CLIENTE 1899",
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          produtos: [
            {
              codigo: "02X107",
              nome: null,
              clientes: 17,
              deClientes: 18,
              selo: "popular",
            },
            {
              codigo: "02X108",
              nome: null,
              clientes: 14,
              deClientes: 18,
              selo: "em_alta",
            },
            {
              codigo: "02X109",
              nome: null,
              clientes: 11,
              deClientes: 18,
              selo: null,
            },
            {
              codigo: "02X110",
              nome: null,
              clientes: 8,
              deClientes: 18,
              selo: "popular",
            },
          ],
        },
        {
          cliente: {
            codigo: 214,
            nome: "CLIENTE 0214",
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          produtos: [
            {
              codigo: "03X114",
              nome: null,
              clientes: 21,
              deClientes: 23,
              selo: "popular",
            },
            {
              codigo: "03X115",
              nome: null,
              clientes: 18,
              deClientes: 23,
              selo: "em_alta",
            },
          ],
        },
        {
          cliente: {
            codigo: 1201,
            nome: "CLIENTE 1201",
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          produtos: [
            {
              codigo: "04X121",
              nome: null,
              clientes: 25,
              deClientes: 28,
              selo: "popular",
            },
            {
              codigo: "04X122",
              nome: null,
              clientes: 22,
              deClientes: 28,
              selo: "em_alta",
            },
            {
              codigo: "04X123",
              nome: null,
              clientes: 19,
              deClientes: 28,
              selo: null,
            },
            {
              codigo: "04X124",
              nome: null,
              clientes: 16,
              deClientes: 28,
              selo: "popular",
            },
            {
              codigo: "04X125",
              nome: null,
              clientes: 13,
              deClientes: 28,
              selo: null,
            },
          ],
        },
        {
          cliente: {
            codigo: 1147,
            nome: "CLIENTE 1147",
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          produtos: [
            {
              codigo: "05X128",
              nome: null,
              clientes: 33,
              deClientes: 33,
              selo: "popular",
            },
            {
              codigo: "05X129",
              nome: null,
              clientes: 30,
              deClientes: 33,
              selo: "em_alta",
            },
            {
              codigo: "05X130",
              nome: null,
              clientes: 27,
              deClientes: 33,
              selo: null,
            },
          ],
        },
        {
          cliente: {
            codigo: 1312,
            nome: "CLIENTE 1312",
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          produtos: [
            {
              codigo: "01X135",
              nome: null,
              clientes: 37,
              deClientes: 38,
              selo: "popular",
            },
          ],
        },
        {
          cliente: {
            codigo: 866,
            nome: "CLIENTE 0866",
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          produtos: [
            {
              codigo: "02X142",
              nome: null,
              clientes: 11,
              deClientes: 13,
              selo: "popular",
            },
            {
              codigo: "02X143",
              nome: null,
              clientes: 8,
              deClientes: 13,
              selo: "em_alta",
            },
            {
              codigo: "02X144",
              nome: null,
              clientes: 5,
              deClientes: 13,
              selo: null,
            },
            {
              codigo: "02X145",
              nome: null,
              clientes: 2,
              deClientes: 13,
              selo: "popular",
            },
          ],
        },
        {
          cliente: {
            codigo: 1717,
            nome: "CLIENTE 1717",
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          produtos: [
            {
              codigo: "03X149",
              nome: null,
              clientes: 15,
              deClientes: 18,
              selo: "popular",
            },
            {
              codigo: "03X150",
              nome: null,
              clientes: 12,
              deClientes: 18,
              selo: "em_alta",
            },
          ],
        },
        {
          cliente: {
            codigo: 400,
            nome: "CLIENTE 0400",
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          produtos: [
            {
              codigo: "04X156",
              nome: null,
              clientes: 23,
              deClientes: 23,
              selo: "popular",
            },
            {
              codigo: "04X157",
              nome: null,
              clientes: 20,
              deClientes: 23,
              selo: "em_alta",
            },
            {
              codigo: "04X158",
              nome: null,
              clientes: 17,
              deClientes: 23,
              selo: null,
            },
            {
              codigo: "04X159",
              nome: null,
              clientes: 14,
              deClientes: 23,
              selo: "popular",
            },
            {
              codigo: "04X160",
              nome: null,
              clientes: 11,
              deClientes: 23,
              selo: null,
            },
          ],
        },
        {
          cliente: {
            codigo: 817,
            nome: "CLIENTE 0817",
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          produtos: [
            {
              codigo: "05X163",
              nome: null,
              clientes: 27,
              deClientes: 28,
              selo: "popular",
            },
            {
              codigo: "05X164",
              nome: null,
              clientes: 24,
              deClientes: 28,
              selo: "em_alta",
            },
            {
              codigo: "05X165",
              nome: null,
              clientes: 21,
              deClientes: 28,
              selo: null,
            },
          ],
        },
        {
          cliente: {
            codigo: 1735,
            nome: "CLIENTE 1735",
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          produtos: [
            {
              codigo: "01X170",
              nome: null,
              clientes: 31,
              deClientes: 33,
              selo: "popular",
            },
          ],
        },
        {
          cliente: {
            codigo: 1920,
            nome: "CLIENTE 1920",
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          produtos: [
            {
              codigo: "02X177",
              nome: null,
              clientes: 35,
              deClientes: 38,
              selo: "popular",
            },
            {
              codigo: "02X178",
              nome: null,
              clientes: 32,
              deClientes: 38,
              selo: "em_alta",
            },
            {
              codigo: "02X179",
              nome: null,
              clientes: 29,
              deClientes: 38,
              selo: null,
            },
            {
              codigo: "02X180",
              nome: null,
              clientes: 26,
              deClientes: 38,
              selo: "popular",
            },
          ],
        },
        {
          cliente: {
            codigo: 417,
            nome: "CLIENTE 0417",
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          produtos: [
            {
              codigo: "03X184",
              nome: null,
              clientes: 13,
              deClientes: 13,
              selo: "popular",
            },
            {
              codigo: "03X185",
              nome: null,
              clientes: 10,
              deClientes: 13,
              selo: "em_alta",
            },
          ],
        },
        {
          cliente: {
            codigo: 716,
            nome: "CLIENTE 0716",
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          produtos: [
            {
              codigo: "04X191",
              nome: null,
              clientes: 17,
              deClientes: 18,
              selo: "popular",
            },
            {
              codigo: "04X192",
              nome: null,
              clientes: 14,
              deClientes: 18,
              selo: "em_alta",
            },
            {
              codigo: "04X193",
              nome: null,
              clientes: 11,
              deClientes: 18,
              selo: null,
            },
            {
              codigo: "04X194",
              nome: null,
              clientes: 8,
              deClientes: 18,
              selo: "popular",
            },
            {
              codigo: "04X195",
              nome: null,
              clientes: 5,
              deClientes: 18,
              selo: null,
            },
          ],
        },
        {
          cliente: {
            codigo: 384,
            nome: "CLIENTE 0384",
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          vendedor: {
            id: 12,
            nome: "VENDEDOR C",
          },
          produtos: [
            {
              codigo: "05X198",
              nome: null,
              clientes: 21,
              deClientes: 23,
              selo: "popular",
            },
            {
              codigo: "05X199",
              nome: null,
              clientes: 18,
              deClientes: 23,
              selo: "em_alta",
            },
            {
              codigo: "05X200",
              nome: null,
              clientes: 15,
              deClientes: 23,
              selo: null,
            },
          ],
        },
        {
          cliente: {
            codigo: 618,
            nome: "CLIENTE 0618",
          },
          industria: {
            id: 1,
            nome: "IND-01",
          },
          vendedor: {
            id: 13,
            nome: "VENDEDOR D",
          },
          produtos: [
            {
              codigo: "01X205",
              nome: null,
              clientes: 25,
              deClientes: 28,
              selo: "popular",
            },
          ],
        },
        {
          cliente: {
            codigo: 1047,
            nome: "CLIENTE 1047",
          },
          industria: {
            id: 2,
            nome: "IND-02",
          },
          vendedor: {
            id: 14,
            nome: "VENDEDOR E",
          },
          produtos: [
            {
              codigo: "02X212",
              nome: null,
              clientes: 33,
              deClientes: 33,
              selo: "popular",
            },
            {
              codigo: "02X213",
              nome: null,
              clientes: 30,
              deClientes: 33,
              selo: "em_alta",
            },
            {
              codigo: "02X214",
              nome: null,
              clientes: 27,
              deClientes: 33,
              selo: null,
            },
            {
              codigo: "02X215",
              nome: null,
              clientes: 24,
              deClientes: 33,
              selo: "popular",
            },
          ],
        },
        {
          cliente: {
            codigo: 1130,
            nome: "CLIENTE 1130",
          },
          industria: {
            id: 3,
            nome: "IND-03",
          },
          vendedor: {
            id: 15,
            nome: "VENDEDOR F",
          },
          produtos: [
            {
              codigo: "03X219",
              nome: null,
              clientes: 37,
              deClientes: 38,
              selo: "popular",
            },
            {
              codigo: "03X220",
              nome: null,
              clientes: 34,
              deClientes: 38,
              selo: "em_alta",
            },
          ],
        },
        {
          cliente: {
            codigo: 403,
            nome: "CLIENTE 0403",
          },
          industria: {
            id: 4,
            nome: "IND-04",
          },
          vendedor: {
            id: 10,
            nome: "VENDEDOR A",
          },
          produtos: [
            {
              codigo: "04X226",
              nome: null,
              clientes: 11,
              deClientes: 13,
              selo: "popular",
            },
            {
              codigo: "04X227",
              nome: null,
              clientes: 8,
              deClientes: 13,
              selo: "em_alta",
            },
            {
              codigo: "04X228",
              nome: null,
              clientes: 5,
              deClientes: 13,
              selo: null,
            },
            {
              codigo: "04X229",
              nome: null,
              clientes: 2,
              deClientes: 13,
              selo: "popular",
            },
            {
              codigo: "04X230",
              nome: null,
              clientes: 2,
              deClientes: 13,
              selo: null,
            },
          ],
        },
        {
          cliente: {
            codigo: 1260,
            nome: "CLIENTE 1260",
          },
          industria: {
            id: 5,
            nome: "IND-05",
          },
          vendedor: {
            id: 11,
            nome: "VENDEDOR B",
          },
          produtos: [
            {
              codigo: "05X233",
              nome: null,
              clientes: 15,
              deClientes: 18,
              selo: "popular",
            },
            {
              codigo: "05X234",
              nome: null,
              clientes: 12,
              deClientes: 18,
              selo: "em_alta",
            },
            {
              codigo: "05X235",
              nome: null,
              clientes: 9,
              deClientes: 18,
              selo: null,
            },
          ],
        },
      ],
    },
  },
  acoesPorVendedor: {
    nota: [
      {
        texto:
          "Ordem = valor esperado (o dinheiro em jogo vezes a chance medida); cotação confirmada vem pelo valor cheio.",
      },
    ],
    blocos: [
      {
        vendedor: {
          id: 10,
          nome: "VENDEDOR A",
        },
        emJogo: 4339992,
        clientes: 46,
        resumo:
          "Novembro até 24/11: R$ 750.000 (-20% sobre outubro no mesmo ponto) · cotações vivas: R$ 640.000 · esperado numa semana comum: R$ 850.000",
        acoes: [
          {
            ordem: 1,
            cliente: {
              codigo: 612,
              nome: "CLIENTE 0612",
            },
            motivos: [
              {
                id: "converter",
                rotulo: "Converter",
              },
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
              {
                id: "recompra",
                rotulo: "Recompra",
              },
            ],
            oferecer: [
              "Cotação nº EX922000 IND-01 de 20/11/2026 — 40 itens (R$ 90.000)",
              "IND-01: comprou em 6 dos últimos 6 meses (média R$ 70.000/mês) e não comprou em novembro",
              "Compra a cada 9 dias; última 10/10/2026 (vencida)",
              "Ampliar IND-01: 01X300 (20 de 39), 01X310 (17 de 39)",
            ],
            emJogo: 470000,
            contato: {
              telefone: null,
              whatsapp: "31984003000",
            },
          },
          {
            ordem: 2,
            cliente: {
              codigo: 36,
              nome: "CLIENTE 0036",
            },
            motivos: [
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "Comprou em 5 dos últimos 6 meses e nada em novembro; habituais: IND-02",
              "Ampliar IND-02: 02X301 (19 de 39), 02X311 (16 de 39)",
            ],
            emJogo: 247368,
            contato: {
              telefone: "(35) 3301-8437",
              whatsapp: "35 93010-8437",
            },
          },
          {
            ordem: 3,
            cliente: {
              codigo: 1336,
              nome: "CLIENTE 1336",
            },
            motivos: [
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
            ],
            oferecer: [
              "IND-03: comprou em 6 dos últimos 6 meses (média R$ 60.000/mês) e não comprou em novembro",
              "IND-03: comprou na última semana do mês em 4 dos últimos 6 meses e não comprou IND-03 em novembro",
              "Ampliar IND-03: 03X302 (18 de 39), 03X312 (15 de 39)",
            ],
            emJogo: 167857,
            contato: {
              telefone: "",
              whatsapp: null,
            },
          },
          {
            ordem: 4,
            cliente: {
              codigo: 1448,
              nome: "CLIENTE 1448",
            },
            motivos: [
              {
                id: "recompra",
                rotulo: "Recompra",
              },
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "Compra a cada 18 dias; última 13/10/2026 (vencida)",
              "Comprou em 5 dos últimos 6 meses e nada em novembro; habituais: IND-04",
              "Ampliar IND-04: 04X303 (17 de 39), 04X313 (14 de 39)",
            ],
            emJogo: 127027,
            contato: {
              telefone: "(31) 3303-8511",
              whatsapp: "(31) 98511-3030",
            },
          },
          {
            ordem: 5,
            cliente: {
              codigo: 862,
              nome: "CLIENTE 0862",
            },
            motivos: [
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "IND-05: comprou na última semana do mês em 3 dos últimos 6 meses e não comprou IND-05 em novembro",
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-05",
              "Ampliar IND-05: 05X304 (16 de 39), 05X314 (13 de 39)",
            ],
            emJogo: 102173,
            contato: {
              telefone: "3133048548",
              whatsapp: null,
            },
          },
          {
            ordem: 6,
            cliente: {
              codigo: 1839,
              nome: "CLIENTE 1839",
            },
            motivos: [
              {
                id: "converter",
                rotulo: "Converter",
              },
            ],
            oferecer: [
              "Cotação nº EX922065 IND-01 de 15/11/2026 — 85 itens (R$ 55.000)",
              "Ampliar IND-01: 01X305 (15 de 39), 01X315 (12 de 39)",
            ],
            emJogo: 85454,
            contato: {
              telefone: "-",
              whatsapp: null,
            },
          },
          {
            ordem: 7,
            cliente: {
              codigo: 1414,
              nome: "CLIENTE 1414",
            },
            motivos: [
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
              {
                id: "recompra",
                rotulo: "Recompra",
              },
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
            ],
            oferecer: [
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-02",
              "Compra a cada 27 dias; última 16/10/2026 (vencida)",
              "IND-02: comprou na última semana do mês em 2 dos últimos 6 meses e não comprou IND-02 em novembro",
              "Ampliar IND-02: 02X306 (14 de 39), 02X316 (11 de 39)",
            ],
            emJogo: 73437,
            contato: {
              telefone: "31 3306-8622",
              whatsapp: null,
            },
          },
          {
            ordem: 8,
            cliente: {
              codigo: 891,
              nome: "CLIENTE 0891",
            },
            motivos: [
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
            ],
            oferecer: [
              "IND-03: comprou em 6 dos últimos 6 meses (média R$ 35.000/mês) e não comprou em novembro",
              "Ampliar IND-03: 03X307 (13 de 39), 03X317 (10 de 39)",
            ],
            emJogo: 64383,
            contato: {
              telefone: null,
              whatsapp: "31986593070",
            },
          },
          {
            ordem: 9,
            cliente: {
              codigo: 525,
              nome: "CLIENTE 0525",
            },
            motivos: [
              {
                id: "recompra",
                rotulo: "Recompra",
              },
              {
                id: "converter",
                rotulo: "Converter",
              },
            ],
            oferecer: [
              "Compra a cada 33 dias; última 18/10/2026 (vencida)",
              "Cotação nº EX922104 IND-04 de 12/11/2026 — 112 itens (R$ 34.000)",
              "Ampliar IND-04: 04X308 (12 de 39), 04X318 (9 de 39)",
            ],
            emJogo: 57317,
            contato: {
              telefone: "(35) 3308-8696",
              whatsapp: "35 93080-8696",
            },
          },
          {
            ordem: 10,
            cliente: {
              codigo: 680,
              nome: "CLIENTE 0680",
            },
            motivos: [
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
            ],
            oferecer: [
              "IND-05: comprou na última semana do mês em 2 dos últimos 6 meses e não comprou IND-05 em novembro",
              "IND-05: comprou em 6 dos últimos 6 meses (média R$ 25.000/mês) e não comprou em novembro",
              "Ampliar IND-05: 05X309 (11 de 39), 05X319 (8 de 39)",
            ],
            emJogo: 51648,
            contato: {
              telefone: "",
              whatsapp: null,
            },
          },
        ],
      },
      {
        vendedor: {
          id: 11,
          nome: "VENDEDOR B",
        },
        emJogo: 3164463,
        clientes: 40,
        resumo:
          "Novembro até 24/11: R$ 660.000 (-17% sobre outubro no mesmo ponto) · cotações vivas: R$ 560.000 · esperado numa semana comum: R$ 740.000",
        acoes: [
          {
            ordem: 1,
            cliente: {
              codigo: 1448,
              nome: "CLIENTE 1448",
            },
            motivos: [
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
              {
                id: "recompra",
                rotulo: "Recompra",
              },
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
            ],
            oferecer: [
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-02",
              "Compra a cada 9 dias; última 10/10/2026 (vencida)",
              "IND-02: comprou na última semana do mês em 2 dos últimos 6 meses e não comprou IND-02 em novembro",
              "Ampliar IND-02: 02X300 (20 de 39), 02X310 (17 de 39)",
            ],
            emJogo: 261111,
            contato: {
              telefone: "(31) 3303-8511",
              whatsapp: "(31) 98511-3030",
            },
          },
          {
            ordem: 2,
            cliente: {
              codigo: 862,
              nome: "CLIENTE 0862",
            },
            motivos: [
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
            ],
            oferecer: [
              "IND-03: comprou em 6 dos últimos 6 meses (média R$ 65.000/mês) e não comprou em novembro",
              "Ampliar IND-03: 03X301 (19 de 39), 03X311 (16 de 39)",
            ],
            emJogo: 174074,
            contato: {
              telefone: "3133048548",
              whatsapp: null,
            },
          },
          {
            ordem: 3,
            cliente: {
              codigo: 1839,
              nome: "CLIENTE 1839",
            },
            motivos: [
              {
                id: "recompra",
                rotulo: "Recompra",
              },
              {
                id: "converter",
                rotulo: "Converter",
              },
            ],
            oferecer: [
              "Compra a cada 15 dias; última 12/10/2026 (vencida)",
              "Cotação nº EX922026 IND-04 de 18/11/2026 — 58 itens (R$ 76.000)",
              "Ampliar IND-04: 04X302 (18 de 39), 04X312 (15 de 39)",
            ],
            emJogo: 130555,
            contato: {
              telefone: "-",
              whatsapp: null,
            },
          },
          {
            ordem: 4,
            cliente: {
              codigo: 1414,
              nome: "CLIENTE 1414",
            },
            motivos: [
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
            ],
            oferecer: [
              "IND-05: comprou na última semana do mês em 2 dos últimos 6 meses e não comprou IND-05 em novembro",
              "IND-05: comprou em 6 dos últimos 6 meses (média R$ 55.000/mês) e não comprou em novembro",
              "Ampliar IND-05: 05X303 (17 de 39), 05X313 (14 de 39)",
            ],
            emJogo: 104444,
            contato: {
              telefone: "31 3306-8622",
              whatsapp: null,
            },
          },
          {
            ordem: 5,
            cliente: {
              codigo: 891,
              nome: "CLIENTE 0891",
            },
            motivos: [
              {
                id: "converter",
                rotulo: "Converter",
              },
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
            ],
            oferecer: [
              "Cotação nº EX922052 IND-01 de 16/11/2026 — 76 itens (R$ 62.000)",
              "IND-01: comprou em 6 dos últimos 6 meses (média R$ 50.000/mês) e não comprou em novembro",
              "Ampliar IND-01: 01X304 (16 de 39), 01X314 (13 de 39)",
            ],
            emJogo: 87037,
            contato: {
              telefone: null,
              whatsapp: "31986593070",
            },
          },
          {
            ordem: 6,
            cliente: {
              codigo: 525,
              nome: "CLIENTE 0525",
            },
            motivos: [
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "Comprou em 5 dos últimos 6 meses e nada em novembro; habituais: IND-02",
              "Ampliar IND-02: 02X305 (15 de 39), 02X315 (12 de 39)",
            ],
            emJogo: 74603,
            contato: {
              telefone: "(35) 3308-8696",
              whatsapp: "35 93080-8696",
            },
          },
          {
            ordem: 7,
            cliente: {
              codigo: 680,
              nome: "CLIENTE 0680",
            },
            motivos: [
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
              {
                id: "converter",
                rotulo: "Converter",
              },
            ],
            oferecer: [
              "IND-03: comprou em 6 dos últimos 6 meses (média R$ 40.000/mês) e não comprou em novembro",
              "IND-03: comprou na última semana do mês em 2 dos últimos 6 meses e não comprou IND-03 em novembro",
              "Cotação nº EX922078 IND-03 de 14/11/2026 — 94 itens (R$ 48.000)",
              "Ampliar IND-03: 03X306 (14 de 39), 03X316 (11 de 39)",
            ],
            emJogo: 65277,
            contato: {
              telefone: "",
              whatsapp: null,
            },
          },
          {
            ordem: 8,
            cliente: {
              codigo: 1212,
              nome: "CLIENTE 1212",
            },
            motivos: [
              {
                id: "recompra",
                rotulo: "Recompra",
              },
            ],
            oferecer: [
              "Compra a cada 30 dias; última 17/10/2026 (vencida)",
              "Ampliar IND-04: 04X307 (13 de 39), 04X317 (10 de 39)",
            ],
            emJogo: 58024,
            contato: {
              telefone: "(31) 3310-8770",
              whatsapp: "(31) 98770-3100",
            },
          },
          {
            ordem: 9,
            cliente: {
              codigo: 771,
              nome: "CLIENTE 0771",
            },
            motivos: [
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "IND-05: comprou na última semana do mês em 4 dos últimos 6 meses e não comprou IND-05 em novembro",
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-05",
              "Ampliar IND-05: 05X308 (12 de 39), 05X318 (9 de 39)",
            ],
            emJogo: 52222,
            contato: {
              telefone: "3133118807",
              whatsapp: null,
            },
          },
          {
            ordem: 10,
            cliente: {
              codigo: 76,
              nome: "CLIENTE 0076",
            },
            motivos: [
              {
                id: "converter",
                rotulo: "Converter",
              },
              {
                id: "recompra",
                rotulo: "Recompra",
              },
            ],
            oferecer: [
              "Cotação nº EX922117 IND-01 de 20/11/2026 — 121 itens (R$ 27.000)",
              "Compra a cada 36 dias; última 19/10/2026 (vencida)",
              "Ampliar IND-01: 01X309 (11 de 39), 01X319 (8 de 39)",
            ],
            emJogo: 47474,
            contato: {
              telefone: "-",
              whatsapp: null,
            },
          },
        ],
      },
      {
        vendedor: {
          id: 12,
          nome: "VENDEDOR C",
        },
        emJogo: 2567988,
        clientes: 34,
        resumo:
          "Novembro até 24/11: R$ 570.000 (-14% sobre outubro no mesmo ponto) · cotações vivas: R$ 480.000 · esperado numa semana comum: R$ 630.000",
        acoes: [
          {
            ordem: 1,
            cliente: {
              codigo: 1414,
              nome: "CLIENTE 1414",
            },
            motivos: [
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
              {
                id: "converter",
                rotulo: "Converter",
              },
            ],
            oferecer: [
              "IND-03: comprou em 6 dos últimos 6 meses (média R$ 70.000/mês) e não comprou em novembro",
              "IND-03: comprou na última semana do mês em 2 dos últimos 6 meses e não comprou IND-03 em novembro",
              "Cotação nº EX922000 IND-03 de 20/11/2026 — 40 itens (R$ 90.000)",
              "Ampliar IND-03: 03X300 (20 de 39), 03X310 (17 de 39)",
            ],
            emJogo: 180769,
            contato: {
              telefone: "31 3306-8622",
              whatsapp: null,
            },
          },
          {
            ordem: 2,
            cliente: {
              codigo: 891,
              nome: "CLIENTE 0891",
            },
            motivos: [
              {
                id: "recompra",
                rotulo: "Recompra",
              },
            ],
            oferecer: [
              "Compra a cada 12 dias; última 11/10/2026 (vencida)",
              "Ampliar IND-04: 04X301 (19 de 39), 04X311 (16 de 39)",
            ],
            emJogo: 134285,
            contato: {
              telefone: null,
              whatsapp: "31986593070",
            },
          },
          {
            ordem: 3,
            cliente: {
              codigo: 525,
              nome: "CLIENTE 0525",
            },
            motivos: [
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "IND-05: comprou na última semana do mês em 4 dos últimos 6 meses e não comprou IND-05 em novembro",
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-05",
              "Ampliar IND-05: 05X302 (18 de 39), 05X312 (15 de 39)",
            ],
            emJogo: 106818,
            contato: {
              telefone: "(35) 3308-8696",
              whatsapp: "35 93080-8696",
            },
          },
          {
            ordem: 4,
            cliente: {
              codigo: 680,
              nome: "CLIENTE 0680",
            },
            motivos: [
              {
                id: "converter",
                rotulo: "Converter",
              },
              {
                id: "recompra",
                rotulo: "Recompra",
              },
            ],
            oferecer: [
              "Cotação nº EX922039 IND-01 de 17/11/2026 — 67 itens (R$ 69.000)",
              "Compra a cada 18 dias; última 13/10/2026 (vencida)",
              "Ampliar IND-01: 01X303 (17 de 39), 01X313 (14 de 39)",
            ],
            emJogo: 88679,
            contato: {
              telefone: "",
              whatsapp: null,
            },
          },
          {
            ordem: 5,
            cliente: {
              codigo: 1212,
              nome: "CLIENTE 1212",
            },
            motivos: [
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
              {
                id: "recompra",
                rotulo: "Recompra",
              },
            ],
            oferecer: [
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-02",
              "Compra a cada 21 dias; última 14/10/2026 (vencida)",
              "Ampliar IND-02: 02X304 (16 de 39), 02X314 (13 de 39)",
            ],
            emJogo: 75806,
            contato: {
              telefone: "(31) 3310-8770",
              whatsapp: "(31) 98770-3100",
            },
          },
          {
            ordem: 6,
            cliente: {
              codigo: 771,
              nome: "CLIENTE 0771",
            },
            motivos: [
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
            ],
            oferecer: [
              "IND-03: comprou em 6 dos últimos 6 meses (média R$ 45.000/mês) e não comprou em novembro",
              "Ampliar IND-03: 03X305 (15 de 39), 03X315 (12 de 39)",
            ],
            emJogo: 66197,
            contato: {
              telefone: "3133118807",
              whatsapp: null,
            },
          },
          {
            ordem: 7,
            cliente: {
              codigo: 76,
              nome: "CLIENTE 0076",
            },
            motivos: [
              {
                id: "recompra",
                rotulo: "Recompra",
              },
              {
                id: "converter",
                rotulo: "Converter",
              },
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "Compra a cada 27 dias; última 16/10/2026 (vencida)",
              "Cotação nº EX922078 IND-04 de 14/11/2026 — 94 itens (R$ 48.000)",
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-04",
              "Ampliar IND-04: 04X306 (14 de 39), 04X316 (11 de 39)",
            ],
            emJogo: 58750,
            contato: {
              telefone: "-",
              whatsapp: null,
            },
          },
          {
            ordem: 8,
            cliente: {
              codigo: 245,
              nome: "CLIENTE 0245",
            },
            motivos: [
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
            ],
            oferecer: [
              "IND-05: comprou na última semana do mês em 3 dos últimos 6 meses e não comprou IND-05 em novembro",
              "Ampliar IND-05: 05X307 (13 de 39), 05X317 (10 de 39)",
            ],
            emJogo: 52808,
            contato: {
              telefone: "31 3313-8881",
              whatsapp: null,
            },
          },
          {
            ordem: 9,
            cliente: {
              codigo: 292,
              nome: "CLIENTE 0292",
            },
            motivos: [
              {
                id: "converter",
                rotulo: "Converter",
              },
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
            ],
            oferecer: [
              "Cotação nº EX922104 IND-01 de 12/11/2026 — 112 itens (R$ 34.000)",
              "IND-01: comprou em 6 dos últimos 6 meses (média R$ 30.000/mês) e não comprou em novembro",
              "Ampliar IND-01: 01X308 (12 de 39), 01X318 (9 de 39)",
            ],
            emJogo: 47959,
            contato: {
              telefone: null,
              whatsapp: "31989183140",
            },
          },
          {
            ordem: 10,
            cliente: {
              codigo: 1698,
              nome: "CLIENTE 1698",
            },
            motivos: [
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
            ],
            oferecer: [
              "Comprou em 5 dos últimos 6 meses e nada em novembro; habituais: IND-02",
              "IND-02: comprou na última semana do mês em 2 dos últimos 6 meses e não comprou IND-02 em novembro",
              "Ampliar IND-02: 02X309 (11 de 39), 02X319 (8 de 39)",
            ],
            emJogo: 43925,
            contato: {
              telefone: "(35) 3315-8955",
              whatsapp: "35 93150-8955",
            },
          },
        ],
      },
      {
        vendedor: {
          id: 13,
          nome: "VENDEDOR D",
        },
        emJogo: 2186025,
        clientes: 28,
        resumo:
          "Novembro até 24/11: R$ 480.000 (-11% sobre outubro no mesmo ponto) · cotações vivas: R$ 400.000 · esperado numa semana comum: R$ 520.000",
        acoes: [
          {
            ordem: 1,
            cliente: {
              codigo: 680,
              nome: "CLIENTE 0680",
            },
            motivos: [
              {
                id: "recompra",
                rotulo: "Recompra",
              },
              {
                id: "converter",
                rotulo: "Converter",
              },
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "Compra a cada 9 dias; última 10/10/2026 (vencida)",
              "Cotação nº EX922000 IND-04 de 20/11/2026 — 40 itens (R$ 90.000)",
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-04",
              "Ampliar IND-04: 04X300 (20 de 39), 04X310 (17 de 39)",
            ],
            emJogo: 138235,
            contato: {
              telefone: "",
              whatsapp: null,
            },
          },
          {
            ordem: 2,
            cliente: {
              codigo: 1212,
              nome: "CLIENTE 1212",
            },
            motivos: [
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
            ],
            oferecer: [
              "IND-05: comprou na última semana do mês em 3 dos últimos 6 meses e não comprou IND-05 em novembro",
              "Ampliar IND-05: 05X301 (19 de 39), 05X311 (16 de 39)",
            ],
            emJogo: 109302,
            contato: {
              telefone: "(31) 3310-8770",
              whatsapp: "(31) 98770-3100",
            },
          },
          {
            ordem: 3,
            cliente: {
              codigo: 771,
              nome: "CLIENTE 0771",
            },
            motivos: [
              {
                id: "converter",
                rotulo: "Converter",
              },
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
            ],
            oferecer: [
              "Cotação nº EX922026 IND-01 de 18/11/2026 — 58 itens (R$ 76.000)",
              "IND-01: comprou em 6 dos últimos 6 meses (média R$ 60.000/mês) e não comprou em novembro",
              "Ampliar IND-01: 01X302 (18 de 39), 01X312 (15 de 39)",
            ],
            emJogo: 90384,
            contato: {
              telefone: "3133118807",
              whatsapp: null,
            },
          },
          {
            ordem: 4,
            cliente: {
              codigo: 76,
              nome: "CLIENTE 0076",
            },
            motivos: [
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
            ],
            oferecer: [
              "Comprou em 5 dos últimos 6 meses e nada em novembro; habituais: IND-02",
              "IND-02: comprou na última semana do mês em 2 dos últimos 6 meses e não comprou IND-02 em novembro",
              "Ampliar IND-02: 02X303 (17 de 39), 02X313 (14 de 39)",
            ],
            emJogo: 77049,
            contato: {
              telefone: "-",
              whatsapp: null,
            },
          },
          {
            ordem: 5,
            cliente: {
              codigo: 245,
              nome: "CLIENTE 0245",
            },
            motivos: [
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
            ],
            oferecer: [
              "IND-03: comprou em 6 dos últimos 6 meses (média R$ 50.000/mês) e não comprou em novembro",
              "IND-03: comprou na última semana do mês em 3 dos últimos 6 meses e não comprou IND-03 em novembro",
              "Ampliar IND-03: 03X304 (16 de 39), 03X314 (13 de 39)",
            ],
            emJogo: 67142,
            contato: {
              telefone: "31 3313-8881",
              whatsapp: null,
            },
          },
          {
            ordem: 6,
            cliente: {
              codigo: 292,
              nome: "CLIENTE 0292",
            },
            motivos: [
              {
                id: "recompra",
                rotulo: "Recompra",
              },
            ],
            oferecer: [
              "Compra a cada 24 dias; última 15/10/2026 (vencida)",
              "Ampliar IND-04: 04X305 (15 de 39), 04X315 (12 de 39)",
            ],
            emJogo: 59493,
            contato: {
              telefone: null,
              whatsapp: "31989183140",
            },
          },
          {
            ordem: 7,
            cliente: {
              codigo: 1698,
              nome: "CLIENTE 1698",
            },
            motivos: [
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
            ],
            oferecer: [
              "IND-05: comprou na última semana do mês em 2 dos últimos 6 meses e não comprou IND-05 em novembro",
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-05",
              "IND-05: comprou em 6 dos últimos 6 meses (média R$ 40.000/mês) e não comprou em novembro",
              "Ampliar IND-05: 05X306 (14 de 39), 05X316 (11 de 39)",
            ],
            emJogo: 53409,
            contato: {
              telefone: "(35) 3315-8955",
              whatsapp: "35 93150-8955",
            },
          },
          {
            ordem: 8,
            cliente: {
              codigo: 473,
              nome: "CLIENTE 0473",
            },
            motivos: [
              {
                id: "converter",
                rotulo: "Converter",
              },
            ],
            oferecer: [
              "Cotação nº EX922091 IND-01 de 13/11/2026 — 103 itens (R$ 41.000)",
              "Ampliar IND-01: 01X307 (13 de 39), 01X317 (10 de 39)",
            ],
            emJogo: 48453,
            contato: {
              telefone: "",
              whatsapp: null,
            },
          },
          {
            ordem: 9,
            cliente: {
              codigo: 1249,
              nome: "CLIENTE 1249",
            },
            motivos: [
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
              {
                id: "recompra",
                rotulo: "Recompra",
              },
            ],
            oferecer: [
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-02",
              "Compra a cada 33 dias; última 18/10/2026 (vencida)",
              "Ampliar IND-02: 02X308 (12 de 39), 02X318 (9 de 39)",
            ],
            emJogo: 44339,
            contato: {
              telefone: "(31) 3317-9029",
              whatsapp: "(31) 99029-3170",
            },
          },
          {
            ordem: 10,
            cliente: {
              codigo: 1710,
              nome: "CLIENTE 1710",
            },
            motivos: [
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
              {
                id: "converter",
                rotulo: "Converter",
              },
            ],
            oferecer: [
              "IND-03: comprou em 6 dos últimos 6 meses (média R$ 25.000/mês) e não comprou em novembro",
              "Cotação nº EX922117 IND-03 de 20/11/2026 — 121 itens (R$ 27.000)",
              "Ampliar IND-03: 03X309 (11 de 39), 03X319 (8 de 39)",
            ],
            emJogo: 40869,
            contato: {
              telefone: "3133189066",
              whatsapp: null,
            },
          },
        ],
      },
      {
        vendedor: {
          id: 14,
          nome: "VENDEDOR E",
        },
        emJogo: 1913832,
        clientes: 22,
        resumo:
          "Novembro até 24/11: R$ 390.000 (-8% sobre outubro no mesmo ponto) · cotações vivas: R$ 320.000 · esperado numa semana comum: R$ 410.000",
        acoes: [
          {
            ordem: 1,
            cliente: {
              codigo: 76,
              nome: "CLIENTE 0076",
            },
            motivos: [
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
            ],
            oferecer: [
              "IND-05: comprou na última semana do mês em 2 dos últimos 6 meses e não comprou IND-05 em novembro",
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-05",
              "IND-05: comprou em 6 dos últimos 6 meses (média R$ 70.000/mês) e não comprou em novembro",
              "Ampliar IND-05: 05X300 (20 de 39), 05X310 (17 de 39)",
            ],
            emJogo: 111904,
            contato: {
              telefone: "-",
              whatsapp: null,
            },
          },
          {
            ordem: 2,
            cliente: {
              codigo: 245,
              nome: "CLIENTE 0245",
            },
            motivos: [
              {
                id: "converter",
                rotulo: "Converter",
              },
            ],
            oferecer: [
              "Cotação nº EX922013 IND-01 de 19/11/2026 — 49 itens (R$ 83.000)",
              "Ampliar IND-01: 01X301 (19 de 39), 01X311 (16 de 39)",
            ],
            emJogo: 92156,
            contato: {
              telefone: "31 3313-8881",
              whatsapp: null,
            },
          },
          {
            ordem: 3,
            cliente: {
              codigo: 292,
              nome: "CLIENTE 0292",
            },
            motivos: [
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
              {
                id: "recompra",
                rotulo: "Recompra",
              },
            ],
            oferecer: [
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-02",
              "Compra a cada 15 dias; última 12/10/2026 (vencida)",
              "Ampliar IND-02: 02X302 (18 de 39), 02X312 (15 de 39)",
            ],
            emJogo: 78333,
            contato: {
              telefone: null,
              whatsapp: "31989183140",
            },
          },
          {
            ordem: 4,
            cliente: {
              codigo: 1698,
              nome: "CLIENTE 1698",
            },
            motivos: [
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
              {
                id: "converter",
                rotulo: "Converter",
              },
            ],
            oferecer: [
              "IND-03: comprou em 6 dos últimos 6 meses (média R$ 55.000/mês) e não comprou em novembro",
              "Cotação nº EX922039 IND-03 de 17/11/2026 — 67 itens (R$ 69.000)",
              "Ampliar IND-03: 03X303 (17 de 39), 03X313 (14 de 39)",
            ],
            emJogo: 68115,
            contato: {
              telefone: "(35) 3315-8955",
              whatsapp: "35 93150-8955",
            },
          },
          {
            ordem: 5,
            cliente: {
              codigo: 473,
              nome: "CLIENTE 0473",
            },
            motivos: [
              {
                id: "recompra",
                rotulo: "Recompra",
              },
              {
                id: "converter",
                rotulo: "Converter",
              },
            ],
            oferecer: [
              "Compra a cada 21 dias; última 14/10/2026 (vencida)",
              "Cotação nº EX922052 IND-04 de 16/11/2026 — 76 itens (R$ 62.000)",
              "Ampliar IND-04: 04X304 (16 de 39), 04X314 (13 de 39)",
            ],
            emJogo: 60256,
            contato: {
              telefone: "",
              whatsapp: null,
            },
          },
          {
            ordem: 6,
            cliente: {
              codigo: 1249,
              nome: "CLIENTE 1249",
            },
            motivos: [
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
            ],
            oferecer: [
              "IND-05: comprou na última semana do mês em 4 dos últimos 6 meses e não comprou IND-05 em novembro",
              "Ampliar IND-05: 05X305 (15 de 39), 05X315 (12 de 39)",
            ],
            emJogo: 54022,
            contato: {
              telefone: "(31) 3317-9029",
              whatsapp: "(31) 99029-3170",
            },
          },
          {
            ordem: 7,
            cliente: {
              codigo: 1710,
              nome: "CLIENTE 1710",
            },
            motivos: [
              {
                id: "converter",
                rotulo: "Converter",
              },
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
              {
                id: "recompra",
                rotulo: "Recompra",
              },
            ],
            oferecer: [
              "Cotação nº EX922078 IND-01 de 14/11/2026 — 94 itens (R$ 48.000)",
              "IND-01: comprou em 6 dos últimos 6 meses (média R$ 40.000/mês) e não comprou em novembro",
              "Compra a cada 27 dias; última 16/10/2026 (vencida)",
              "Ampliar IND-01: 01X306 (14 de 39), 01X316 (11 de 39)",
            ],
            emJogo: 48958,
            contato: {
              telefone: "3133189066",
              whatsapp: null,
            },
          },
          {
            ordem: 8,
            cliente: {
              codigo: 581,
              nome: "CLIENTE 0581",
            },
            motivos: [
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "Comprou em 5 dos últimos 6 meses e nada em novembro; habituais: IND-02",
              "Ampliar IND-02: 02X307 (13 de 39), 02X317 (10 de 39)",
            ],
            emJogo: 44761,
            contato: {
              telefone: "-",
              whatsapp: null,
            },
          },
          {
            ordem: 9,
            cliente: {
              codigo: 56,
              nome: "CLIENTE 0056",
            },
            motivos: [
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
            ],
            oferecer: [
              "IND-03: comprou em 6 dos últimos 6 meses (média R$ 30.000/mês) e não comprou em novembro",
              "IND-03: comprou na última semana do mês em 4 dos últimos 6 meses e não comprou IND-03 em novembro",
              "Ampliar IND-03: 03X308 (12 de 39), 03X318 (9 de 39)",
            ],
            emJogo: 41228,
            contato: {
              telefone: "31 3320-9140",
              whatsapp: null,
            },
          },
          {
            ordem: 10,
            cliente: {
              codigo: 785,
              nome: "CLIENTE 0785",
            },
            motivos: [
              {
                id: "recompra",
                rotulo: "Recompra",
              },
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "Compra a cada 36 dias; última 19/10/2026 (vencida)",
              "Comprou em 5 dos últimos 6 meses e nada em novembro; habituais: IND-04",
              "Ampliar IND-04: 04X309 (11 de 39), 04X319 (8 de 39)",
            ],
            emJogo: 38211,
            contato: {
              telefone: null,
              whatsapp: "31991773210",
            },
          },
        ],
      },
      {
        vendedor: {
          id: 15,
          nome: "VENDEDOR F",
        },
        emJogo: 1075401,
        clientes: 16,
        resumo:
          "Novembro até 24/11: R$ 300.000 (-5% sobre outubro no mesmo ponto) · cotações vivas: R$ 240.000 · esperado numa semana comum: R$ 300.000",
        acoes: [
          {
            ordem: 1,
            cliente: {
              codigo: 1698,
              nome: "CLIENTE 1698",
            },
            motivos: [
              {
                id: "converter",
                rotulo: "Converter",
              },
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
              {
                id: "recompra",
                rotulo: "Recompra",
              },
            ],
            oferecer: [
              "Cotação nº EX922000 IND-01 de 20/11/2026 — 40 itens (R$ 90.000)",
              "IND-01: comprou em 6 dos últimos 6 meses (média R$ 70.000/mês) e não comprou em novembro",
              "Compra a cada 9 dias; última 10/10/2026 (vencida)",
              "Ampliar IND-01: 01X300 (20 de 39), 01X310 (17 de 39)",
            ],
            emJogo: 94000,
            contato: {
              telefone: "(35) 3315-8955",
              whatsapp: "35 93150-8955",
            },
          },
          {
            ordem: 2,
            cliente: {
              codigo: 473,
              nome: "CLIENTE 0473",
            },
            motivos: [
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "Comprou em 5 dos últimos 6 meses e nada em novembro; habituais: IND-02",
              "Ampliar IND-02: 02X301 (19 de 39), 02X311 (16 de 39)",
            ],
            emJogo: 79661,
            contato: {
              telefone: "",
              whatsapp: null,
            },
          },
          {
            ordem: 3,
            cliente: {
              codigo: 1249,
              nome: "CLIENTE 1249",
            },
            motivos: [
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
            ],
            oferecer: [
              "IND-03: comprou em 6 dos últimos 6 meses (média R$ 60.000/mês) e não comprou em novembro",
              "IND-03: comprou na última semana do mês em 4 dos últimos 6 meses e não comprou IND-03 em novembro",
              "Ampliar IND-03: 03X302 (18 de 39), 03X312 (15 de 39)",
            ],
            emJogo: 69117,
            contato: {
              telefone: "(31) 3317-9029",
              whatsapp: "(31) 99029-3170",
            },
          },
          {
            ordem: 4,
            cliente: {
              codigo: 1710,
              nome: "CLIENTE 1710",
            },
            motivos: [
              {
                id: "recompra",
                rotulo: "Recompra",
              },
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "Compra a cada 18 dias; última 13/10/2026 (vencida)",
              "Comprou em 5 dos últimos 6 meses e nada em novembro; habituais: IND-04",
              "Ampliar IND-04: 04X303 (17 de 39), 04X313 (14 de 39)",
            ],
            emJogo: 61038,
            contato: {
              telefone: "3133189066",
              whatsapp: null,
            },
          },
          {
            ordem: 5,
            cliente: {
              codigo: 581,
              nome: "CLIENTE 0581",
            },
            motivos: [
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
            ],
            oferecer: [
              "IND-05: comprou na última semana do mês em 3 dos últimos 6 meses e não comprou IND-05 em novembro",
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-05",
              "Ampliar IND-05: 05X304 (16 de 39), 05X314 (13 de 39)",
            ],
            emJogo: 54651,
            contato: {
              telefone: "-",
              whatsapp: null,
            },
          },
        ],
      },
      {
        vendedor: {
          id: null,
          nome: "Sem dono (sem vendedor)",
        },
        emJogo: 453549,
        clientes: 10,
        resumo:
          "Novembro até 24/11: R$ 210.000 (-2% sobre outubro no mesmo ponto) · cotações vivas: R$ 160.000 · esperado numa semana comum: R$ 190.000",
        acoes: [
          {
            ordem: 1,
            cliente: {
              codigo: 1710,
              nome: "CLIENTE 1710",
            },
            motivos: [
              {
                id: "fiel",
                rotulo: "Fiel parado",
              },
              {
                id: "recompra",
                rotulo: "Recompra",
              },
              {
                id: "meta",
                rotulo: "Meta da indústria",
              },
            ],
            oferecer: [
              "Comprou em 6 dos últimos 6 meses e nada em novembro; habituais: IND-02",
              "Compra a cada 9 dias; última 10/10/2026 (vencida)",
              "IND-02: comprou na última semana do mês em 2 dos últimos 6 meses e não comprou IND-02 em novembro",
              "Ampliar IND-02: 02X300 (20 de 39), 02X310 (17 de 39)",
            ],
            emJogo: 81034,
            contato: {
              telefone: "3133189066",
              whatsapp: null,
            },
          },
          {
            ordem: 2,
            cliente: {
              codigo: 581,
              nome: "CLIENTE 0581",
            },
            motivos: [
              {
                id: "faltou",
                rotulo: "Indústria que faltou",
              },
            ],
            oferecer: [
              "IND-03: comprou em 6 dos últimos 6 meses (média R$ 65.000/mês) e não comprou em novembro",
              "Ampliar IND-03: 03X301 (19 de 39), 03X311 (16 de 39)",
            ],
            emJogo: 70149,
            contato: {
              telefone: "-",
              whatsapp: null,
            },
          },
        ],
      },
    ],
  },
  naoMedido: [
    [
      {
        texto: "A taxa real de conversão de cotação:",
        forte: true,
      },
      {
        texto:
          " cotação que vira pedido muda de situação e não deixa rastro; a taxa usada (29%) vem de 21 cotações paradas.",
      },
    ],
    [
      {
        texto:
          "Cotações confirmadas (A) são recentes: não há histórico de quanto delas vira pedido.",
      },
    ],
    [
      {
        texto:
          "Por que IND-03 caiu: o dado mostra que todos os clientes pararam ao mesmo tempo, não o motivo. É pergunta para a indústria.",
      },
    ],
    [
      {
        texto:
          "Meta por vendedor: não há meta de vendedor cadastrada; o recorte por vendedor mostra o dinheiro em jogo, não a meta dele.",
      },
    ],
    [
      {
        texto: "O dia 24/11 está parcial (dados até 15h12).",
      },
    ],
  ],
};
