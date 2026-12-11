/* ============================================================
   Máscaras e validações para formulários brasileiros
   Todas as funções são puras — seguras para usar em onChange.
   ============================================================ */

export function maskCNPJ(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 14);
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

export function maskPhoneBR(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 10) {
    return d.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{4})(\d)/, "$1-$2");
  }
  return d.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{5})(\d)/, "$1-$2");
}

export function maskCEP(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 8);
  return d.replace(/^(\d{5})(\d)/, "$1-$2");
}

/** Máscara "DD/MM" (dia+mês, SEM ano) ao digitar — ex.: ven_aniversario do
    Vendedor, que no banco é varchar(6) (medição 2026-08-04: nunca guarda
    ano). NÃO é campo de data — um input type="date" produziria "YYYY-MM-DD"
    (10 chars), que não cabe na coluna. Cap de 4 dígitos → "DD/MM" (5 chars),
    dentro do limite. */
export function maskDDMM(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 4);
  return d.replace(/^(\d{2})(\d)/, "$1/$2");
}

export function maskBRL(v: string): string {
  const d = v.replace(/\D/g, "");
  if (!d) return "R$ 0,00";
  const n = Number(d) / 100;
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/* --------- Dinheiro e percentual (regras 1 e 2 do CLAUDE.md) ---------
   O símbolo (R$ / %) é ADORNO do campo (prefix/suffix do FieldDef), nunca
   parte do valor — numBR() dos forms converte "1.234,56" direto. */

/** Máscara de dinheiro ao digitar (estilo centavos): "234567" → "2.345,67". */
export function maskMoneyBR(v: string): string {
  const d = v
    .replace(/\D/g, "")
    .replace(/^0+(?=\d)/, "")
    .slice(0, 15);
  if (!d) return "";
  return (Number(d) / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Máscara de percentual ao digitar — MESMO estilo centavos do dinheiro
    (decisão de Hamilton 2026-07-05: "1500" digitado → "15,00", nunca 1500%). */
export function maskPercentBR(v: string): string {
  const d = v
    .replace(/\D/g, "")
    .replace(/^0+(?=\d)/, "")
    .slice(0, 5); // teto 999,99
  if (!d) return "";
  return (Number(d) / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Formata valor vindo da API ("1500" | "1500.5" | 1500) → "1.500,00"; vazio/0 → "". */
export function fmtMoneyBR(api: unknown): string {
  if (api == null || api === "") return "";
  const n = Number(String(api).replace(",", "."));
  if (!Number.isFinite(n) || n === 0) return "";
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Formata percentual da API → sempre 2 casas ("5" → "5,00"), coerente com a
    máscara centavos (editar um valor carregado continua a digitação natural). */
export function fmtPercentBR(api: unknown): string {
  if (api == null || api === "") return "";
  const n = Number(String(api).replace(",", "."));
  if (!Number.isFinite(n) || n === 0) return "";
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Valida CNPJ com dígitos verificadores. */
export function isValidCNPJ(v: string): boolean {
  const cnpj = v.replace(/\D/g, "");
  if (cnpj.length !== 14) return false;
  if (/^(\d)\1+$/.test(cnpj)) return false;
  const calc = (base: string, weights: number[]) => {
    const sum = base.split("").reduce((acc, n, i) => acc + Number(n) * weights[i], 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = calc(cnpj.slice(0, 12), w1);
  const d2 = calc(cnpj.slice(0, 12) + d1, w2);
  return d1 === Number(cnpj[12]) && d2 === Number(cnpj[13]);
}

/** Valida CPF com dígitos verificadores (rejeita 11 dígitos iguais). */
export function isValidCPF(v: string): boolean {
  const cpf = v.replace(/\D/g, "");
  if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false;
  const dv = (base: string) => {
    const soma = base.split("").reduce((acc, n, i) => acc + Number(n) * (base.length + 1 - i), 0);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(cpf.slice(0, 9));
  const d2 = dv(cpf.slice(0, 9) + d1);
  return d1 === Number(cpf[9]) && d2 === Number(cpf[10]);
}

export function isValidEmail(v: string): boolean {
  if (!v) return true; // opcional
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

export function onlyDigits(v: string): string {
  return v.replace(/\D/g, "");
}

/* --------- ViaCEP --------- */

export type ViaCepAddress = {
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
};

export async function fetchViaCep(cep: string): Promise<ViaCepAddress | null> {
  const d = onlyDigits(cep);
  if (d.length !== 8) return null;
  try {
    const res = await fetch(`https://viacep.com.br/ws/${d}/json/`);
    if (!res.ok) return null;
    const j = await res.json();
    if (j.erro) return null;
    return {
      logradouro: j.logradouro ?? "",
      bairro: j.bairro ?? "",
      cidade: j.localidade ?? "",
      uf: j.uf ?? "",
    };
  } catch {
    return null;
  }
}
