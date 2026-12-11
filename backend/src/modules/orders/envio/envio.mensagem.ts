/**
 * ASSUNTO E CORPO DO E-MAIL DO PEDIDO (F10e-3, spec §5.6). Montados no SERVIDOR, só com os TEXTOS da fotografia do documento
 * (os mesmos que vão no PDF): nada aqui calcula ou formata dinheiro, e nada de comissão/percentual do REP (RN-ENV-P4).
 * O REP pode trocar assunto e mensagem na tela; os dados do documento (PDF anexo, conferência) não mudam.
 */
import type { DocumentoDoPedido } from "../documento/documento.service";

const um = (t: string): string => t.replace(/[\r\n]+/g, " ").trim();

export function montarAssunto(d: DocumentoDoPedido): string {
  const f = d.montado.fotografia;
  const c = d.dados.cliente;
  const cliente =
    um(c?.cli_nomred ?? "") || um(c?.cli_nome ?? "") || f.cliente.nome;
  const cidade = um(c?.cli_cidade ?? "");
  const uf = um(c?.cli_uf ?? "");
  const onde = cidade !== "" ? ` (${cidade}${uf !== "" ? `/${uf}` : ""})` : "";
  const oc = f.meta.find(([r]) => r === "Pedido do cliente (OC)")?.[1] ?? "—";
  const base = `${f.titulo} nº ${f.numero} — ${cliente}${onde} — ${um(f.rep.nome)}`;
  return (oc !== "—" ? `${base} — OC ${oc}` : base).slice(0, 200);
}

export function montarCorpo(d: DocumentoDoPedido, enviadoPor: string): string {
  const f = d.montado.fotografia;
  const meta = (r: string): string => f.meta.find(([k]) => k === r)?.[1] ?? "—";
  const total = (re: RegExp): string | null => {
    const t = f.totais.filter((x) => !x.alerta && re.test(x.rotulo));
    return t.length > 0
      ? `${t[t.length - 1]!.rotulo}: ${t[t.length - 1]!.valor}`
      : null;
  };
  const linhas: (string | null)[] = [
    "Prezados,",
    "",
    `Segue em anexo o ${f.titulo.toLowerCase()} nº ${f.numero} (PDF).`,
    "",
    `Pedido nº: ${f.numero}`,
    `Nº na indústria: ${meta("Nº na indústria")}`,
    `Pedido do cliente (OC): ${meta("Pedido do cliente (OC)")}`,
    `Data do pedido: ${meta("Data do pedido")}`,
    `Cliente: ${f.cliente.nome}`,
    ...f.cliente.linhas.filter((l) => /CNPJ|CPF/.test(l)).map((l) => l),
    total(/^Total líquido$/),
    total(/^Total com /),
    `Pagamento: ${meta("Pagamento")}`,
    `Frete: ${meta("Frete")}`,
    f.transportadora ? `Transportadora: ${f.transportadora.nome}` : null,
    f.observacao ? `${f.observacao_titulo}: ${um(f.observacao)}` : null,
    "",
    `Código de conferência do documento: ${d.montado.conferencia}`,
    "",
    "A numeração do pedido é única: se receber mais de uma mensagem com o mesmo número, é o mesmo pedido.",
    "Por favor, confirme o recebimento respondendo esta mensagem.",
    "",
    `Enviado por ${um(enviadoPor)} — RepOne`,
  ];
  return linhas.filter((l): l is string => l !== null).join("\n");
}

/**
 * Corpo da CÓPIA AO CLIENTE (Raspa R2): e-mail SEPARADO, só depois de a indústria aceitar o pedido. Fala com o cliente (não
 * com a indústria) e NÃO leva o código de conferência como ordem de confirmação: o PDF é o mesmo que a indústria recebeu.
 * Só textos da fotografia (nenhum dinheiro calculado aqui); nada de percentual do REP (lei VENDAS).
 */
export function montarCorpoCopiaCliente(
  d: DocumentoDoPedido,
  enviadoPor: string,
): string {
  const f = d.montado.fotografia;
  const meta = (r: string): string => f.meta.find(([k]) => k === r)?.[1] ?? "—";
  const total = f.totais.filter(
    (x) => !x.alerta && /^Total líquido$/.test(x.rotulo),
  );
  const linhas: (string | null)[] = [
    "Prezados,",
    "",
    `Segue em anexo, para o seu controle, a cópia do ${f.titulo.toLowerCase()} nº ${f.numero} enviado à indústria ${um(f.industria.nome)}.`,
    "",
    `Pedido nº: ${f.numero}`,
    `Data do pedido: ${meta("Data do pedido")}`,
    `Pedido do cliente (OC): ${meta("Pedido do cliente (OC)")}`,
    total.length > 0
      ? `${total[total.length - 1]!.rotulo}: ${total[total.length - 1]!.valor}`
      : null,
    `Pagamento: ${meta("Pagamento")}`,
    `Frete: ${meta("Frete")}`,
    "",
    `Código de conferência do documento: ${d.montado.conferencia}`,
    "",
    "Esta é uma cópia informativa; qualquer dúvida, responda esta mensagem.",
    "",
    `Enviado por ${um(enviadoPor)} — RepOne`,
  ];
  return linhas.filter((l): l is string => l !== null).join("\n");
}

/**
 * Texto pronto do WhatsApp (F10e-4, spec §2.4): montado AQUI, com os textos da fotografia (a tela não monta texto nem formata
 * dinheiro). SEM link e SEM token: o PDF o REP anexa no próprio WhatsApp.
 */
export function montarTextoWhatsApp(d: DocumentoDoPedido): string {
  const f = d.montado.fotografia;
  const meta = (r: string): string => f.meta.find(([k]) => k === r)?.[1] ?? "—";
  const total = f.totais.find(
    (x) => !x.alerta && /^Total líquido$/.test(x.rotulo),
  );
  const linhas: (string | null)[] = [
    `${f.titulo} nº ${f.numero} — ${f.industria.nome}`,
    `Cliente: ${f.cliente.nome}`,
    meta("Pedido do cliente (OC)") !== "—"
      ? `OC: ${meta("Pedido do cliente (OC)")}`
      : null,
    total ? `${total.rotulo}: ${total.valor}` : null,
    `Conferência: ${d.montado.conferencia}`,
    "",
    "O PDF do pedido segue em anexo.",
  ];
  return linhas.filter((l): l is string => l !== null).join("\n");
}
