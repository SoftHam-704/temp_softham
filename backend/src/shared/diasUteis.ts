/**
 * Dias úteis — a RÉGUA ÚNICA da casa (D-PF-02, Hamilton, 25/11/2026: "dia útil desconta feriado nacional, no sistema
 * todo").
 *
 * A régua MORA no motor do BI (`modules/bi/motor/rotinas/diasUteis.ts`): o motor é espelhado byte a byte no frontend
 * (D-12 do war game bi-janela-mdi) e não pode importar de `shared/`, então a conta foi para dentro dele e este arquivo só a
 * reexporta (decisão pós-F1 do Fechamento, 25/11/2026, opção (a) de `war-games/plano-fechamento/outputs/F1.md` §4). Uma
 * conta na casa inteira: IRIS, Fechamento, aba Metas e Mapa de Metas, no servidor e na tela. A explicação da régua
 * (feriados, as duas perguntas `diasUteisRestantes` × `diasUteisDepoisDe`) está lá.
 */
export {
  contarDiasUteis,
  diaDoEnesimoDiaUtil,
  diasUteisDepoisDe,
  diasUteisRestantes,
  ehDiaUtil,
  feriadoNacional,
  feriadosNacionais,
  pascoa,
  REGUA_DE_DIAS_UTEIS,
  ultimoDiaDoMes,
  type FeriadoNacional,
} from "../modules/bi/motor/rotinas/diasUteis";
