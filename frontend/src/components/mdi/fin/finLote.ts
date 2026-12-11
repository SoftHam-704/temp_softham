/* ============================================================
   finLote — lógica PURA do Lançamento em Lote (FIN parte B, 03/11/2026).
   O "lote" do V1 (LancamentoLoteModal) NÃO grava várias contas: gera UMA conta com N parcelas iguais (aluguel,
   mensalidade, financiamento...) e a envia, de uma vez, para a rota de criação que já existe (POST /contas-pagar|receber,
   em UMA transação no servidor: ou grava a conta e todas as parcelas, ou nada). Esta lógica só calcula a PRÉVIA e valida
   cada linha ANTES de qualquer gravação. Tudo em CENTAVOS inteiros.
   Ajustes sobre o V1: datas mensais calculadas a partir do mês-base (o V1 pulava fevereiro quando o dia era 29-31),
   regra de vencimento EXPLÍCITA (mensal/dias) em vez de "dia fixo em branco = 30 dias", plano de contas só com contas
   ANALÍTICAS do tipo certo, validação por linha com relatório de erros, e nada de alert/confirm do navegador.
   ============================================================ */

export const LOTE_MAX_PARCELAS = 120;

export type RegraVenc = { tipo: "mensal"; dia: number } | { tipo: "dias"; intervalo: number };

export type EntradaLote = {
  n: number;
  valorParcelaCentavos: number;
  primeiroVenc: string; // AAAA-MM-DD
  regra: RegraVenc;
};

export type ParcelaLote = { numero_parcela: number; data_vencimento: string; centavos: number };

const dois = (n: number) => String(n).padStart(2, "0");

/** AAAA-MM-DD válido de verdade (rejeita 2026-02-30 e anos de 1 a 3 dígitos digitados pela metade). */
export function dataValida(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const paraISO = (dt: Date) =>
  `${dt.getUTCFullYear()}-${dois(dt.getUTCMonth() + 1)}-${dois(dt.getUTCDate())}`;

/** `baseISO` + `i` meses, no `dia` pedido, preso ao último dia do mês (dia 31 em fevereiro = 28/29). A parcela 0 é a base. */
export function dataMensal(baseISO: string, i: number, dia: number): string {
  if (i === 0) return baseISO;
  const [y, m] = baseISO.split("-").map(Number);
  const alvo = new Date(Date.UTC(y, m - 1 + i, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(Math.max(1, dia), ultimo));
  return paraISO(alvo);
}

/** `baseISO` + `dias` (UTC: sem deslocar por horário de verão). */
export function dataMaisDias(baseISO: string, dias: number): string {
  const [y, m, d] = baseISO.split("-").map(Number);
  return paraISO(new Date(Date.UTC(y, m - 1, d + dias)));
}

/** Gera a prévia. Entrada inválida (n fora de 1..120, data inexistente) devolve lista vazia: quem valida é `validarLote`. */
export function gerarParcelas(e: EntradaLote): ParcelaLote[] {
  const n = Math.trunc(e.n);
  if (!(n >= 1 && n <= LOTE_MAX_PARCELAS) || !dataValida(e.primeiroVenc)) return [];
  const out: ParcelaLote[] = [];
  for (let i = 0; i < n; i++) {
    const data =
      e.regra.tipo === "mensal"
        ? dataMensal(e.primeiroVenc, i, e.regra.dia)
        : dataMaisDias(e.primeiroVenc, i * e.regra.intervalo);
    out.push({ numero_parcela: i + 1, data_vencimento: data, centavos: e.valorParcelaCentavos });
  }
  return out;
}

export type ErroLote = {
  /** 0 = erro do lote como um todo; 1..N = número da parcela */
  linha: number;
  campo: "favorecido" | "parcelas" | "valor" | "vencimento" | "regra" | "descricao";
  msg: string;
};

export type DadosLote = {
  favorecidoId: string;
  descricao: string;
  regra: RegraVenc;
  n: number;
  valorParcelaCentavos: number;
  primeiroVenc: string;
};

/**
 * Valida o lote INTEIRO e cada parcela. `erros` bloqueiam a gravação; `avisos` pedem atenção e não bloqueiam
 * (parcela já vencida: pode ser lançamento atrasado de propósito). Nada parcial: se há erro, nada é enviado.
 */
export function validarLote(
  dados: DadosLote,
  parcelas: readonly ParcelaLote[],
  hojeISO: string,
): { erros: ErroLote[]; avisos: string[] } {
  const erros: ErroLote[] = [];
  const avisos: string[] = [];
  if (!dados.favorecidoId)
    erros.push({ linha: 0, campo: "favorecido", msg: "Escolha o favorecido." });
  if (!dados.descricao.trim())
    erros.push({ linha: 0, campo: "descricao", msg: "Informe a descrição." });
  if (!(Number.isInteger(dados.n) && dados.n >= 1 && dados.n <= LOTE_MAX_PARCELAS))
    erros.push({
      linha: 0,
      campo: "parcelas",
      msg: `Número de parcelas de 1 a ${LOTE_MAX_PARCELAS}.`,
    });
  if (!(dados.valorParcelaCentavos > 0))
    erros.push({ linha: 0, campo: "valor", msg: "O valor da parcela deve ser maior que zero." });
  if (!dataValida(dados.primeiroVenc))
    erros.push({ linha: 0, campo: "vencimento", msg: "Primeiro vencimento inválido." });
  if (dados.regra.tipo === "mensal" && !(dados.regra.dia >= 1 && dados.regra.dia <= 31))
    erros.push({ linha: 0, campo: "regra", msg: "Dia do vencimento de 1 a 31." });
  if (
    dados.regra.tipo === "dias" &&
    !(Number.isInteger(dados.regra.intervalo) && dados.regra.intervalo >= 1)
  )
    erros.push({ linha: 0, campo: "regra", msg: "Intervalo em dias deve ser 1 ou mais." });

  if (erros.length === 0 && parcelas.length !== dados.n)
    erros.push({
      linha: 0,
      campo: "parcelas",
      msg: "A prévia não corresponde ao número de parcelas.",
    });

  let anterior = "";
  for (const p of parcelas) {
    if (!dataValida(p.data_vencimento)) {
      erros.push({ linha: p.numero_parcela, campo: "vencimento", msg: "Data inválida." });
    } else {
      const ano = Number(p.data_vencimento.slice(0, 4));
      if (ano < 2000 || ano > 2100)
        erros.push({ linha: p.numero_parcela, campo: "vencimento", msg: `Ano ${ano} improvável.` });
      if (anterior && p.data_vencimento < anterior)
        erros.push({
          linha: p.numero_parcela,
          campo: "vencimento",
          msg: "Vencimento anterior ao da parcela anterior.",
        });
      anterior = p.data_vencimento;
    }
    if (!(Number.isInteger(p.centavos) && p.centavos > 0))
      erros.push({
        linha: p.numero_parcela,
        campo: "valor",
        msg: "Valor deve ser maior que zero.",
      });
  }
  const vencidas = parcelas.filter(
    (p) => dataValida(p.data_vencimento) && p.data_vencimento < hojeISO,
  ).length;
  if (vencidas > 0)
    avisos.push(
      `${vencidas} parcela${vencidas === 1 ? "" : "s"} já vence${vencidas === 1 ? "u" : "ram"} (antes de hoje).`,
    );
  return { erros, avisos };
}

export const totalCentavos = (parcelas: readonly ParcelaLote[]) =>
  parcelas.reduce((s, p) => s + p.centavos, 0);

/** Corpo do POST: o MESMO formato da "Nova conta" (parcelas explícitas; o servidor soma o valor_total e grava tudo numa transação). */
export function montarPayload(args: {
  descricao: string;
  documento: string;
  observacoes: string;
  emissao: string;
  favIdField: string;
  favId: string;
  plano: string;
  centro: string;
  parcelas: readonly ParcelaLote[];
}) {
  const parc = args.parcelas.map((p) => ({
    numero_parcela: p.numero_parcela,
    data_vencimento: p.data_vencimento,
    valor: p.centavos / 100,
  }));
  return {
    descricao: args.descricao.trim(),
    valor_total: totalCentavos(args.parcelas) / 100,
    numero_documento: args.documento.trim() || null,
    data_emissao: args.emissao,
    data_vencimento: parc[0].data_vencimento,
    [args.favIdField]: args.favId ? Number(args.favId) : null,
    id_plano_contas: args.plano ? Number(args.plano) : null,
    id_centro_custo: args.centro ? Number(args.centro) : null,
    observacoes: args.observacoes.trim() || null,
    parcelas: parc,
  };
}

/* ————————————————— plano de contas: só contas ANALÍTICAS do tipo certo ————————————————— */
type PlanoLike = {
  id: number;
  codigo?: string | null;
  id_pai?: number | null;
  tipo?: string | null;
  descricao?: string;
};

/** Conta ANALÍTICA = folha (ninguém a tem como pai, nem por `id_pai` nem por código hierárquico "1.1" → "1.1.01"). */
export function planosLancaveis<T extends PlanoLike>(planos: readonly T[], tipo: "R" | "D"): T[] {
  const comFilhos = new Set<number>();
  for (const p of planos) if (p.id_pai != null) comFilhos.add(Number(p.id_pai));
  const codigos = planos.map((p) => p.codigo).filter((c): c is string => !!c);
  return planos.filter((p) => {
    if (p.tipo !== tipo) return false;
    if (comFilhos.has(Number(p.id))) return false;
    if (p.codigo && codigos.some((c) => c !== p.codigo && c.startsWith(p.codigo + ".")))
      return false;
    return true;
  });
}
