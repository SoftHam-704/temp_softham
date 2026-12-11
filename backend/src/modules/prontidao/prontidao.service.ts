/**
 * Prontidão dos cadastros — o check-list do que precisa estar preenchido para o RepOne e a IRIS funcionarem por inteiro
 * (Hamilton, 04/12/2026: «quais informações são indispensáveis nos cadastros… para que a Iris, ao perceber algo faltando,
 * avise o usuário sobre as faltas e ajude-o a sanar a pendência»; «nada individual, senão fica uma lista muito grande»).
 *
 * FONTE ÚNICA: a janela «Check-list dos cadastros» (Utilitários) e a tool `prontidao_dos_cadastros` da IRIS leem ESTE
 * cálculo. Cada item é uma CONDIÇÃO do sistema medida em agregado («575 de 584 clientes ativos com cidade»), nunca uma
 * lista de registros. O levantamento (o que cada campo destrava, com arquivo:linha) está em
 * `docs/CHECKLIST-DOS-CADASTROS.md`.
 *
 * Regras:
 *   · só cadastro ATIVO entra na base (cliente `cli_tipopes='A'`, indústria `for_tipo2<>'I'`, produto e tabela ativos):
 *     cobrar dado de inativo é trabalho jogado fora (memória «não mexer em itens inativos»);
 *   · cliente segue a CARTEIRA de quem pergunta (`carteiraClienteClause`): o REP vê a dele, a gerência a empresa;
 *   · itens da equipe e de metas só para quem vê a empresa inteira (a meta da empresa é sigilo do gestor, D-PF-03);
 *   · `destrava` diz só o que o sistema FAZ HOJE com o dado; o que ainda não existe é dito como tal (regra do produto,
 *     02/12/2026: não prometer o que não se mede);
 *   · estado: completo (falta 0) · parcial · vazio (nenhum) · sem base (nada a conferir). Sem nota de corte inventada.
 */
import type { Request } from "express";
import { db } from "../../shared/db";
import { carteiraClienteClause, escopoDeTela } from "../../shared/carteira";
import { podeVerMeta } from "../../shared/meta";
import {
  pedidoTemItensSQL,
  ultimaDataDeVendaSQL,
  vendaAteHojeSQL,
} from "../../shared/pedidoComItens";

export type Nivel = "essencial" | "plenitude";
export type Estado = "completo" | "parcial" | "vazio" | "sem_base";
export type Uso =
  | "IRIS"
  | "BI"
  | "Mapas"
  | "Roteiros"
  | "Portal"
  | "Pedido"
  | "Contato"
  | "E-mail";

export interface ItemDaProntidao {
  id: string;
  nivel: Nivel;
  titulo: string;
  /** o que é contado, em palavras («clientes ativos») */
  unidade: string;
  base: number;
  ok: number;
  falta: number;
  estado: Estado;
  /** o que o sistema faz HOJE com este dado (e o que deixa de fazer sem ele) */
  destrava: string;
  usadoEm: Uso[];
  /** onde se corrige, nas palavras da tela */
  comoResolver: string;
  /** a janela MDI que abre o cadastro certo */
  janela: string;
  /** observação medida (ex.: quantos dá para corrigir sozinho) */
  nota?: string;
}

export interface Prontidao {
  escopo: "empresa" | "carteira";
  geradoEm: string;
  itens: ItemDaProntidao[];
  resumo: Record<Nivel, { completos: number; total: number }>;
}

const DIGITOS = (c: string) =>
  `regexp_replace(coalesce(${c},''),'[^0-9]','','g')`;
const FONE_VALIDO = (c: string) => `length(${DIGITOS(c)}) BETWEEN 10 AND 13`;

function estadoDe(base: number, ok: number): Estado {
  if (base === 0) return "sem_base";
  if (ok >= base) return "completo";
  if (ok === 0) return "vazio";
  return "parcial";
}

type SemConta = Omit<ItemDaProntidao, "base" | "ok" | "falta" | "estado">;
function item(def: SemConta, base: number, ok: number): ItemDaProntidao {
  const b = Number(base) || 0;
  const o = Math.min(Number(ok) || 0, b);
  return { ...def, base: b, ok: o, falta: b - o, estado: estadoDe(b, o) };
}

const n = (v: unknown) => Number(v ?? 0) || 0;

export async function calcularProntidao(req: Request): Promise<Prontidao> {
  const { isMaster } = await escopoDeTela(req);
  /* D-17: o item de meta é de quem tem papel de gestor, não de quem enxerga a empresa inteira (`isMaster`). */
  const veMeta = await podeVerMeta(req);
  const q = db(req);

  // ── Clientes ativos da carteira ─────────────────────────────────────────────
  const pc: unknown[] = [];
  const carteira = await carteiraClienteClause(req, pc, "c.cli_vendedor");
  const cli = (
    await q.query(
      `WITH a AS (SELECT c.* FROM clientes c WHERE c.cli_tipopes = 'A'${carteira})
       SELECT count(*) total,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM vendedores v WHERE v.ven_codigo = a.cli_vendedor)) vendedor,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.cidades x WHERE x.cid_codigo = a.cli_idcidade
                                          AND x.cid_latitude IS NOT NULL)) cidade,
         count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.cidades x WHERE x.cid_codigo = a.cli_idcidade)
                                AND coalesce(btrim(a.cli_cidade),'') <> '') cidade_so_texto,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM cidades_regioes x WHERE x.cid_id = a.cli_idcidade)) regiao,
         count(*) FILTER (WHERE ${FONE_VALIDO("a.cli_fone1")}) fone,
         count(*) FILTER (WHERE ${FONE_VALIDO("a.cli_fone3")}) whats,
         count(*) FILTER (WHERE a.cli_email ~ '@') email,
         count(*) FILTER (WHERE length(${DIGITOS("a.cli_cnpj")}) = 14) cnpj,
         count(*) FILTER (WHERE coalesce(a.cli_latitude,0) <> 0 AND coalesce(a.cli_longitude,0) <> 0) gps,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM atua_cli x WHERE x.atu_idcli = a.cli_codigo)) area,
         count(*) FILTER (WHERE coalesce(btrim(a.cli_atuacao),'') <> '') classificacao,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM cli_aniv x WHERE x.ani_cliente = a.cli_codigo
                                          AND x.ani_diaaniv BETWEEN 1 AND 31 AND x.ani_mes BETWEEN 1 AND 12)) aniversario
       FROM a`,
      pc,
    )
  ).rows[0];

  // ── Pares cliente × indústria com compra nos últimos 12 meses: têm tabela de preço que existe? ──
  const pp: unknown[] = [];
  const carteiraP = await carteiraClienteClause(req, pp, "c.cli_vendedor");
  const par = (
    await q.query(
      `WITH p AS (
         SELECT DISTINCT pe.ped_cliente cli, pe.ped_industria ind
           FROM pedidos pe
           JOIN clientes c ON c.cli_codigo = pe.ped_cliente AND c.cli_tipopes = 'A'${carteiraP}
           JOIN fornecedores f ON f.for_codigo = pe.ped_industria AND coalesce(f.for_tipo2,'A') <> 'I'
          WHERE pe.ped_situacao IN ('P','F')
            -- Pedido sem itens não é compra (decisão de 06/11) e venda com data futura não conta (D-PF-05): o «hoje» da
            -- base e o par cliente × indústria passam pelos mesmos predicados dos outros leitores.
            AND ${pedidoTemItensSQL("pe")} AND ${vendaAteHojeSQL("pe")}
            AND pe.ped_data > ${ultimaDataDeVendaSQL("p.ped_situacao IN ('P','F')")} - 365)
       SELECT count(*) total,
         count(*) FILTER (WHERE EXISTS (
           SELECT 1 FROM cli_ind ci
            WHERE ci.cli_codigo = p.cli AND ci.cli_forcodigo = p.ind AND coalesce(btrim(ci.cli_tabela),'') <> ''
              AND EXISTS (SELECT 1 FROM cad_tabelaspre t
                           WHERE t.itab_idindustria = p.ind AND t.itab_tabela = ci.cli_tabela
                             AND coalesce(t.itab_status, true)))) com_tabela
       FROM p`,
      pp,
    )
  ).rows[0];

  // ── Indústrias ativas e produtos ativos (cadastro da empresa) ───────────────
  const ind = (
    await q.query(
      `WITH f AS (SELECT * FROM fornecedores WHERE coalesce(for_tipo2,'A') <> 'I')
       SELECT count(*) total,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM cad_tabelaspre t
                                         WHERE t.itab_idindustria = f.for_codigo AND coalesce(t.itab_status, true))) tabela,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM ind_metas m
                                         WHERE m.met_industria = f.for_codigo
                                           AND m.met_ano = extract(year FROM current_date)::int
                                           AND coalesce(m.met_jan,0)+coalesce(m.met_fev,0)+coalesce(m.met_mar,0)
                                             +coalesce(m.met_abr,0)+coalesce(m.met_mai,0)+coalesce(m.met_jun,0)
                                             +coalesce(m.met_jul,0)+coalesce(m.met_ago,0)+coalesce(m.met_set,0)
                                             +coalesce(m.met_out,0)+coalesce(m.met_nov,0)+coalesce(m.met_dez,0) > 0)) meta,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM contato_for x WHERE x.con_fornec = f.for_codigo
                                          AND x.con_dtnasc IS NOT NULL AND coalesce(btrim(x.con_nome),'') <> '')) aniversario
       FROM f`,
    )
  ).rows[0];
  const prod = (
    await q.query(
      `SELECT count(*) total,
         count(*) FILTER (WHERE p.pro_grupo IS NOT NULL) grupo,
         count(*) FILTER (WHERE p.pro_linhaleve OR p.pro_linhapesada OR p.pro_linhaagricola OR p.pro_linhautilitarios
                                OR p.pro_offroad OR p.pro_motocicletas OR p.pro_linhaamarela) linha
       FROM cad_prod p
       JOIN fornecedores f ON f.for_codigo = p.pro_industria AND coalesce(f.for_tipo2,'A') <> 'I'
      WHERE coalesce(p.pro_status, true)`,
    )
  ).rows[0];

  // ── Equipe (só para quem vê a empresa inteira) ──────────────────────────────
  const ven = isMaster
    ? (
        await q.query(
          `WITH v AS (SELECT * FROM vendedores x
                       WHERE coalesce(x.ven_status,'A') <> 'I'
                         AND EXISTS (SELECT 1 FROM clientes c WHERE c.cli_vendedor = x.ven_codigo AND c.cli_tipopes = 'A'))
           SELECT count(*) total,
             count(*) FILTER (WHERE EXISTS (SELECT 1 FROM user_nomes u
                                             WHERE u.codigo = v.ven_codusu AND coalesce(u.ativo, true))) usuario
           FROM v`,
        )
      ).rows[0]
    : null;

  const clientes = n(cli.total);
  const soTexto = n(cli.cidade_so_texto);
  const itens: ItemDaProntidao[] = [
    // ═══ ESSENCIAL: sem isto alguma parte do sistema para, ou o registro some da análise ═══
    item(
      {
        id: "clientes_vendedor",
        nivel: "essencial",
        titulo: "Clientes com vendedor que atende",
        unidade: "clientes ativos",
        destrava:
          "A carteira de cada representante, a IRIS dele, o Fechamento do mês e o BI por vendedor. Cliente sem vendedor some da IRIS do representante e aparece como «sem dono» para o gestor.",
        usadoEm: ["IRIS", "BI", "Mapas"],
        comoResolver: "Ficha do cliente, campo Vendedor.",
        janela: "clientes-crud",
      },
      clientes,
      n(cli.vendedor),
    ),
    item(
      {
        id: "clientes_cidade",
        nivel: "essencial",
        titulo: "Clientes com cidade reconhecida",
        unidade: "clientes ativos",
        destrava:
          "Roteiros de visita, a IRIS dizer por onde viajar e os mapas por cidade. Sem cidade reconhecida, o cliente fica fora dos roteiros e o dinheiro em risco dele não aparece nas rotas.",
        usadoEm: ["Roteiros", "IRIS", "Mapas"],
        comoResolver:
          "Ficha do cliente, Endereço: confira a cidade e a UF e salve.",
        janela: "clientes-crud",
        ...(soTexto > 0
          ? {
              nota: `${soTexto} ${soTexto === 1 ? "tem" : "têm"} a cidade escrita, mas sem o código do município. Abrir a ficha e salvar já resolve quando o nome e a UF estão certos.`,
            }
          : {}),
      },
      clientes,
      n(cli.cidade),
    ),
    item(
      {
        id: "clientes_telefone",
        nivel: "essencial",
        titulo: "Clientes com telefone válido (com DDD)",
        unidade: "clientes ativos",
        destrava:
          "O botão Ligar na Carteira em risco, nos roteiros e no Fechamento do mês. Sem telefone, a IRIS diz quem procurar, mas o representante não tem como ligar dali.",
        usadoEm: ["Contato", "IRIS"],
        comoResolver: "Ficha do cliente, campo Telefone (com DDD).",
        janela: "clientes-crud",
      },
      clientes,
      n(cli.fone),
    ),
    item(
      {
        id: "clientes_cnpj",
        nivel: "essencial",
        titulo: "Clientes com CNPJ válido",
        unidade: "clientes ativos",
        destrava:
          "Consulta na Receita, o agrupamento por raiz de CNPJ nos estatísticos e a IRIS achar os clientes que sumiram (quem está sem CNPJ não entra nessa conta).",
        usadoEm: ["IRIS", "Mapas"],
        comoResolver: "Ficha do cliente, campo CNPJ.",
        janela: "clientes-crud",
      },
      clientes,
      n(cli.cnpj),
    ),
    item(
      {
        id: "clientes_tabela_de_preco",
        nivel: "essencial",
        titulo: "Clientes com tabela de preço nas indústrias de que compram",
        unidade: "pares cliente × indústria com compra em 12 meses",
        destrava:
          "A recompra e o rascunho de pedido que a IRIS monta e o preço no Portal do Lojista. Sem tabela (ou com uma tabela que não existe mais), a IRIS não consegue montar o pedido desse cliente naquela indústria.",
        usadoEm: ["IRIS", "Pedido", "Portal"],
        comoResolver:
          "Ficha do cliente, Condições por indústria: escolha a tabela de cada indústria.",
        janela: "clientes-crud",
      },
      n(par.total),
      n(par.com_tabela),
    ),
    item(
      {
        id: "industrias_tabela",
        nivel: "essencial",
        titulo: "Indústrias com tabela de preço ativa",
        unidade: "indústrias ativas",
        destrava:
          "Digitar pedido, a recompra da IRIS e o catálogo com preço no Portal do Lojista.",
        usadoEm: ["Pedido", "IRIS", "Portal"],
        comoResolver:
          "Tabela de Preços: importe ou cadastre a tabela da indústria.",
        janela: "tabela-precos",
      },
      n(ind.total),
      n(ind.tabela),
    ),
    item(
      {
        id: "produtos_grupo",
        nivel: "essencial",
        titulo: "Produtos com grupo",
        unidade: "produtos ativos",
        destrava:
          "O catálogo do Portal do Lojista (produto sem grupo não aparece lá), os estatísticos por grupo e o Mapa de Oportunidades.",
        usadoEm: ["Portal", "Mapas", "BI"],
        comoResolver:
          "Catálogo: ficha do produto, campo Grupo (ou na importação da tabela).",
        janela: "catalogo",
      },
      n(prod.total),
      n(prod.grupo),
    ),
    // ═══ PLENITUDE: o sistema funciona, mas a IRIS e as telas ficam mais completas com isto ═══
    item(
      {
        id: "clientes_whatsapp",
        nivel: "plenitude",
        titulo: "Clientes com WhatsApp",
        unidade: "clientes ativos",
        destrava:
          "O botão WhatsApp na Carteira em risco, nos roteiros e no Fechamento do mês.",
        usadoEm: ["Contato"],
        comoResolver: "Ficha do cliente, campo WhatsApp.",
        janela: "clientes-crud",
      },
      clientes,
      n(cli.whats),
    ),
    item(
      {
        id: "clientes_email",
        nivel: "plenitude",
        titulo: "Clientes com e-mail",
        unidade: "clientes ativos",
        destrava: "O envio de e-mails pelo RepOne (campanhas e avisos).",
        usadoEm: ["E-mail"],
        comoResolver: "Ficha do cliente, campo E-mail.",
        janela: "clientes-crud",
      },
      clientes,
      n(cli.email),
    ),
    item(
      {
        id: "clientes_regiao",
        nivel: "plenitude",
        titulo: "Clientes em cidades com região",
        unidade: "clientes ativos",
        destrava:
          "Os roteiros seguem as regiões que você cadastrou; cidade fora de região entra num roteiro montado por proximidade.",
        usadoEm: ["Roteiros", "IRIS"],
        comoResolver: "Regiões: inclua a cidade na região certa.",
        janela: "regioes-crud",
      },
      clientes,
      n(cli.regiao),
    ),
    item(
      {
        id: "clientes_gps",
        nivel: "plenitude",
        titulo: "Clientes com localização GPS",
        unidade: "clientes ativos",
        destrava:
          "Fica guardada na ficha. Ainda não é usada: é a base para ordenar as visitas dentro da cidade e conferir a visita no local, que ainda não existem.",
        usadoEm: ["Roteiros"],
        comoResolver: "Ficha do cliente, Localização.",
        janela: "clientes-crud",
      },
      clientes,
      n(cli.gps),
    ),
    item(
      {
        id: "clientes_area_de_atuacao",
        nivel: "plenitude",
        titulo: "Clientes com área de atuação (leve, pesada, agrícola…)",
        unidade: "clientes ativos",
        destrava:
          "Hoje serve para escolher destinatários de e-mail por segmento. A IRIS ainda não usa este dado.",
        usadoEm: ["E-mail"],
        comoResolver: "Ficha do cliente, Áreas de atuação.",
        janela: "clientes-crud",
      },
      clientes,
      n(cli.area),
    ),
    item(
      {
        id: "clientes_classificacao",
        nivel: "plenitude",
        titulo:
          "Clientes classificados (varejo, oficina, distribuidor, filial…)",
        unidade: "clientes ativos",
        destrava:
          "Hoje a filial sai dos estatísticos para não contar a venda duas vezes. A IRIS ainda não lê o tipo do cliente.",
        usadoEm: ["Mapas", "BI"],
        comoResolver: "Ficha do cliente, campo Classificação.",
        janela: "clientes-crud",
      },
      clientes,
      n(cli.classificacao),
    ),
    item(
      {
        id: "clientes_aniversario",
        nivel: "plenitude",
        titulo: "Clientes com contato e data de aniversário",
        unidade: "clientes ativos",
        destrava:
          "A janela Aniversariantes e o aviso de aniversário de hoje na faixa do dia.",
        usadoEm: ["Contato"],
        comoResolver:
          "Ficha do cliente, Contatos: nome, dia e mês do aniversário.",
        janela: "clientes-crud",
      },
      clientes,
      n(cli.aniversario),
    ),
    item(
      {
        id: "industrias_aniversario",
        nivel: "plenitude",
        titulo: "Indústrias com contato e data de aniversário",
        unidade: "indústrias ativas",
        destrava:
          "A janela Aniversariantes e o aviso de aniversário de hoje na faixa do dia.",
        usadoEm: ["Contato"],
        comoResolver:
          "Ficha da indústria, Contatos: nome e data de nascimento.",
        janela: "industrias-crud",
      },
      n(ind.total),
      n(ind.aniversario),
    ),
    item(
      {
        id: "produtos_linha",
        nivel: "plenitude",
        titulo: "Produtos com linha (leve, pesada, agrícola…)",
        unidade: "produtos ativos",
        destrava:
          "Curva ABC e catálogo por segmento: produto sem linha some quando se filtra por segmento.",
        usadoEm: ["Mapas", "Portal"],
        comoResolver: "Catálogo: ficha do produto, Linhas.",
        janela: "catalogo",
      },
      n(prod.total),
      n(prod.linha),
    ),
  ];

  if (veMeta) {
    itens.splice(
      7,
      0,
      item(
        {
          id: "industrias_meta",
          nivel: "essencial",
          titulo: "Indústrias com meta no ano",
          unidade: "indústrias ativas",
          destrava:
            "A meta e a projeção no BI, Metas por Indústria, o panorama do dia da IRIS e o Fechamento do mês do gestor. Sem meta, a venda da indústria aparece como «vendido sem meta».",
          usadoEm: ["BI", "Mapas", "IRIS"],
          comoResolver: "Ficha da indústria, Meta anual: os 12 meses do ano.",
          janela: "industrias-crud",
        },
        n(ind.total),
        n(ind.meta),
      ),
    );
  }
  if (isMaster) {
    itens.splice(
      veMeta ? 8 : 7,
      0,
      item(
        {
          id: "vendedores_usuario",
          nivel: "essencial",
          titulo: "Vendedores ligados a um usuário do sistema",
          unidade: "vendedores com carteira",
          destrava:
            "A IRIS do representante e as telas dele: sem o vínculo, a IRIS responde que não sabe de quem falar e a carteira dele abre vazia.",
          usadoEm: ["IRIS", "BI"],
          comoResolver: "Cadastro do vendedor, campo Usuário do sistema.",
          janela: "vendedores-crud",
        },
        n(ven?.total),
        n(ven?.usuario),
      ),
    );
  }

  const resumo: Prontidao["resumo"] = {
    essencial: { completos: 0, total: 0 },
    plenitude: { completos: 0, total: 0 },
  };
  for (const i of itens) {
    if (i.estado === "sem_base") continue;
    resumo[i.nivel].total += 1;
    if (i.estado === "completo") resumo[i.nivel].completos += 1;
  }

  return {
    escopo: isMaster ? "empresa" : "carteira",
    geradoEm: new Date().toISOString(),
    itens,
    resumo,
  };
}
