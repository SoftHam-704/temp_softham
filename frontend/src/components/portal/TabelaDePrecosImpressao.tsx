import { type TabelaDePrecos } from "./portalApi";

/** Só imagem embutida e de formato comum (nunca SVG nem endereço externo): o servidor entrega o logotipo como data URI. */
function logoSeguro(l: string | null): string | null {
  return l && /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(l) ? l : null;
}

/** Linha de endereço do representante (só texto do cadastro). */
function enderecoDe(r: NonNullable<TabelaDePrecos["representante"]>): string {
  return [r.endereco, r.bairro, [r.cidade, r.uf].filter(Boolean).join("/"), r.cep]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Tabela de preços para IMPRIMIR / SALVAR EM PDF (o diálogo de impressão do navegador, sem biblioteca nova).
 * Fica escondida na tela e é a ÚNICA coisa visível ao imprimir (`@media print` em portal.css). Todo valor é o texto pronto
 * do servidor (`preco_txt`, `lista_txt`); nenhuma conta aqui.
 */
export function TabelaDePrecosImpressao({ dados }: { dados: TabelaDePrecos }) {
  const rep = dados.representante;
  const logoRep = logoSeguro(rep?.logotipo ?? null);
  const logoInd = logoSeguro(dados.industria.logotipo);
  const quando = new Date(dados.gerado_em);
  const grupos: { nome: string; itens: TabelaDePrecos["itens"] }[] = [];
  for (const i of dados.itens) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.nome === i.grupo) ultimo.itens.push(i);
    else grupos.push({ nome: i.grupo, itens: [i] });
  }
  return (
    <div className="pl-impressao pl-doc" data-testid="impressao">
      <div className="pl-doc-cab">
        <div>
          {logoRep && <img src={logoRep} alt="" />}
          <div>
            <strong>{rep?.nome ?? "Seu representante"}</strong>
          </div>
          {rep && <div>{enderecoDe(rep)}</div>}
          {rep?.fones && <div>{rep.fones}</div>}
        </div>
        <div style={{ textAlign: "right" }}>
          {logoInd && <img src={logoInd} alt="" />}
          <div>
            <strong>{dados.industria.razao_social ?? dados.industria.nome}</strong>
          </div>
        </div>
      </div>
      <h1>Tabela de preços · {dados.industria.nome}</h1>
      <div>
        Preparada para <strong>{dados.cliente?.nome}</strong>
        {dados.politica.tabela ? ` · Tabela ${dados.politica.tabela}` : ""}
        {dados.politica.descontos.length > 0
          ? ` · Descontos ${dados.politica.descontos.join(" + ")}`
          : ""}
      </div>
      <div style={{ marginBottom: 8 }}>
        Gerada em {quando.toLocaleDateString("pt-BR")}. Preços já com a sua condição; sujeitos a
        alteração.
      </div>
      <table>
        <thead>
          <tr>
            <th>Código</th>
            <th>Descrição</th>
            <th className="pl-d">Emb.</th>
            <th className="pl-d">Lista</th>
            <th className="pl-d">Seu preço</th>
          </tr>
        </thead>
        <tbody>
          {grupos.map((g) => (
            <GrupoDaTabela key={g.nome} nome={g.nome} itens={g.itens} />
          ))}
        </tbody>
      </table>
      {dados.truncado && <p>Lista parcial: peça ao seu representante a tabela completa.</p>}
      {dados.sem_preco > 0 && (
        <p>
          {dados.sem_preco} {dados.sem_preco === 1 ? "produto fica" : "produtos ficam"} de fora por
          não ter preço na sua tabela.
        </p>
      )}
    </div>
  );
}

function GrupoDaTabela({ nome, itens }: { nome: string; itens: TabelaDePrecos["itens"] }) {
  return (
    <>
      <tr className="pl-grupo">
        <td colSpan={5}>{nome}</td>
      </tr>
      {itens.map((i) => (
        <tr key={i.codigo}>
          <td>{i.codigo}</td>
          <td>{i.nome}</td>
          <td className="pl-d">{i.embalagem ?? ""}</td>
          <td className="pl-d">{i.lista_txt}</td>
          <td className="pl-d">
            <strong>{i.preco_txt}</strong>
          </td>
        </tr>
      ))}
    </>
  );
}
