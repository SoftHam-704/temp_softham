import type * as React from "react";
import { api } from "@/lib/api";
import { usuarioVeComissao } from "@/lib/sigiloComissao";

/* ============================================================
   HERANÇA DE FORMS — decisão de Hamilton (2026-07-04):
   POO na íntegra, padrão para TODOS os CRUDs do V2.

   Hierarquia (o espírito do Delphi, no idioma do TypeScript):

     BaseForm<T>          → o que TODO formulário é: seções + campos +
                            validação + pontos de override (afterLoad,
                            beforeSave, displayName)
     CadastroForm<T>      → o que todo CRUD faz: list/save/remove no
                            endpoint, fromApi/toApi, textos de confirmação
     ClienteForm etc.     → cada cadastro concreto SÓ declara o que é seu

   A renderização é única (components/form/FormKit.tsx): qualquer classe
   desta hierarquia é desenhada pelo mesmo renderizador — seções navegáveis
   com scroll-spy, no padrão herdado do SalesSpot.
   ============================================================ */

export type Option = { value: string; label: string };

export type FieldDef<T> = {
  key: keyof T & string;
  label: string;
  /** id da SectionDef onde o campo mora */
  section: string;
  /** SIGILO (comissão): só o master vê — para os demais o campo nem existe (ver `visiveis`) */
  soMaster?: boolean;
  /** `image` (Raspa R1, 30/11/2026): imagem embutida (data URL) — prévia + Enviar/Trocar/Remover. A imagem é reduzida
   *  no navegador a `imagem` (largura × altura, JPEG sobre branco, a regra do V1 para o logotipo da indústria). Fica
   *  FORA do Excel do cadastro. */
  type?: "text" | "select" | "textarea" | "date" | "toggle" | "image";
  /** só `type: "image"`: caixa máxima da redução, em px (padrão 300 × 200) */
  imagem?: { largura: number; altura: number };
  required?: boolean;
  /** 1 = meia largura (padrão), 2 = largura cheia */
  span?: 1 | 2;
  /**
   * Largura no grid fino (regra nº 4 de Hamilton: máximo de campos por linha).
   * xs = 1/10 (cascata D1–D10 inteira numa linha) · sm = 1/4 (%, UF, CEP, ordem)
   * third = 1/3 · md = 1/2 (padrão) · lg = 3/4 · full = linha inteira.
   * span=2 legado ≡ full.
   */
  size?: "xs" | "sm" | "third" | "md" | "lg" | "full";
  /** força o campo a COMEÇAR uma linha nova no grid (ex.: D1 abre a linha da cascata) */
  newRow?: boolean;
  /** adorno fixo à esquerda dentro do campo (ex.: "R$") — fica FORA do valor */
  prefix?: string;
  /** adorno fixo à direita dentro do campo (ex.: "%") — fica FORA do valor */
  suffix?: string;
  hint?: string;
  placeholder?: string;
  inputMode?: "numeric" | "tel" | "email";
  autoFocus?: boolean;
  /** campo-âncora do formulário (ex.: CNPJ): ganha halo discreto na ficha. Só visual. */
  destaque?: boolean;
  rows?: number;
  options?: Option[];
  /** select com opções vindas de API — carregadas uma vez ao montar o campo */
  loadOptions?: () => Promise<Option[]>;
  /** select: texto da opção em branco (padrão "— Selecione —") */
  opcaoVazia?: string;
  /** select: o valor gravado não está nas opções (vínculo quebrado, lista que não carregou) — mostra-o com este rótulo */
  rotuloForaDaLista?: (value: string) => string;
  /** toggle: [ligado, desligado] — usa options[0]/options[1] como on/off */
  /** campo travado ao editar registro existente (ex.: indústria em cli_ind) */
  lockOnEdit?: boolean;
  /** select dependente: recarrega opções quando outro campo da linha muda */
  loadOptionsDep?: { dependsOn: string; load: (depValue: string) => Promise<Option[]> };
  /** máscara aplicada a cada tecla (ex.: maskCNPJ) */
  mask?: (v: string) => string;
  /** validação do campo — retorna mensagem de erro ou undefined */
  validate?: (value: string, draft: T) => string | undefined;
  /**
   * Gancho assíncrono no blur (ex.: CEP → ViaCEP). Recebe helpers:
   * patch aplica campos no draft; setError marca erro; setBusy liga spinner.
   */
  onBlurAsync?: (
    draft: T,
    helpers: {
      patch: (p: Partial<T>) => void;
      setError: (msg?: string) => void;
      setBusy: (b: boolean) => void;
    },
  ) => void | Promise<void>;
};

export type SectionDef = {
  id: string;
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
  hint?: string;
  /** seção planejada (relacionamento com CRUD próprio) — aparece na nav, mas "em breve" */
  soon?: boolean;
  soonNote?: string;
  /** SIGILO (comissão): seção inteira só para o master */
  soMaster?: boolean;
};

/** Filtra o que é `soMaster` para quem não é master. Único ponto — nunca checar papel inline. */
export function visiveis<X extends { soMaster?: boolean }>(itens: X[]): X[] {
  return usuarioVeComissao() ? itens : itens.filter((i) => !i.soMaster);
}

export type FormErrors<T> = Partial<Record<keyof T & string, string>>;

/** Linha genérica de relacionamento (registro filho). */
export type RelRow = Record<string, string>;

export type RelationColumn = {
  key: string;
  label: string;
  mono?: boolean;
  align?: "left" | "right" | "center";
  /** SIGILO (comissão): coluna só para o master */
  soMaster?: boolean;
};

/**
 * RelationDef — registro FILHO de um cadastro (grade + mini-form CRUD).
 * Vive na mesma hierarquia: a classe do cadastro declara seus filhos e o
 * renderizador único (RelationSection) desenha todos do mesmo jeito.
 */
export type RelationDef = {
  /** casa com o id da SectionDef correspondente */
  id: string;
  title: string;
  /** ex.: (id) => `/clients/${id}/contacts` */
  endpoint: (parentId: string) => string;
  /** chave do id da linha na resposta da API */
  idKey: string;
  columns: RelationColumn[];
  /** campos do mini-form (section é ignorada aqui) */
  fields: FieldDef<RelRow>[];
  emptyRow: () => RelRow;
  fromApi?: (raw: unknown) => RelRow;
  toApi?: (row: RelRow) => unknown;
  addLabel?: string;
  deleteDesc?: string;
  /**
   * "grid" (padrão): grade CRUD com mini-form.
   * "toggle": lista de marcação (Prospecção/Áreas) — GET {id,nome,selected} + PUT replace.
   * "single": UM registro por pai (ex.: conhecimento da IA) — GET + POST upsert.
   * "yearly": UM registro por pai POR ANO (ex.: metas) — seletor de ano + GET/PUT {endpoint}/{ano}.
   */
  mode?: "grid" | "toggle" | "single" | "yearly";
  /** verbo do save nos modos single/yearly (default: single=POST, yearly=PUT) */
  saveVerb?: "post" | "put";
  /** modo yearly: só Gerência/Master grava; os demais veem sem editar (o servidor também recusa) */
  soGerenciaGrava?: boolean;
  /** modo yearly: frase curta de ajuda sob o seletor de ano */
  nota?: string;
  /** grade somente leitura (ex.: "clientes que já compraram") — sem adicionar/editar/excluir */
  readOnly?: boolean;
  /** modo toggle: chave do array de ids no PUT (ex.: "industryIds", "areaIds") */
  togglePayloadKey?: string;
  /** "rest" (PUT/POST por id) ou "upsert" (sempre POST — chave composta no backend) */
  saveMode?: "rest" | "upsert";
  /** rota de DELETE fora do padrão /{rowId} (ex.: descontos: /{industria}/{grupo}) */
  deletePath?: (parentId: string, row: RelRow) => string;
  /** grade sem edição de linha (só incluir/remover — ex.: regiões do vendedor, sem PUT no V1) */
  noEdit?: boolean;
  /**
   * Bloco agregado (regra Contatos×Rede): registros das irmãs, só leitura + importar.
   * title devolve null quando não se aplica (ex.: cliente sem rede).
   */
  aggregate?: {
    title: (parentDraft: unknown) => string | null;
    note?: string;
    columns: RelationColumn[];
    fetchRows: (parentDraft: unknown) => Promise<RelRow[]>;
    importRow: (parentId: string, row: RelRow) => Promise<void>;
  };
};

/* ============================================================
   BaseForm — o ancestral de todo formulário
   ============================================================ */

export abstract class BaseForm<T extends { id: string }> {
  abstract readonly entityName: string; // "Cliente"
  abstract readonly entityNamePlural: string; // "Clientes"
  abstract readonly sections: SectionDef[];
  abstract readonly fields: FieldDef<T>[];

  abstract emptyRecord(): T;

  /** Título da ficha em inclusão ("Novo cliente"). Override para o feminino ("Nova campanha"). */
  tituloNovo(): string {
    return `Novo ${this.entityName.toLowerCase()}`;
  }

  /** Nome de exibição no header da ficha. Override quando a regra for outra. */
  displayName(r: T): string {
    const any = r as Record<string, unknown>;
    return String(any.nome ?? any.razao ?? any.titulo ?? r.id ?? "");
  }

  /** Validação herdada: required + validate de cada campo. Override pra regras cruzadas. */
  validate(draft: T): FormErrors<T> {
    const errs: FormErrors<T> = {};
    for (const f of visiveis(this.fields)) {
      const raw = draft[f.key as keyof T];
      const value = raw == null ? "" : String(raw);
      if (f.required && !value.trim()) {
        errs[f.key] = "Obrigatório.";
        continue;
      }
      if (f.validate) {
        const msg = f.validate(value, draft);
        if (msg) errs[f.key] = msg;
      }
    }
    return errs;
  }

  /** Ganchos de ciclo de vida — o "evento" do Delphi. Override à vontade. */
  afterLoad(r: T): T {
    return r;
  }
  beforeSave(r: T): T {
    return r;
  }

  fieldsOf(sectionId: string): FieldDef<T>[] {
    return visiveis(this.fields).filter((f) => f.section === sectionId);
  }

  /** Seções que o usuário atual enxerga (as `soMaster` somem para os demais). */
  visibleSections(): SectionDef[] {
    return visiveis(this.sections);
  }

  /** Registros filhos (grades CRUD). Override nas classes que os tiverem. */
  readonly relations: RelationDef[] = [];

  relationOf(sectionId: string): RelationDef | undefined {
    return this.relations.find((r) => r.id === sectionId);
  }

  /**
   * Ação opcional no header de uma seção (ex.: "Copiar endereço principal"
   * na seção de cobrança). Override nas classes filhas quando precisar.
   */
  sectionAction(
    _sectionId: string,
  ): { label: string; run: (draft: T, patch: (p: Partial<T>) => void) => void } | undefined {
    return undefined;
  }

  /**
   * Painel PRÓPRIO de uma seção, no lugar do grid de campos (ex.: a simulação e a apuração da campanha, que são
   * leitura do servidor e não campos digitáveis). ADITIVO e desligado por padrão: sem override, nenhuma ficha muda.
   */
  sectionPanel(_sectionId: string): React.ComponentType<SectionPanelProps<T>> | undefined {
    return undefined;
  }
}

/** O que um painel de seção recebe da ficha (o rascunho, o `patch` e se é inclusão). */
export type SectionPanelProps<T> = {
  draft: T;
  patch: (p: Partial<T>) => void;
  isNew: boolean;
};

/* ============================================================
   CadastroForm — todo CRUD herda list/save/remove prontos
   ============================================================ */

export abstract class CadastroForm<T extends { id: string }> extends BaseForm<T> {
  /** endpoint REST base, ex.: "/clients" */
  abstract readonly endpoint: string;

  abstract fromApi(raw: unknown): T;
  abstract toApi(draft: T): unknown;

  /**
   * OPCIONAL (Raspa R1, 30/11/2026): busca o registro COMPLETO ao abrir a ficha a partir da linha da lista — para o
   * campo que a lista não traz de propósito (ex.: o logotipo da indústria, pesado demais para vir em toda lista). A
   * `CrudWindow` abre a ficha na hora com a linha e, quando isto responde, troca pelo completo SE a ficha ainda é a
   * mesma e não foi mexida. Sem a declaração, nada muda.
   */
  carregar?(linha: T): Promise<T>;

  async list(params?: Record<string, unknown>): Promise<T[]> {
    const { data } = await api.get(this.endpoint, { params });
    const rows: unknown[] = (data?.data ?? data ?? []) as unknown[];
    return rows.map((r) => this.afterLoad(this.fromApi(r)));
  }

  async save(draft: T): Promise<T> {
    const body = this.toApi(this.beforeSave(draft));
    const isNew = !draft.id;
    const { data } = isNew
      ? await api.post(this.endpoint, body)
      : await api.put(`${this.endpoint}/${draft.id}`, body);

    const salvo = this.afterLoad(this.fromApi(data?.data ?? data));

    /* ── O ID NUNCA SE PERDE NUM EDIT (Hamilton, 2026-08-28) ──────────────
       "ajustei a Autoimpact para inativo e quando salvei, o fluxo retornou
       para um tipo de insert".

       Quando o endpoint responde só `{success, message}` — sem o registro —
       o `fromApi` não acha a chave e devolve `id: ""`. E `id` vazio É a
       definição de novo (`isNew = draft.id === ""`): a ficha vira "novo
       cadastro" com os campos preenchidos, e o próximo salvar CRIA um
       duplicado em vez de atualizar.

       Corrigido no endpoint das Indústrias (RETURNING *), mas a trava fica
       aqui porque vale para TODOS os CRUDs: num edit, o id que entrou é o id
       que sai — nenhuma resposta de servidor pode transformar uma edição em
       inserção. */
    if (!isNew && !salvo.id) {
      return { ...salvo, id: draft.id };
    }
    return salvo;
  }

  async remove(id: string): Promise<void> {
    await api.delete(`${this.endpoint}/${id}`);
  }

  /** Textos de confirmação de exclusão — override quando a semântica for outra (soft-delete etc). */
  deleteConfirm(r: T): { title: string; desc: string; action: string } {
    return {
      title: `Excluir "${this.displayName(r)}"?`,
      desc: "O registro é inativado — sai das listagens ativas, mas o histórico é preservado.",
      action: "Sim, excluir",
    };
  }

  savedToast(isNew: boolean): string {
    return isNew ? `${this.entityName} cadastrado com sucesso.` : "Alterações salvas.";
  }
  removedToast(): string {
    return `${this.entityName} inativado.`;
  }
}
