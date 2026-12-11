/**
 * Opções do CORS (F10e-4, ressalva 3): ADITIVO — só expõe ao navegador os cabeçalhos que a tela do envio lê do PDF
 * (`X-Conferencia`, código de conferência do rodapé; `Content-Disposition`, nome do arquivo). Nenhuma origem, método ou
 * cabeçalho de requisição foi afrouxado: o resto segue como o padrão do pacote `cors`.
 */
export const corsOptions = {
  exposedHeaders: ["X-Conferencia", "Content-Disposition"],
};
