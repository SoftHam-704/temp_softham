import { clienteForm, freteDaFicha } from "@/lib/forms/ClienteForm";
import { maskCEP, maskPhoneBR } from "@/lib/br-format";

/* ============================================================
   Ficha do cliente para IMPRESSÃO — Raspa R1 (30/11/2026). Porte do «Imprimir ficha completa» do V1
   (`ClientesPage.tsx` buildFichaHtml): Dados cadastrais · Endereço · Contato · Contatos/pessoas · Indústrias vinculadas
   · Observação do pedido. Esta é a parte sem tela: transforma o que o servidor devolveu (`GET /clients/:id`,
   `/contacts`, `/industries`) nos blocos da folha. Nada é calculado; só formatado (CNPJ, CEP, telefone, DD/MM).

   Ajustes do Rito: o V1 abria um pop-up com HTML montado por concatenação e fonte de 9–11 px; aqui a folha é o papel
   da casa (`FinImpressao`, ≥ 12 px) e o texto é texto (React escapa). Ganhou: cobrança (se houver), transportadora e
   código do cliente na indústria, que já estavam no vínculo.
   ============================================================ */

export type Campo = [rotulo: string, valor: string];
export type FichaImpressa = {
  titulo: string;
  codigo: string;
  situacao: "Ativo" | "Inativo";
  cadastrais: Campo[];
  endereco: Campo[];
  contato: Campo[];
  cobranca: Campo[];
  contatos: {
    nome: string;
    funcao: string;
    telefone: string;
    email: string;
    aniversario: string;
  }[];
  industrias: {
    industria: string;
    tabela: string;
    prazo: string;
    frete: string;
    canal: string;
    comprador: string;
    transportadora: string;
    codigoNaIndustria: string;
  }[];
  observacao: string;
};

type Bruto = Record<string, unknown>;
const t = (v: unknown) => (v == null ? "" : String(v).trim());
const dataBR = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};
const fone = (v: unknown) => (t(v) ? maskPhoneBR(t(v)) : "");
const frete = (v: unknown) => {
  const f = freteDaFicha(t(v));
  return f === "C" ? "CIF" : f === "F" ? "FOB" : f;
};
const canal = (v: unknown) =>
  t(v) === "distribuidor" ? "Distribuidor" : t(v) === "varejo" ? "Varejo" : t(v);
const doisDigitos = (n: unknown) => String(Number(n)).padStart(2, "0");

export function montarFichaImpressa(
  cliente: Bruto,
  contatos: Bruto[],
  industrias: Bruto[],
  nomeVendedor: string,
): FichaImpressa {
  const c = clienteForm.fromApi(cliente);
  const cidadeUf = [c.cidade, c.uf].filter(Boolean).join(" / ");
  return {
    titulo: c.nomeReduzido || c.razao,
    codigo: c.id,
    situacao: c.status === "ativo" ? "Ativo" : "Inativo",
    cadastrais: [
      ["Razão social", c.razao],
      ["Nome fantasia", c.fantasia],
      ["CNPJ / CPF", c.cnpj],
      ["Inscrição estadual", c.inscricao],
      ["Rede de lojas", c.redeLoja],
      ["Data de abertura", c.dtAbertura ? dataBR(c.dtAbertura) : ""],
      ["SUFRAMA", c.suframa],
      ["Vendedor", nomeVendedor],
    ],
    endereco: [
      ["Logradouro", [c.endereco, c.numero].filter(Boolean).join(", ")],
      ["Complemento", c.complemento],
      ["Bairro", c.bairro],
      ["Cidade / UF", cidadeUf],
      ["CEP", c.cep ? maskCEP(c.cep) : ""],
      ["GPS", c.latitude && c.longitude ? `${c.latitude}, ${c.longitude}` : ""],
    ],
    contato: [
      ["Telefone 1", fone(c.telefone)],
      ["Telefone 2", fone(c.fone2)],
      ["WhatsApp", fone(c.whatsapp)],
      ["E-mail", c.email],
      ["E-mail NF-e", c.emailNfe],
      ["E-mail financeiro", c.emailFinanc],
    ],
    /* cobrança só entra se houver algo (no V1 não saía; vazio não ocupa papel) */
    cobranca: [
      ["Endereço", c.endCob],
      ["Bairro", c.baiCob],
      ["Cidade / UF", [c.cidCob, c.ufCob].filter(Boolean).join(" / ")],
      ["CEP", c.cepCob ? maskCEP(c.cepCob) : ""],
    ].filter(([, v]) => v) as Campo[],
    contatos: contatos.map((k) => ({
      nome: t(k.ani_nome),
      funcao: t(k.ani_funcao),
      telefone: fone(k.ani_fone),
      email: t(k.ani_email),
      aniversario:
        Number(k.ani_diaaniv) >= 1 && Number(k.ani_mes) >= 1 && Number(k.ani_mes) <= 12
          ? `${doisDigitos(k.ani_diaaniv)}/${doisDigitos(k.ani_mes)}`
          : "",
    })),
    industrias: industrias.map((i) => ({
      industria: t(i.industria_nome),
      tabela: t(i.cli_tabela),
      prazo: t(i.cli_prazopg),
      frete: frete(i.cli_frete),
      canal: canal(i.cli_canal),
      comprador: t(i.cli_comprador),
      transportadora: t(i.transportadora_nome),
      codigoNaIndustria: t(i.cli_codcliind),
    })),
    observacao: c.obsPedido.trim(),
  };
}
