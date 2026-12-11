import { api } from "@/lib/api";

/* ============================================================
   E-mails (Envio em massa + Central) — chamadas e regras de TELA. Quem decide o destinatário, o endereço, o limite e o
   envio é o servidor (`/emails/*`); aqui só se monta a lista escolhida, se divide em partes do tamanho que o servidor
   aceita e se resume o que ele respondeu.
   ============================================================ */

export type FiltroEmail = "carteira" | "area" | "aniversariantes" | "industria" | "prospeccao";

export const FILTROS_EMAIL: { id: FiltroEmail; rotulo: string; dica: string }[] = [
  { id: "carteira", rotulo: "Minha carteira", dica: "Clientes ativos com e-mail" },
  { id: "area", rotulo: "Área de atuação", dica: "Clientes marcados nas áreas" },
  { id: "aniversariantes", rotulo: "Aniversários", dica: "Contatos que fazem aniversário" },
  { id: "industria", rotulo: "Compraram da indústria", dica: "Já compraram dela" },
  { id: "prospeccao", rotulo: "Prospecção", dica: "Marcados para prospectar" },
];

export type Destinatario = {
  chave: string;
  tipo: "cliente" | "contato";
  id: number;
  nome: string;
  cliente: string;
  email: string;
  cidade: string;
  uf: string;
};

export type OpcoesEmail = {
  areas: { id: number; nome: string }[];
  industrias: { id: number; nome: string }[];
  liberado: boolean;
  maxPorChamada: number;
  maxPorHora: number;
  anexoMaxBytes: number;
};

export type ResultadoEnvio = {
  chave: string;
  estado: "enviado" | "recusado" | "incerto" | "nao_tentado" | "fora";
  codigo?: string;
  texto?: string;
};

export type AnexoEmail = { nome: string; tipo: string; conteudo: string; bytes: number };

/** Divide a lista escolhida em partes do tamanho que o servidor aceita por chamada (ordem preservada). */
export function emPartes<T>(lista: T[], tamanho: number): T[][] {
  if (tamanho <= 0) return [lista];
  const out: T[][] = [];
  for (let i = 0; i < lista.length; i += tamanho) out.push(lista.slice(i, i + tamanho));
  return out;
}

/** Contagem por desfecho (o que a tela mostra ao fim do envio). */
export function resumirResultado(r: ResultadoEnvio[]): Record<ResultadoEnvio["estado"], number> {
  const c = { enviado: 0, recusado: 0, incerto: 0, nao_tentado: 0, fora: 0 };
  for (const x of r) c[x.estado]++;
  return c;
}

export const ROTULO_ESTADO: Record<ResultadoEnvio["estado"], string> = {
  enviado: "enviado",
  recusado: "recusado pelo servidor",
  incerto: "sem confirmação (confira)",
  nao_tentado: "não tentado",
  fora: "fora da carteira / sem e-mail",
};

export async function lerOpcoes(): Promise<OpcoesEmail> {
  return (await api.get("/emails/opcoes")).data.data as OpcoesEmail;
}

export async function listarDestinatarios(
  filtro: FiltroEmail,
  p: Record<string, string>,
): Promise<{ data: Destinatario[]; semEmailValido: number }> {
  const { data } = await api.get("/emails/destinatarios", { params: { filtro, ...p } });
  return { data: data.data as Destinatario[], semEmailValido: Number(data.semEmailValido ?? 0) };
}

export async function enviarParte(corpo: {
  assunto: string;
  mensagem: string;
  destinatarios: string[];
  anexos: { nome: string; tipo: string; conteudo: string }[];
}): Promise<{ simulado: boolean; resultado: ResultadoEnvio[] }> {
  return (await api.post("/emails/enviar", corpo)).data.data;
}

/** Arquivo → base64 (sem o prefixo `data:`), para o corpo JSON do envio. */
export function arquivoParaBase64(f: File): Promise<AnexoEmail> {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => {
      const t = String(r.result ?? "");
      ok({
        nome: f.name,
        tipo: f.type || "application/octet-stream",
        conteudo: t.slice(t.indexOf(",") + 1),
        bytes: f.size,
      });
    };
    r.onerror = () => falha(r.error);
    r.readAsDataURL(f);
  });
}

/* ----------------------------- Central ----------------------------- */

export type EstadoCentral = {
  liberada: boolean;
  ativa: boolean;
  configurada: boolean;
  servidor: string | null;
  porta: number | null;
  conta: string | null;
};

export type ResumoEmail = {
  uid: number;
  de: string;
  deNome: string;
  assunto: string;
  data: string | null;
  lida: boolean;
  tamanho: number;
  temAnexo: boolean;
  cliente: { id: number; nome: string } | null;
};

export type EmailLido = ResumoEmail & {
  texto: string;
  anexos: { indice: number; nome: string; tipo: string; tamanho: number }[];
};

/** O que falta para a Central abrir, em palavras (null = pode abrir). Mesma ordem das recusas do servidor. */
export function motivoCentralFechada(e: EstadoCentral | undefined): string | null {
  if (!e) return null;
  if (!e.liberada) return "A Central de E-mails ainda não está liberada para a sua empresa.";
  if (!e.ativa)
    return "A Central está desligada no seu usuário. Ligue em Parâmetros › Central de e-mails (IMAP).";
  if (!e.configurada) return "Falta o servidor, a conta ou a senha do seu e-mail em Parâmetros.";
  return null;
}

export const tamanhoLegivel = (b: number): string =>
  b >= 1024 * 1024
    ? `${(b / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(b / 1024))} KB`;
