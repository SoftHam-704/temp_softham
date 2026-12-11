import { Package, Boxes, Car } from "lucide-react";
import type { FieldDef, RelationDef, SectionDef } from "@/lib/forms/BaseForm";
import {
  ProdutoForm,
  type ProdutoRow,
  CICLO_OPTS,
  ORIGEM_OPTS,
  loadGrupos,
} from "@/lib/forms/ProdutoForm";

/* ============================================================
   CatalogoForm — a FICHA do CATÁLOGO (cad_prod puro, SEM preço).
   Herda toda a lógica da ProdutoForm (fromApi, save, helpers) e só
   declara o subconjunto de seções/campos do cadastro-mestre do produto:
   Identificação · Características · Linha de produto.

   Diferença de propósito (Rito do módulo):
   • ProdutoForm (cockpit) = produto + preço na tabela selecionada.
   • CatalogoForm (catálogo) = SÓ a identidade do produto, independente
     de tabela. Salva com `tabela` vazia → o backend faz upsert só no
     cad_prod (nenhuma linha de preço é tocada). Grounding: V1
     CatalogoDigitalPage + products.controller (catalog L41 / save L293).
   ============================================================ */

export class CatalogoForm extends ProdutoForm {
  override readonly entityName = "Produto";
  override readonly entityNamePlural = "Catálogo";

  override readonly sections: SectionDef[] = [
    { id: "identificacao", title: "Identificação", icon: Package },
    { id: "caracteristicas", title: "Características", icon: Boxes },
    { id: "linha", title: "Linha de produto", icon: Car },
  ];

  override readonly fields: FieldDef<ProdutoRow>[] = [
    // ── Identificação ──
    { key: "codigo", label: "Código", section: "identificacao", required: true, autoFocus: true },
    { key: "codigoOriginal", label: "Código original (fabricante)", section: "identificacao" },
    { key: "descricao", label: "Descrição", section: "identificacao", required: true, size: "lg" },
    { key: "ncm", label: "NCM", section: "identificacao", size: "sm" },
    { key: "codigoBarras", label: "Código de barras (EAN-13)", section: "identificacao" },
    {
      key: "ciclo",
      label: "Ciclo de vida",
      section: "identificacao",
      type: "select",
      options: CICLO_OPTS,
    },
    {
      key: "origem",
      label: "Origem (fiscal)",
      section: "identificacao",
      type: "select",
      options: ORIGEM_OPTS,
    },
    // ── Características ──
    {
      key: "grupo",
      label: "Grupo",
      section: "caracteristicas",
      type: "select",
      loadOptions: loadGrupos,
    },
    {
      key: "embalagem",
      label: "Embalagem (múltiplo)",
      section: "caracteristicas",
      size: "sm",
      inputMode: "numeric",
    },
    {
      key: "peso",
      label: "Peso (kg)",
      section: "caracteristicas",
      size: "sm",
      inputMode: "numeric",
    },
    {
      key: "conversao",
      label: "Conversão",
      section: "caracteristicas",
      placeholder: "Ex.: 1 CX = 12 UN",
    },
    { key: "aplicacao", label: "Aplicação", section: "caracteristicas", type: "textarea", span: 2 },
    // ── Linha de produto (7 flags numa linha) ──
    { key: "linhaleve", label: "Leve", section: "linha", type: "toggle", size: "sm", newRow: true },
    { key: "linhapesada", label: "Pesada", section: "linha", type: "toggle", size: "sm" },
    { key: "linhaagricola", label: "Agrícola", section: "linha", type: "toggle", size: "sm" },
    { key: "linhaamarela", label: "Amarela", section: "linha", type: "toggle", size: "sm" },
    { key: "linhautilitarios", label: "Utilitários", section: "linha", type: "toggle", size: "sm" },
    { key: "motocicletas", label: "Motos", section: "linha", type: "toggle", size: "sm" },
    { key: "offroad", label: "Off-road", section: "linha", type: "toggle", size: "sm" },
  ];

  /* Catálogo não mostra histórico de vendas/clientes (isso é do cockpit). */
  override readonly relations: RelationDef[] = [];

  /** Carrega a ficha do catálogo — produto sem contexto de tabela (sem preço). */
  async loadCatalogDetail(proId: string): Promise<ProdutoRow> {
    return this.loadDetail(proId, "");
  }

  override deleteConfirm(r: ProdutoRow) {
    return {
      title: `Excluir "${this.displayName(r)}" do catálogo?`,
      desc: "O produto é excluído DEFINITIVAMENTE do cad_prod (e seus preços em todas as tabelas). Se estiver em pedidos, o banco bloqueia a exclusão.",
      action: "Sim, excluir",
    };
  }
}

export const catalogoForm = new CatalogoForm();
