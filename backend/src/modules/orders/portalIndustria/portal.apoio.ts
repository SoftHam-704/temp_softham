/**
 * ARQUIVO PARA O PORTAL DA INDÚSTRIA — tipos e auxiliares comuns aos formatos (onda R4, fase A1). O registro dos formatos
 * mora em `portal.formatos.ts`; cada formato em `portal.<marca>.ts`. Tudo aqui é puro: nada lê banco nem grava.
 */
/** Item do pedido como o formato o recebe: texto cru do banco (a quantidade é `ite_quant::text`, nunca número JS). */
export interface ItemDoPortal {
  codigo: string | null;
  quantidade: string | null;
  /** os campos abaixo só os formatos que precisam usam (TSA, STAHL, POLO, SINALSUL); texto cru do banco */
  descricao?: string | null;
  preco_unit?: string | null;
  preco_liq?: string | null;
  total_bruto?: string | null;
  seq?: string | null;
}

/** O que o formato precisa do pedido (leitura em `portal.leitura.ts`, chave `(pedido, indústria)`). */
export interface DadosDoPortal {
  ped_pedido: string;
  ped_cliind: string | null;
  ped_condpag: string | null;
  ped_obs: string | null;
  cli_cnpj: string | null;
  tra_cgc: string | null;
  itens: ItemDoPortal[];
  /** o instante da geração (STAHL imprime data e hora no arquivo); ausente = agora */
  agora?: Date;
  /** campos extras (só os formatos que precisam: STAHL, SAMPEL, OSPINA); ausentes = formato não os usa */
  ped_tabela?: string | null;
  ped_totliq?: string | null;
  ped_totbruto?: string | null;
  cli_nome?: string | null;
  cli_endereco?: string | null;
  cli_bairro?: string | null;
  cli_cep?: string | null;
  cli_cidade?: string | null;
  cli_uf?: string | null;
  tra_nome?: string | null;
  /** o código do REP na indústria (`fornecedores.for_codrep`) */
  for_codrep?: string | null;
  /** quem representa: a empresa dona do tenant (STAHL: o V1 trazia isso fixo no código) */
  rep?: {
    nome: string | null;
    cnpj: string | null;
    contato: string | null;
    telefone: string | null;
    email: string | null;
  } | null;
}

/** Aviso com texto PRONTO para a tela. `bloqueia` = o arquivo não sai (o REP corrige o pedido antes). */
export interface AvisoDoPortal {
  codigo: string;
  mensagem: string;
  bloqueia: boolean;
}

export interface ArquivoDoPortal {
  nome: string;
  /** `Content-Type` do download */
  tipo: string;
  /** texto (codificado conforme `codificacao`) ou bytes prontos (planilha .xlsx) */
  conteudo: string | Buffer | (() => Buffer);
  /** como o texto vira bytes no download; padrão utf8. O V1 mandava TXT em ISO-8859-1 (STAHL, OSPINA, SINALSUL) */
  codificacao?: "utf8" | "latin1";
  avisos: AvisoDoPortal[];
}

export interface FormatoDoPortal {
  id: string;
  /** como o REP chama o formato na tela */
  rotulo: string;
  extensao: string;
  /** data (AAAA-MM-DD) em que o formato foi conferido, byte a byte, contra o exportador do V1 */
  conferidoEm: string;
  /** de onde o formato veio no V1 (arquivo:linha), para a próxima conferência */
  fonteV1: string;
  /** recebe o nome da indústria JÁ normalizado (`normalizarNome`) */
  reconhece: (nome: string) => boolean;
  montar: (dados: DadosDoPortal) => ArquivoDoPortal;
}

/* ============================ auxiliares dos formatos ============================ */

/** Só os dígitos (CNPJ do cliente e da transportadora vão sem máscara, como no V1). */
export const soDigitos = (s: string | null | undefined): string =>
  String(s ?? "").replace(/\D/g, "");

/** Caracteres que o XML 1.0 não aceita nem escapados (controle, exceto tab/LF/CR, e U+FFFE/U+FFFF). */
// eslint-disable-next-line no-control-regex
const INVALIDO_NO_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

/** Texto de elemento XML: tira o que o XML não aceita e escapa os 5 caracteres especiais (o V1 não escapava nada). */
export const escaparXml = (s: string): string =>
  s
    .replace(INVALIDO_NO_XML, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

/** Limpa o que o XML não aceita (antes de medir o tamanho: o que some não conta). */
export const limparParaXml = (s: string | null | undefined): string =>
  String(s ?? "").replace(INVALIDO_NO_XML, "");

/**
 * Corta no limite do campo (por caractere, nunca no meio de um acento composto em par substituto), dizendo se cortou e
 * quanto o valor tinha. O V1 cortava igual (`substring`), mas calado.
 */
export function cortar(
  valor: string,
  max: number,
): { texto: string; cortado: boolean; tamanho: number } {
  const chars = Array.from(valor);
  if (chars.length <= max)
    return { texto: valor, cortado: false, tamanho: chars.length };
  return {
    texto: chars.slice(0, max).join(""),
    cortado: true,
    tamanho: chars.length,
  };
}

/**
 * Quantidade inteira a partir do texto do banco. `null`/vazio = «0» (o `|| 0` do V1). Com fração diferente de zero, ou
 * texto que não é número decimal simples, devolve `null`: o V1 truncava calado (`Math.trunc`), o V2 bloqueia o arquivo.
 */
export function quantidadeInteira(
  bruto: string | null | undefined,
): string | null {
  const s = String(bruto ?? "").trim();
  if (s === "") return "0";
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  if (m[3] && /[1-9]/.test(m[3])) return null;
  const inteiro = BigInt(m[2]!).toString();
  return m[1] === "-" && inteiro !== "0" ? `-${inteiro}` : inteiro;
}

/** Quantidade como o REP lê (vírgula decimal, sem zeros sobrando): «2.50» → «2,5». Só para o texto do aviso. */
export const quantidadeBR = (bruto: string | null | undefined): string => {
  const s = String(bruto ?? "").trim();
  const m = /^(-?\d+)\.(\d*?)0*$/.exec(s);
  if (!m) return s;
  return m[2] ? `${m[1]},${m[2]}` : m[1]!;
};

/** «30/11/2026» a partir de «2026-11-30». */
export const dataBRdoISO = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

/** Palavra inteira no nome normalizado: «TSA» casa «METALURGICA TSA» e não «ATSAN». Para as marcas de nome curto. */
export const temPalavra = (nome: string, palavra: string): boolean =>
  new RegExp(`(^|[^A-Z0-9])${palavra}([^A-Z0-9]|$)`).test(nome);

/** Inteiro «solto» do V1 (`Math.trunc(x || 0)`) sem passar por número JS; fração ou lixo = null (o formato avisa). */
export const inteiroOuNulo = quantidadeInteira;

/** Centavos (BigInt, arredondado como o `toFixed(2)` aceita para o dado do banco) a partir do texto numérico do banco. */
function centavos(bruto: string | null | undefined): bigint | null {
  const s = String(bruto ?? "").trim();
  if (s === "") return 0n;
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const f = m[3] ?? "";
  let c = BigInt(m[2]!) * 100n + BigInt((f + "00").slice(0, 2));
  if (f.length > 2 && Number(f[2]) >= 5) c += 1n;
  return m[1] === "-" ? -c : c;
}

const milhar = (n: bigint) =>
  n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** «1234.5» → «R$ 1.234,50» com o espaço NÃO separável que o `Intl` pt-BR do V1 produzia. Nulo/ilegível = «R$ 0,00». */
export function moedaBR(bruto: string | null | undefined): string {
  const c = centavos(bruto) ?? 0n;
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? "-" : ""}R$\u00a0${milhar(a / 100n)},${(a % 100n).toString().padStart(2, "0")}`;
}

/** «12.5» → «12,50» (POLO: `parseFloat(x).toFixed(2).replace('.', ',')`: sem milhar). */
export function decimal2BR(bruto: string | null | undefined): string {
  const c = centavos(bruto) ?? 0n;
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? "-" : ""}${a / 100n},${(a % 100n).toString().padStart(2, "0")}`;
}

/** Avisos comuns dos formatos de TEXTO. */
export const SEM_ITENS: AvisoDoPortal = {
  codigo: "PEDIDO_SEM_ITENS",
  mensagem: "O pedido não tem itens: o portal receberia um pedido vazio.",
  bloqueia: true,
};

/** Quantidade inteira de um item para formato que só aceita peça inteira; fração bloqueia (o V1 truncava calado). */
export function qtdInteiraOuAviso(
  portal: string,
  item: { codigo: string | null; quantidade: string | null },
  avisos: AvisoDoPortal[],
): string {
  const q = quantidadeInteira(item.quantidade);
  if (q === null) {
    avisos.push({
      codigo: "QUANTIDADE_FRACIONADA",
      mensagem: `O produto ${item.codigo ?? ""} está com ${quantidadeBR(item.quantidade)} unidades: a ${portal} só aceita peças inteiras. Corrija a quantidade no pedido antes de gerar o arquivo.`,
      bloqueia: true,
    });
    return "0";
  }
  return q;
}

/** Código de produto que não pode ir (separador do CSV dentro dele): bloqueia, em vez de deslocar as colunas. */
export function codigoSemSeparador(
  portal: string,
  codigo: string | null,
  sep: string,
  avisos: AvisoDoPortal[],
): string {
  const c = codigo ?? "";
  if (c.includes(sep))
    avisos.push({
      codigo: "CODIGO_COM_SEPARADOR",
      mensagem: `O produto ${c} tem «${sep}» no código e o arquivo da ${portal} separa colunas por «${sep}». Corrija o código no pedido antes de gerar o arquivo.`,
      bloqueia: true,
    });
  return c;
}

/** Aviso (não bloqueia) quando o texto tem caractere que o ISO-8859-1 não tem: o V1 mandava «?» calado. */
export function avisoLatin1(
  portal: string,
  texto: string,
  avisos: AvisoDoPortal[],
): void {
  // eslint-disable-next-line no-control-regex
  if (/[^ -ÿ]/.test(texto))
    avisos.push({
      codigo: "CARACTERE_FORA_DO_LATIN1",
      mensagem: `O arquivo da ${portal} é ISO-8859-1 e tem caractere que ele não representa (sai como «?»). Confira nomes e endereços.`,
      bloqueia: false,
    });
}

/** Campo de largura fixa/limite: corta e AVISA (o V1 cortava calado). */
export function cortarComAviso(
  valor: string,
  max: number,
  nome: string,
  portal: string,
  avisos: AvisoDoPortal[],
): string {
  const c = cortar(valor, max);
  if (c.cortado)
    avisos.push({
      codigo: "CAMPO_CORTADO",
      mensagem: `${nome} tem ${c.tamanho} caracteres e a ${portal} aceita ${max}: vão só os ${max} primeiros.`,
      bloqueia: false,
    });
  return c.texto;
}

/** Um aviso só (amostra + total) para os códigos de produto que não cabem no campo do portal: cortado, seria outro produto. */
export function avisoCodigosLongos(
  portal: string,
  max: number,
  longos: string[],
  avisos: AvisoDoPortal[],
): void {
  if (longos.length === 0) return;
  const amostra = longos.slice(0, 5).join(", ");
  avisos.push({
    codigo: "CODIGO_LONGO",
    mensagem: `${longos.length === 1 ? "O produto" : `${longos.length} produtos`} ${amostra}${longos.length > 5 ? " e outros" : ""} tem${longos.length === 1 ? "" : "m"} mais de ${max} caracteres e a ${portal} aceita ${max}: cortado, seria outro produto. Corrija o código no pedido antes de gerar o arquivo.`,
    bloqueia: true,
  });
}
