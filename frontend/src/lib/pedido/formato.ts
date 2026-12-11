/* ============================================================
   FORMATO do pedido — SÓ TEXTO. A tela nunca calcula preço, desconto ou total (o servidor calcula, D-01): aqui só se
   troca a APRESENTAÇÃO de um decimal que já veio pronto ("233.4" → "233,40") e a digitação mascarada volta ao texto
   decimal da API ("1.234,56" → "1234.56"). Nenhuma função converte para número: nada de Number/parseFloat/toFixed,
   para o erro de arredondamento nunca ter por onde entrar (teste de arquitetura em arquitetura/pedidoTela.test.ts).
   ============================================================ */

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/** "1234.5" → "1.234,50". Casas a mais do que o pedido NÃO são cortadas (o servidor decide quantas existem). */
export function fmtDecimalTexto(t: string | null | undefined, casas = 2): string {
  if (t == null) return "";
  const m = DECIMAL.exec(String(t).trim().replace(",", "."));
  if (!m) return "";
  const [, sinal, inteiro, dec = ""] = m;
  const milhar = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const decimais = dec.length >= casas ? dec : dec.padEnd(casas, "0");
  return `${sinal}${milhar}${casas > 0 || dec ? "," + decimais : ""}`;
}

/** "1234.5" → "R$ 1.234,50"; ausente → "—". */
export function fmtReais(t: string | null | undefined): string {
  const v = fmtDecimalTexto(t);
  return v ? `R$ ${v}` : "—";
}

/** Soma 1 na última casa de um texto de dígitos («1299» → «1300»), só com texto. */
function maisUmaUltimaCasa(d: string): string {
  const c = d.split("");
  for (let i = c.length - 1; i >= 0; i--) {
    if (c[i] === "9") c[i] = "0";
    else {
      c[i] = String(c[i]!.charCodeAt(0) - 47);
      return c.join("");
    }
  }
  return "1" + c.join("");
}

/** Notação exponencial («5e-7», «1e+21») → decimal plano em texto (só para exibição). */
function semExpoente(t: string): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(t);
  if (!m) return t;
  const [, sinal, inteiro, dec = "", exp] = m;
  const e = Number.parseInt(exp!, 10);
  const digitos = inteiro! + dec;
  const ponto = inteiro!.length + e;
  if (ponto <= 0) return `${sinal}0.${"0".repeat(-ponto)}${digitos}`;
  if (ponto >= digitos.length) return `${sinal}${digitos}${"0".repeat(ponto - digitos.length)}`;
  return `${sinal}${digitos.slice(0, ponto)}.${digitos.slice(ponto)}`;
}

/** EXIBIÇÃO de decimal em BR com `casas` casas («71497.45999999998» → «71.497,46»; «3276581.01» → «3.276.581,01»).
 *  Arredonda (meio-afastado-de-zero) só para mostrar, por texto; zero NUNCA leva sinal («-0.004» → «0,00»);
 *  notação exponencial é expandida («5e-7» → «0,00»). O dado que vai ao servidor nunca passa por aqui. */
export function fmtDecimalExibicao(v: unknown, casas = 2): string {
  if (v == null) return "";
  const m = DECIMAL.exec(semExpoente(String(v).trim().replace(",", ".")));
  if (!m) return "";
  const [, sinal, inteiro, dec = ""] = m;
  let d = inteiro + dec.slice(0, casas).padEnd(casas, "0");
  if (dec.length > casas && dec.charCodeAt(casas) >= 53) d = maisUmaUltimaCasa(d);
  const zero = /^0+$/.test(d);
  const cut = d.length - casas;
  return fmtDecimalTexto(
    `${zero ? "" : sinal}${d.slice(0, cut) || "0"}${casas > 0 ? "." + d.slice(cut) : ""}`,
    casas,
  );
}

/** % de desconto do resumo financeiro (o servidor manda «40.95» = desconto; «-33.33» = acréscimo). O sinal é posto UMA vez:
 *  desconto → «-40,95%», acréscimo → «+33,33%», zero → «0,00%» (sem sinal). */
export function fmtDescontoPct(t: unknown): string {
  const v = fmtDecimalExibicao(t);
  if (!v) return "—";
  if (/^-?0,0+$/.test(v)) return `${v.replace("-", "")}%`;
  return v.startsWith("-") ? `+${v.slice(1)}%` : `-${v}%`;
}

/** «R$ 1.234,50» para exibição de valor vindo como número/texto com casas a mais; ausente → «—». */
export function fmtReaisExibicao(v: unknown): string {
  const t = fmtDecimalExibicao(v);
  return t ? `R$ ${t}` : "—";
}

/** Máscara digitada ("1.234,56" | "5,00" | "12") → texto decimal da API ("1234.56"); vazio/ilegível → undefined. */
export function decimalDeMascara(m: string | null | undefined): string | undefined {
  if (m == null) return undefined;
  const limpo = String(m).trim().replace(/\./g, "").replace(",", ".");
  return DECIMAL.test(limpo) ? limpo : undefined;
}

/** Quantidade ao digitar: dígitos e UMA vírgula, até 3 casas (D-45), sem zeros à esquerda. */
export function maskQuantidade(v: string): string {
  const [int = "", ...resto] = v.replace(/[^\d,]/g, "").split(",");
  const inteiro = int.replace(/^0+(?=\d)/, "").slice(0, 9);
  if (resto.length === 0) return inteiro;
  return `${inteiro || "0"},${resto.join("").slice(0, 3)}`;
}

/** Instante ISO → "dd/mm hh:mm" (rótulo do rascunho; sem fuso exótico, só apresentação). */
export function fmtQuando(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** "12.000" → "12" | "1.500" → "1,5": quantidade legível, só texto (sem zeros finais). */
export function qtdLegivel(t: string | null | undefined): string {
  if (t == null) return "";
  const s = String(t).trim();
  if (!DECIMAL.test(s)) return "";
  return (s.includes(".") ? s.replace(/\.?0+$/, "") : s).replace(".", ",");
}

/** Código numérico de cadastro (cliente, indústria) a partir do texto da tela. NÃO é valor monetário. */
export function codigoNumerico(t: string): number {
  return Number.parseInt(t, 10);
}

/** Hoje (`AAAA-MM-DD`) no fuso do Brasil: só o `max` do campo de data; quem decide a faixa válida é o servidor (D-44). */
export function hojeIso(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(agora);
}
