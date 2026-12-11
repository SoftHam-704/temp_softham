/**
 * `Cartao.aplicacao` — PURO. Cada construtor parte do que o cartão de fato recebe no `onde()` e declara, campo a campo
 * do filtro global, o que valeu e o que ficou de fora (com o motivo). As regras (PLANO R1..R5) vivem aqui, num lugar só.
 */
import type { AplicacaoDoFiltro } from "../filtros/aplicar";
import { NOTA_VENDEDOR_CARTEIRA, NOTA_VENDEDOR_RANKING } from "./equipe";
import type { Escopo } from "./escopo";
import type { AplicacaoDoCartao } from "./tipos";

const PERIODO = ["anos", "meses"] as const;
const temPeriodo = (esc: Escopo, k: (typeof PERIODO)[number]) => !!esc.filtro[k]?.length;

/** Cartão ancorado ao recorte (R2): dimensões + período valem. Sem período no filtro, o recorte é o padrão (R1). */
export function aplicacaoRecorte(esc: Escopo): AplicacaoDoCartao {
  return {
    aplicados: [...esc.camposDeDimensao, ...PERIODO.filter((k) => temPeriodo(esc, k))],
    ignorados: [],
    periodo: "recorte",
    rotuloPeriodo: esc.rotulos.periodo,
  };
}

/** Cartão de janela fixa (R3): dimensões valem; anos/meses ficam de fora e o cartão diz qual é a janela dele. */
export function aplicacaoJanelaFixa(esc: Escopo, janela: string): AplicacaoDoCartao {
  return {
    aplicados: [...esc.camposDeDimensao],
    ignorados: PERIODO.filter((k) => temPeriodo(esc, k)).map((filtro) => ({
      filtro,
      motivo: `Não afetado pelo período: ${janela}`,
    })),
    periodo: "janela fixa",
    rotuloPeriodo: janela,
  };
}

/**
 * Carteira de clientes (aba Equipe): janela FIXA (dias de inatividade e meses da base, em `pisos.ts`). Dimensões valem como recorte das compras; o vendedor
 * do filtro é o DONO DA CARTEIRA (dito na nota); anos/meses ficam de fora (R3).
 */
export function aplicacaoCarteira(esc: Escopo, janela: string): AplicacaoDoCartao {
  const base = aplicacaoJanelaFixa(esc, janela);
  return esc.filtro.vendedor?.length
    ? { ...base, notas: [{ filtro: "vendedor", nota: NOTA_VENDEDOR_CARTEIRA }] }
    : base;
}

/** Ranking de vendedores (aba Equipe): recorte do período; o vendedor do filtro é o AUTOR do pedido (dito na nota). */
export function aplicacaoRanking(esc: Escopo): AplicacaoDoCartao {
  const base = aplicacaoRecorte(esc);
  return esc.filtro.vendedor?.length
    ? { ...base, notas: [{ filtro: "vendedor", nota: NOTA_VENDEDOR_RANKING }] }
    : base;
}

/** Metas (R4): ano principal + meses e SÓ o filtro de indústria; o resto "não se aplica", por escrito. */
export function aplicacaoMetas(esc: Escopo): AplicacaoDoCartao {
  const f = esc.filtro;
  const ignorados: AplicacaoDoCartao["ignorados"] = [];
  for (const k of ["cliente", "vendedor", "uf", "rede", "linha"] as const)
    if (f[k]?.length)
      ignorados.push({ filtro: k, motivo: "não se aplica: a meta é por indústria e por mês" });
  const meses = f.meses?.length ? f.meses : null;
  return {
    aplicados: [
      ...(f.industria?.length ? ["industria"] : []),
      ...(f.anos?.length ? ["anos"] : []),
      ...(meses ? ["meses"] : []),
    ],
    ignorados,
    periodo: "recorte",
    // Com dois anos, a meta usa só o principal: o ano-base não tem meta para comparar (dito aqui, não calado).
    rotuloPeriodo:
      `${esc.anoDasMetas}${meses ? " (meses selecionados)" : ""}` +
      ((f.anos?.length ?? 0) > 1
        ? `; o ano-base ${esc.recorte.anoBase} não se aplica às metas`
        : ""),
  };
}

/** Meta da aba Hoje: fixa no mês aberto ("dados até"); só a indústria vale — anos/meses do filtro ficam de fora, por escrito. */
export function aplicacaoMetasDoMesAberto(esc: Escopo, janela: string): AplicacaoDoCartao {
  const base = aplicacaoJanelaFixa(esc, janela);
  const ignorados = [...base.ignorados];
  for (const k of ["cliente", "vendedor", "uf", "rede", "linha"] as const)
    if (esc.filtro[k]?.length)
      ignorados.push({ filtro: k, motivo: "não se aplica: a meta é por indústria e por mês" });
  return {
    ...base,
    aplicados: esc.filtro.industria?.length ? ["industria"] : [],
    ignorados,
  };
}

/**
 * Projeção da meta (R4): só indústria e ano valem. A projeção é do ANO inteiro (meses fechados + perfil do mês aberto):
 * qualquer seleção de meses "não se aplica", por escrito; cliente/vendedor/UF/rede/linha também (a meta é por indústria).
 */
export function aplicacaoProjecao(esc: Escopo): AplicacaoDoCartao {
  const f = esc.filtro;
  const base = aplicacaoMetas(esc);
  const ignorados = [...base.ignorados];
  if (f.meses?.length)
    ignorados.push({
      filtro: "meses",
      motivo: "não se aplica: a projeção é do ano inteiro (meses fechados e perfil do mês aberto)",
    });
  return {
    ...base,
    aplicados: base.aplicados.filter((k) => k !== "meses"),
    ignorados,
    rotuloPeriodo: `${esc.anoDasMetas}${
      (f.anos?.length ?? 0) > 1 ? `; o ano-base ${esc.recorte.anoBase} não se aplica às metas` : ""
    }`,
  };
}

/** Cartão sem aplicação possível: tudo o que veio no filtro fica ignorado com o mesmo motivo (R5: meses salteados). */
export function aplicacaoNaoSeAplica(esc: Escopo, motivo: string): AplicacaoDoCartao {
  const campos = [...esc.camposDeDimensao, ...PERIODO.filter((k) => temPeriodo(esc, k))];
  return {
    aplicados: [],
    ignorados: campos.map((filtro) => ({ filtro, motivo })),
    periodo: "não se aplica",
  };
}

/** De uma `ChartSpec` filtrada por `aplicarFiltroGlobal`: o que chegou ao `onde()` é o que foi declarado lá. */
export function aplicacaoDeSpec(esc: Escopo, ap: AplicacaoDoFiltro): AplicacaoDoCartao {
  return {
    aplicados: [...ap.aplicados],
    ignorados: ap.ignorados.map((x) => ({ filtro: x.campo, motivo: x.motivo })),
    periodo: "recorte",
    rotuloPeriodo: esc.rotulos.periodo,
  };
}
