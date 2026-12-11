/**
 * PORTAIS DE TEXTO — STAHL, POLO, OSPINA, SINALSUL, PHINIA e BORG. Porte do V1 (`portal.controller.ts`, linhas citadas em
 * `fonteV1`): mesmas linhas, mesma ordem, mesmo `\r\n`. Correções (as mesmas do plano R4 §1.2 da IGUAÇU, e só elas):
 *  1. a chave é `(pedido, indústria)` (na leitura): o V1 buscava só pelo número;
 *  2. quantidade fracionada BLOQUEIA (o V1 truncava calado com `Math.trunc`); código de produto que não cabe BLOQUEIA;
 *     campo de cabeçalho cortado vira AVISO (o V1 cortava calado); caractere fora do ISO-8859-1 vira AVISO;
 *  3. STAHL: o V1 trazia o REPRESENTANTE fixo no código («EXEMPLO REPRESENTACOES», um telefone, um e-mail e um código), o mesmo
 *     para todo tenant. Aqui vem do cadastro: empresa (nome, CNPJ), código do REP na indústria (`for_codrep`) e o vendedor
 *     do pedido (contato, fone, e-mail). Faltando nome, CNPJ ou código, o arquivo não sai (mandar o REP errado é pior);
 *  4. a data e a hora do STAHL saem no fuso de São Paulo (o V1 usava o fuso do servidor);
 *  5. OSPINA: sem `for_codrep` o V1 mandava o código do VENDEDOR no lugar do REP; aqui o arquivo não sai.
 */
import {
  avisoCodigosLongos,
  avisoLatin1,
  codigoSemSeparador,
  cortarComAviso,
  decimal2BR,
  moedaBR,
  qtdInteiraOuAviso,
  soDigitos,
  SEM_ITENS,
  temPalavra,
  type AvisoDoPortal,
  type DadosDoPortal,
  type FormatoDoPortal,
} from "./portal.apoio";

const NL = "\r\n";
const txt = (v: string | null | undefined) => v ?? "";

function agoraSaoPaulo(d: Date): string {
  const f = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      ...o,
    }).format(d);
  return `${f({ day: "2-digit", month: "2-digit", year: "numeric" })}  ${f({ hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })}`;
}

/* ------------------------------------------------------------------ STAHL */
export const STAHL: FormatoDoPortal = {
  id: "stahl",
  rotulo: "STAHL",
  extensao: "txt",
  conferidoEm: "2026-12-01",
  fonteV1: "backend/src/modules/portal/portal.controller.ts:121-175",
  reconhece: (n) => n.includes("STAHL"),
  montar: (d: DadosDoPortal) => {
    const avisos: AvisoDoPortal[] = [];
    const rep = d.rep;
    if (!rep?.nome || !soDigitos(rep.cnpj))
      avisos.push({
        codigo: "REP_SEM_CADASTRO",
        mensagem:
          "O arquivo da STAHL leva o nome e o CNPJ de quem representa: preencha os Dados da Empresa antes de gerar.",
        bloqueia: true,
      });
    if (!d.for_codrep)
      avisos.push({
        codigo: "REP_SEM_CODIGO_NA_INDUSTRIA",
        mensagem:
          "O arquivo da STAHL leva o código do representante na STAHL: preencha-o no cadastro da indústria antes de gerar.",
        bloqueia: true,
      });
    if (d.itens.length === 0) avisos.push(SEM_ITENS);

    let c = `Catálogo STAHL  -  Carrinho${NL}`;
    c += `${agoraSaoPaulo(d.agora ?? new Date())}${NL}${NL}${NL}`;
    c += `### Cliente:${NL}------------${NL}`;
    c += `Cod.Cliente: ${txt(d.for_codrep)} (${soDigitos(rep?.cnpj)} )${NL}`;
    c += `Empresa:   ${txt(rep?.nome)}${NL}`;
    c += `Nome:      ${txt(rep?.contato)}${NL}`;
    c += `Telefone:  ${txt(rep?.telefone)}${NL}`;
    c += `E-Mail:    ${txt(rep?.email)}${NL}${NL}${NL}${NL}`;
    c += `### Dados para Faturamento:${NL}---------------------------${NL}${NL}`;
    c += `Transportadora: ${txt(d.tra_nome)}${NL}`;
    c += `Prazo:          ${txt(d.ped_condpag)}${NL}`;
    c += `Razão Social:   ${txt(d.cli_nome)}${NL}`;
    c += `CNPJ:           ${soDigitos(d.cli_cnpj)}${NL}`;
    c += `Endereço:       ${txt(d.cli_endereco)}${NL}`;
    c += `Bairro:         ${txt(d.cli_bairro)}${NL}`;
    c += `CEP:            ${txt(d.cli_cep)}${NL}`;
    c += `Cidade:         ${txt(d.cli_cidade)}${NL}`;
    c += `Estado:         ${txt(d.cli_uf)}${NL}${NL}${NL}${NL}`;
    c += `### Mensagem:${NL}-------------${NL}${NL}${NL}${NL}`;
    c += `### Produtos:${NL}-------------${NL}`;
    for (const i of d.itens) {
      c += `CÓDIGO:     ${txt(i.codigo)}${NL}`;
      c += `DESCRICÃO:  ${txt(i.descricao)}${NL}`;
      c += `QUANTIDADE: ${txt(i.quantidade)}     PREÇO UNITÁRIO: ${moedaBR(i.preco_unit)}        TOTAL: ${moedaBR(i.total_bruto)}${NL}`;
      c += `----------------------------------------------------------------------------${NL}`;
    }
    const total =
      d.ped_totliq && Number(d.ped_totliq) !== 0
        ? d.ped_totliq
        : d.ped_totbruto;
    c += `### TOTAL DO CARRINHO: ${moedaBR(total)}${NL}`;
    avisoLatin1("STAHL", c, avisos);
    return {
      nome: `${d.ped_pedido.trim()}.txt`,
      tipo: "text/plain; charset=ISO-8859-1",
      codificacao: "latin1",
      conteudo: c,
      avisos,
    };
  },
};

/* ------------------------------------------------------------------- POLO */
export const POLO: FormatoDoPortal = {
  id: "polo",
  rotulo: "POLO",
  extensao: "csv",
  conferidoEm: "2026-12-01",
  fonteV1: "backend/src/modules/portal/portal.controller.ts:313-337",
  reconhece: (n) => temPalavra(n, "POLO"),
  montar: (d) => {
    const avisos: AvisoDoPortal[] = [];
    if (d.itens.length === 0) avisos.push(SEM_ITENS);
    let c = `codigo;qtde;valor${NL}`;
    for (const i of d.itens) {
      const cod = codigoSemSeparador("POLO", i.codigo, ";", avisos);
      c += `${cod};${qtdInteiraOuAviso("POLO", i, avisos)};${decimal2BR(i.preco_liq)}${NL}`;
    }
    return {
      nome: `${d.ped_pedido.trim()}.csv`,
      tipo: "text/csv; charset=UTF-8",
      conteudo: c,
      avisos,
    };
  },
};

/* ----------------------------------------------------------------- OSPINA */
const LINHA_OSPINA = 727;
const preencher = (
  v: string | number | null | undefined,
  n: number,
  ch = " ",
  dir = false,
) => {
  const s = Array.from(String(v ?? ""))
    .slice(0, n)
    .join("");
  return dir ? s.padStart(n, ch) : s.padEnd(n, ch);
};

export const OSPINA: FormatoDoPortal = {
  id: "ospina",
  rotulo: "OSPINA",
  extensao: "txt",
  conferidoEm: "2026-12-01",
  fonteV1: "backend/src/modules/portal/portal.controller.ts:673-747",
  reconhece: (n) => n.includes("OSPINA"),
  montar: (d) => {
    const avisos: AvisoDoPortal[] = [];
    if (!d.for_codrep)
      avisos.push({
        codigo: "REP_SEM_CODIGO_NA_INDUSTRIA",
        mensagem:
          "O arquivo da OSPINA leva o código do representante na OSPINA: preencha-o no cadastro da indústria antes de gerar.",
        bloqueia: true,
      });
    if (d.itens.length === 0) avisos.push(SEM_ITENS);
    const ped = cortarComAviso(
      txt(d.ped_pedido),
      6,
      "O número do pedido",
      "OSPINA",
      avisos,
    );
    const cond = cortarComAviso(
      txt(d.ped_condpag),
      3,
      "A condição de pagamento",
      "OSPINA",
      avisos,
    );
    const linha = (c: string) => `${preencher(c, LINHA_OSPINA)}1${NL}`;

    let out = linha("9");
    const l0 = `00000${preencher(d.for_codrep, 6, "0", true)}`;
    out += `${preencher(l0, LINHA_OSPINA, "0")}1${NL}`;
    const l1 =
      "1" +
      preencher("", 2) +
      preencher(soDigitos(d.cli_cnpj), 14, "0", true) +
      preencher("", 4) +
      preencher(d.cli_nome, 706);
    out += `${l1}1${NL}`;
    out += linha(
      "2" +
        preencher("", 2) +
        preencher(ped, 6, "0", true) +
        preencher("", 2) +
        preencher(cond, 3, "0", true) +
        preencher("", 2) +
        preencher(soDigitos(d.tra_cgc), 14, "0", true),
    );
    const longos: string[] = [];
    for (const i of d.itens) {
      const cod = txt(i.codigo);
      if (Array.from(cod).length > 6) longos.push(cod);
      out += linha(
        "3" +
          preencher("", 2) +
          preencher(ped, 6, "0", true) +
          preencher("", 2) +
          preencher(cod, 6, "0", true) +
          preencher("", 14) +
          preencher(qtdInteiraOuAviso("OSPINA", i, avisos), 6, "0", true),
      );
    }
    avisoCodigosLongos("OSPINA", 6, longos, avisos);
    avisoLatin1("OSPINA", out, avisos);
    return {
      nome: `OSPINA_${d.ped_pedido.trim()}.txt`,
      tipo: "text/plain; charset=ISO-8859-1",
      codificacao: "latin1",
      conteudo: out,
      avisos,
    };
  },
};

/* --------------------------------------------------------------- SINALSUL */
export const SINALSUL: FormatoDoPortal = {
  id: "sinalsul",
  rotulo: "SINALSUL",
  extensao: "txt",
  conferidoEm: "2026-12-01",
  fonteV1: "backend/src/modules/portal/portal.controller.ts:749-781",
  reconhece: (n) => n.includes("SINALSUL"),
  montar: (d) => {
    const avisos: AvisoDoPortal[] = [];
    if (d.itens.length === 0) avisos.push(SEM_ITENS);
    const cliind = cortarComAviso(
      txt(d.ped_cliind),
      40,
      "O pedido do cliente",
      "SINALSUL",
      avisos,
    );
    let out = "";
    const longos: string[] = [];
    for (const i of d.itens) {
      const cod = txt(i.codigo);
      if (Array.from(cod).length > 15) longos.push(cod);
      const q = qtdInteiraOuAviso("SINALSUL", i, avisos);
      out +=
        preencher(cod, 15) +
        preencher(q, 6, "0", true) +
        ",0000" +
        preencher(cliind, 40) +
        preencher(String(Math.trunc(Number(i.seq) || 0)), 6, "0", true) +
        NL;
    }
    avisoCodigosLongos("SINALSUL", 15, longos, avisos);
    avisoLatin1("SINALSUL", out, avisos);
    return {
      nome: `${d.ped_pedido.trim()}.txt`,
      tipo: "text/plain; charset=ISO-8859-1",
      codificacao: "latin1",
      conteudo: out,
      avisos,
    };
  },
};

/* ------------------------------------------------------ PHINIA e BORG (CSV) */
const codigoPontoEVirgula = (
  id: string,
  rotulo: string,
  fonte: string,
  reconhece: (n: string) => boolean,
): FormatoDoPortal => ({
  id,
  rotulo,
  extensao: "csv",
  conferidoEm: "2026-12-01",
  fonteV1: fonte,
  reconhece,
  montar: (d) => {
    const avisos: AvisoDoPortal[] = [];
    if (d.itens.length === 0) avisos.push(SEM_ITENS);
    let c = "";
    for (const i of d.itens) {
      const cod = codigoSemSeparador(rotulo, i.codigo, ";", avisos);
      c += `${cod};${qtdInteiraOuAviso(rotulo, i, avisos)}${NL}`;
    }
    return {
      nome: `${d.ped_pedido.trim()}.csv`,
      tipo: "text/csv; charset=UTF-8",
      conteudo: c,
      avisos,
    };
  },
});

export const PHINIA = codigoPontoEVirgula(
  "phinia",
  "PHINIA",
  "backend/src/modules/portal/portal.controller.ts:783-804",
  (n) => n.includes("PHINIA"),
);
export const BORG = codigoPontoEVirgula(
  "borg",
  "BORG",
  "backend/src/modules/portal/portal.controller.ts:806-826",
  (n) => temPalavra(n, "BORG"),
);
