/**
 * DADOS DA EMPRESA — o cadastro do tenant (`empresa_status`, 1 linha).
 *
 * ── O RITO aplicado (Hamilton, 2026-08-30) ────────────────────────────────
 * Portado de `RepOne/backend/src/modules/empresa/`, com as estranhezas do V1
 * ajustadas na entrada. O recon está em `corpus/referencia/prep-utilitarios-v1.md`
 * §6; o que segue é o que MUDOU e por quê.
 *
 * **1. `GET` agora exige MASTER.** No V1 ele era liberado a qualquer
 * autenticado do tenant — e devolvia CNPJ, inscrição estadual, configuração
 * fiscal e as colunas de credencial de banco. O menu já dizia `minLevel: 3`;
 * a API é que não sabia disso. Decisão de Hamilton: leitura só para master.
 *
 * **2. As credenciais de banco NUNCA saem daqui.** Achado desta rodada, que o
 * recon não tinha: `empresa_status` guarda `emp_host`, `emp_porta`,
 * `emp_username`, `emp_password` e `emp_basedadoslocal` — herança da época do
 * Firebird (o valor no lab ainda é `C:\SalesMasters\Dados50\Nova\BASESALES.FDB`).
 * O V2 não usa nada disso: a conexão vem do `.env` e do control plane. Colunas
 * que o sistema não lê não têm por que trafegar; a projeção é explícita, campo
 * a campo, justamente para que ninguém as inclua por distração num `SELECT *`.
 *
 * **3. Sem `ALTER TABLE` em runtime.** O V1 roda
 * `ALTER TABLE ... TYPE TEXT` com `.catch(() => {})` a CADA save
 * (`empresa.controller.ts:61` lá) — migração de schema disparada por requisição
 * HTTP, falhando em silêncio. Aqui não existe: mudança de schema é migration
 * numerada, revisada pelo `dba`.
 *
 * **4. O fiscal de NFS-e ficou de fora, de propósito.** São 15 campos
 * (`emp_im`, `emp_regime`, `emp_ctribnac`…) para um módulo que o V2 ainda não
 * tem — o CLAUDE.md registra a NFS-e como "a ÚLTIMA coisa do sistema inteiro".
 * Campo que ninguém preenche numa tela é o mesmo defeito dos cards que saíram
 * do dashboard ontem. A seção entra junto com o módulo que a usa.
 */
import { Request, Response } from "express";
import { db } from "../../shared/db";

/**
 * As colunas que o V2 lê e escreve — lista FECHADA.
 *
 * `SELECT *` aqui traria as credenciais de banco de volta na primeira
 * distração. A lista explícita é a trava: para expor um campo novo, alguém
 * precisa escrevê-lo aqui, e ao escrever vai ler este comentário.
 */
const CAMPOS = [
  "emp_id",
  "emp_situacao",
  "emp_nome",
  "emp_endereco",
  "emp_bairro",
  "emp_cidade",
  "emp_uf",
  "emp_cep",
  "emp_cnpj",
  "emp_inscricao",
  "emp_fones",
  "emp_logotipo",
  /* Regra de negócio VIVA: decide quem enxerga qual carteira, e a IRIS
     depende disso. Fica. */
  "emp_mapas_modo_vendedor",
  "emp_carteira_por_vendedor",
  /* ADD% da tabela só por ação do representante (RBO REP, 01/12/2026) */
  "emp_add_so_manual",
] as const;

/** Editáveis pelo PUT — `emp_id` é a chave e não se altera. */
const EDITAVEIS = CAMPOS.filter((c) => c !== "emp_id");

export async function getEmpresaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const r = await db(req).query(
      `SELECT ${CAMPOS.join(", ")} FROM empresa_status ORDER BY emp_id LIMIT 1`,
    );
    if (r.rows.length === 0) {
      /* Tenant sem linha de empresa é situação real (base recém-criada), não
         erro: a tela abre vazia e o REP preenche. 404 aqui faria o front
         mostrar "falhou" para algo que só está em branco. */
      res.json({ success: true, data: null, vazio: true });
      return;
    }
    res.json({ success: true, data: r.rows[0] });
  } catch (error: any) {
    console.error("❌ [EMPRESA] get:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateEmpresaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;

    /* Só o que está na allowlist entra. Campo desconhecido no body é
       ignorado em silêncio — não é erro do usuário, e recusar a requisição
       inteira por causa de um campo a mais quebraria clientes antigos. */
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const col of EDITAVEIS) {
      if (!(col in body)) continue;
      let v = body[col];
      /* "EM BRANCO PRESERVA" (lei da casa, CLAUDE.md §6): string vazia NÃO
         apaga o que existe. Zerar de verdade é ação explícita, não descuido
         de quem passou o mouse pelo campo. O booleano da carteira é exceção:
         `false` ali é uma escolha, não um vazio. */
      if (typeof v === "string" && v.trim() === "") continue;
      if (col === "emp_carteira_por_vendedor" || col === "emp_add_so_manual")
        v = Boolean(v);
      params.push(v);
      sets.push(`${col} = $${params.length}`);
    }

    if (sets.length === 0) {
      res
        .status(400)
        .json({ success: false, message: "Nada para atualizar." });
      return;
    }

    /* `emp_dataatualizacao` existe na tabela e o V1 nunca a preenchia no
       update. Preencher é barato e responde "quando isto mudou pela última
       vez" sem precisar de auditoria. */
    const r = await db(req).query(
      `UPDATE empresa_status
          SET ${sets.join(", ")}, emp_dataatualizacao = NOW()
        WHERE emp_id = (SELECT emp_id FROM empresa_status ORDER BY emp_id LIMIT 1)
      RETURNING ${CAMPOS.join(", ")}`,
      params,
    );

    if (r.rows.length === 0) {
      res
        .status(404)
        .json({ success: false, message: "Cadastro da empresa não encontrado." });
      return;
    }
    res.json({ success: true, data: r.rows[0] });
  } catch (error: any) {
    console.error("❌ [EMPRESA] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}
