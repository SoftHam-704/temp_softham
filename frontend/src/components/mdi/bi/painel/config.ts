/**
 * Interruptores do painel no navegador. A fonte da verdade de cada recurso é o SERVIDOR (`/bi/painel/capacidades` e as
 * variáveis do backend); estes aqui só mostram ou escondem a porta de entrada na tela.
 *
 * `PECA_EM_PORTUGUES`: a pergunta em português é a F4. Desligada, a barra de pergunta mostra as sugestões e não aceita
 * texto livre. Ligar exige `VITE_BI_PECA_EM_PORTUGUES=1` no build E `BI_PECA_EM_PORTUGUES=1` no servidor.
 */
export const PECA_EM_PORTUGUES: boolean = import.meta.env["VITE_BI_PECA_EM_PORTUGUES"] === "1";
