/**
 * CONSOLIDAÇÃO DE PEDIDOS (D-31, C2/C3 da proposta `war-games/inventario-v2-100/PROPOSTA-consolidacao-e-comissao.md`;
 * decisões D1–D3 do Hamilton de 24/11/2026; missão de 30/11: «finalizar usando o V1 como modelo»).
 *
 * O pedido do usuário (V1): a indústria exige um pedido mínimo; a fila `Q` é o «carrinho» cliente × indústria até atingir
 * o mínimo. Consolidar junta a fila num pedido só. Aqui, com os erros que o V1 tinha MEDIDOS e corrigidos:
 *
 *  · Mestre = o pedido MAIS ANTIGO (como o V1), sem número novo (D-06). Ele vira `Q → P` com a data de HOJE (D2): passa a
 *    contar como venda. (V1: o mestre ficava `Q` e o valor SUMIA das vendas.)
 *  · Origens `Q → U` («Consolidado em outro pedido», D1), apontando o NÚMERO REAL do mestre em `ped_consolidado_pedido`.
 *    `U` fica fora da venda E da cotação. (V1: a origem virava `C` e DOBRAVA a cotação; o vínculo guardava `ped_numero`,
 *    que colide entre indústrias.)
 *  · Itens copiados INTEIROS (D1–D11, promoção, camada, IPI/ST), sem reprecificar (D-07/RN-70), pela mesma cópia do
 *    «Duplicar». Lidos SEMPRE pela chave (pedido, indústria). (V1: copiava só até D5 e lia itens sem a indústria.)
 *  · Totais do mestre pela variação (RN-72); a conferência diferida do banco garante cabeçalho = Σ itens.
 *  · UMA transação, com evento por pedido (RN-32). O evento de cada ORIGEM lista os `ite_lancto` copiados: é isso que
 *    permite «Desfazer consolidação» (D3) sem coluna nova. (V1: erro era irreversível.)
 *  · Escopo: o cliente na carteira (404 idêntico) e a fila que o operador VÊ (a mesma do painel C1). A lista enviada tem de
 *    ser a fila de hoje, versão a versão (409 se mudou): consolida-se exatamente o que a prévia mostrou.
 *
 * Escrita atrás dos interruptores de pedido (`exigirTenantDeEscrita`: PEDIDO_ESCRITA_ENABLED + PEDIDO_TENANTS_ESCRITA) E
 * da DDL instalada (`repo.consolidacaoInstalada`): sem ela, 403 `CONSOLIDACAO_INDISPONIVEL` e nada é gravado.
 * Nenhuma conta de dinheiro fora do motor (`shared/pedidoCalculo.ts`). Lei VENDAS.
 */
import { schemaAtual } from "../../config/tenant";
import type { Request } from "express";
import {
  aplicarVariacaoCabecalho,
  faltaParaPedidoMinimo,
  variacaoDeRemocao,
  type LinhaGravada,
} from "../../shared/pedidoCalculo";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../shared/scope";
import {
  SITUACAO_CONSOLIDADA,
  SITUACAO_DA_FILA,
} from "../../shared/situacaoPedido";
import {
  brlTexto,
  canonico,
  escolherMestre,
  inteiroDoCorpo,
  listaPorExtenso,
  rotuloDaSituacao,
  textoDaConsolidacao,
  validarEntradaDaConsolidacao,
  validarMotivo,
} from "./pedido.regras";
import * as repo from "./pedido.repositorio";
import type { Cx, Linha } from "./pedido.repositorio";
import {
  abrirPedido,
  autorDe,
  copiasDosItens,
  registrarMudancaDeEstado,
} from "./pedido.ciclo";
import {
  conferirComMotor,
  dataBR,
  divergencia,
  emTransacao,
  exigirClienteEIndustria,
  exigirPedidoEditavel,
  exigirPedidoVisivel,
  exigirTenantDeEscrita,
  fecharEResponder,
  validarChaveEVersao,
  vendedorDoPedido,
} from "./pedido.service";
import {
  escritaDePedidoLigada,
  tenantPodeEscrever,
} from "./pedido.interruptores";
import { clausulaDaFila } from "./pedido.fila";
import { infoDaConsolidacao, porQueNaoDesfaz } from "./pedido.consolidacaoInfo";
import { emLeitura, usuarioDaRequisicao } from "./pedido.leitura";
import {
  ErroPedido,
  type OpcoesCiclo,
  type PedidoGravado,
  type PreviaDaConsolidacao,
} from "./pedido.tipos";

const INDISPONIVEL = (): ErroPedido =>
  new ErroPedido(
    "CONSOLIDACAO_INDISPONIVEL",
    "A consolidação ainda não está liberada neste banco. Nada foi alterado.",
    403,
  );

const FILA_MUDOU = (): ErroPedido =>
  new ErroPedido(
    "FILA_MUDOU",
    "A fila deste cliente mudou desde a prévia (pedido novo, alterado ou já consolidado). Nada foi consolidado: confira a prévia de novo.",
    409,
  );

/** A escrita de pedido está liberada para quem pede (interruptor + lista de tenants + token do pool)? Só informa a prévia. */
const escritaLiberada = (req: Request): boolean =>
  escritaDePedidoLigada() &&
  tenantPodeEscrever(schemaAtual()) &&
  req.user?.schema === schemaAtual();

/** Soma de textos decimais pelo motor (a mesma regra do cabeçalho): nenhuma conta de dinheiro aqui. */
const somar = (valores: readonly (string | null)[]): string =>
  aplicarVariacaoCabecalho("0", [...valores, "0"])!;

/** «nunca negativo» do cabeçalho (I-4 da rev. 7 da edição): resíduo de legado não vira total negativo. */
const piso = (t: string): string => (t.startsWith("-") ? "0.00" : t);

/* ================================== prévia =================================== */

/**
 * `GET /orders/fila-consolidacao/previa?cliente=&industria=`: o que acontece se consolidar, com a lista EXATA (pedido +
 * versão) que o «Consolidar» deve devolver. Só leitura; tudo pronto para a tela (números e frases do servidor).
 */
export async function previaDaConsolidacao(
  req: Request,
  query: Record<string, unknown>,
): Promise<PreviaDaConsolidacao> {
  const user = usuarioDaRequisicao(req);
  const cliente = inteiroDoCorpo(query["cliente"], "cliente");
  const industria = inteiroDoCorpo(query["industria"], "industria");
  return emLeitura(req, async (cx) => {
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    const ind = await exigirClienteEIndustria(
      req,
      cx,
      escopo,
      user,
      cliente,
      industria,
    );
    const instalada = await repo.consolidacaoInstalada(cx);
    const disponivel = instalada && escritaLiberada(req);
    const fila = await repo.filaDoPar(
      cx,
      cliente,
      industria,
      await clausulaDaFila(req, cx, user),
    );
    const nomes = await cx.query(
      `SELECT COALESCE(c.cli_nomred, c.cli_nome, '') AS cn FROM clientes c WHERE c.cli_codigo = $1`,
      [cliente],
    );
    const total = somar(fila.map((f) => f.liq));
    const exige =
      ind.pedidoMinimo !== null && (canonico(ind.pedidoMinimo) ?? "0") !== "0";
    const falta = exige
      ? faltaParaPedidoMinimo(ind.pedidoMinimo!, total)
      : null;
    const escolha =
      fila.length > 0
        ? escolherMestre(
            fila.map((f) => ({ pedido: f.ped_pedido!, data: f.ped_data! })),
          )
        : null;
    const bloqueios = await bloqueiosDaFila(cx, fila, industria, instalada);
    let motivo: string | null = null;
    if (!disponivel) {
      motivo = instalada
        ? "A gravação de pedidos não está liberada neste ambiente."
        : "A consolidação ainda não está liberada neste banco.";
    } else if (fila.length < 2) {
      motivo =
        "É preciso pelo menos dois pedidos na fila deste cliente × indústria para consolidar.";
    } else if (falta !== null) {
      motivo = `Faltam ${brlTexto(falta)} para o pedido mínimo da indústria (${brlTexto(ind.pedidoMinimo!)}).`;
    } else if (bloqueios.length > 0) {
      motivo = bloqueios[0]!;
    }
    const origens = escolha?.origens.map((o) => o.pedido) ?? [];
    return {
      cliente,
      cliente_nome: String(
        (nomes.rows[0] as Record<string, unknown> | undefined)?.["cn"] ?? "",
      ),
      industria,
      industria_nome: ind.nomeIndustria,
      pedidos: fila.map((f) => ({
        pedido: f.ped_pedido!,
        versao: Number.parseInt(f.ped_versao!, 10),
        data: dataBR(f.ped_data!),
        total: f.liq ?? "0.00",
        total_txt: brlTexto(f.liq ?? "0.00"),
        itens: Number.parseInt(f.itens ?? "0", 10),
        papel: f.ped_pedido === escolha?.mestre.pedido ? "mestre" : "origem",
      })),
      mestre: escolha?.mestre.pedido ?? null,
      origens,
      total,
      total_txt: brlTexto(total),
      minimo_txt: exige ? brlTexto(ind.pedidoMinimo!) : "Sem mínimo",
      falta_txt: falta === null ? "—" : brlTexto(falta),
      pode_consolidar: motivo === null,
      motivo,
      texto:
        escolha && origens.length > 0
          ? textoDaConsolidacao(escolha.mestre.pedido, origens).resumo
          : "Nada a consolidar.",
      disponivel,
    };
  });
}

/** O que impede consolidar, pedido a pedido (as MESMAS checagens do «Consolidar», só lidas). */
async function bloqueiosDaFila(
  cx: Cx,
  fila: Linha[],
  industria: number,
  instalada: boolean,
): Promise<string[]> {
  const motivos: string[] = [];
  for (const f of fila) {
    const p = f.ped_pedido!;
    const tx = await repo.estadoTransmissao(cx, p, industria);
    if (tx.estado !== "sem_registro") {
      motivos.push(
        `O pedido ${p} já foi enviado à indústria: tire-o da fila ou reabra a transmissão antes de consolidar.`,
      );
    }
    if ((await repo.contarNotasDoPedido(cx, p, industria)) > 0) {
      motivos.push(`O pedido ${p} já tem nota fiscal lançada.`);
    }
    if (instalada && (await repo.origensDoMestre(cx, p, industria)).length) {
      motivos.push(
        `O pedido ${p} já incorpora outra consolidação: desfaça aquela antes.`,
      );
    }
  }
  return motivos;
}

/* ================================= consolidar ================================ */

/**
 * `POST /orders/fila-consolidacao/consolidar` — corpo `{ cliente, industria, pedidos: [{pedido, versao}], motivo? }`.
 * Devolve o MESTRE gravado (com `consolidacao`). Nada é gravado se qualquer conferência falhar.
 */
export async function consolidar(
  req: Request,
  corpo: Record<string, unknown>,
  opcoes: OpcoesCiclo = {},
): Promise<PedidoGravado> {
  const user = exigirTenantDeEscrita(req);
  const e = validarEntradaDaConsolidacao(corpo);
  const motivo = validarMotivo(corpo["motivo"]);
  return emTransacao(req, async (cx) => {
    if (!(await repo.consolidacaoInstalada(cx))) throw INDISPONIVEL();
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    const ind = await exigirClienteEIndustria(
      req,
      cx,
      escopo,
      user,
      e.cliente,
      e.industria,
    );

    // ---- K3 + trava + versão de CADA pedido, em ordem de número (duas consolidações concorrentes não se cruzam)
    const ordenados = [...e.pedidos].sort((a, b) =>
      a.pedido < b.pedido ? -1 : a.pedido > b.pedido ? 1 : 0,
    );
    const atuais = new Map<string, Linha>();
    for (const p of ordenados) {
      atuais.set(
        p.pedido,
        await abrirPedido(req, cx, user, p.pedido, e.industria, p.versao),
      );
    }
    // ---- a lista é a fila de HOJE que o operador vê, pedido a pedido (nem a mais, nem a menos)
    const fila = await repo.filaDoPar(
      cx,
      e.cliente,
      e.industria,
      await clausulaDaFila(req, cx, user),
    );
    const naFila = fila.map((f) => f.ped_pedido!).join("|");
    if (naFila !== ordenados.map((p) => p.pedido).join("|")) throw FILA_MUDOU();
    for (const [p, a] of atuais) {
      if (
        (a.ped_situacao ?? "").trim() !== SITUACAO_DA_FILA ||
        Number.parseInt(a.ped_cliente!, 10) !== e.cliente
      )
        throw FILA_MUDOU();
      await exigirPedidoEditavel(cx, p, e.industria); // enviado/envio em curso = 409
      if ((await repo.contarNotasDoPedido(cx, p, e.industria)) > 0) {
        throw new ErroPedido(
          "PEDIDO_COM_NOTA",
          `O pedido ${p} já tem nota fiscal lançada; não entra numa consolidação.`,
          422,
        );
      }
      if ((await repo.origensDoMestre(cx, p, e.industria)).length > 0) {
        throw new ErroPedido(
          "JA_E_MESTRE",
          `O pedido ${p} já incorpora outra consolidação: desfaça aquela antes.`,
          422,
        );
      }
    }

    // ---- mínimo da indústria (RN-111): conferido aqui, como o V1 (que só confere ao consolidar)
    const total = somar(fila.map((f) => f.liq));
    const exige =
      ind.pedidoMinimo !== null && (canonico(ind.pedidoMinimo) ?? "0") !== "0";
    const falta = exige
      ? faltaParaPedidoMinimo(ind.pedidoMinimo!, total)
      : null;
    if (falta !== null) {
      throw new ErroPedido(
        "MINIMO_NAO_ATINGIDO",
        `Faltam ${brlTexto(falta)} para o pedido mínimo da indústria (${brlTexto(ind.pedidoMinimo!)}). Nada foi consolidado.`,
        422,
      );
    }

    // ---- mestre (o mais antigo) e as cópias dos itens de cada origem (inteiros, sem reprecificar)
    const { mestre, origens } = escolherMestre(
      fila.map((f) => ({ pedido: f.ped_pedido!, data: f.ped_data! })),
    );
    const atualMestre = atuais.get(mestre.pedido)!;
    let seq = (await repo.maiorSeq(cx, mestre.pedido, e.industria)) + 1;
    const porOrigem: {
      pedido: string;
      lanctos: string[];
      copias: repo.ItemParaGravar[];
    }[] = [];
    for (const o of origens) {
      const linhas = await repo.lerItensParaCopia(cx, o.pedido, e.industria);
      const { copias, erros } = copiasDosItens(
        linhas,
        e.industria,
        `Consolidado do pedido ${o.pedido}`,
        seq,
      );
      if (erros.length > 0) {
        const p0 = erros[0]!;
        throw new ErroPedido(
          p0.erro.codigo,
          `Pedido ${o.pedido}: ${p0.erro.mensagem} Nada foi consolidado.`,
          p0.erro.http,
          {
            itens: erros.map((x) => ({
              indice: x.indice,
              produto: x.produto,
              codigo: x.erro.codigo,
              mensagem: x.erro.mensagem,
            })),
          },
        );
      }
      seq += copias.length;
      porOrigem.push({
        pedido: o.pedido,
        lanctos: linhas.map((l) => l.lancto!),
        copias,
      });
    }
    const todas = porOrigem.flatMap((x) => x.copias);

    // ---- totais do mestre (RN-72): variação; mestre LEGADO cujo cabeçalho já diverge dos itens = soma real (regra da edição)
    const colunas: { coluna: string; valor: string | number | null }[] = [
      { coluna: "ped_situacao", valor: "P" },
    ];
    const efeitos: Record<string, unknown> = {};
    let liq = aplicarVariacaoCabecalho(
      atualMestre.liq ?? "0",
      todas.map((c) => c.totliquido),
    );
    let bruto = aplicarVariacaoCabecalho(
      atualMestre.bru ?? "0",
      todas.map((c) => c.totbruto),
    );
    const ipi = aplicarVariacaoCabecalho(
      atualMestre.ipi ?? "0",
      todas.map((c) => c.valcomipi),
    );
    if (atualMestre.ped_canal_criacao === "v1" && todas.length > 0) {
      const legado = await repo.leituraDoLegado(cx, mestre.pedido, e.industria);
      if (legado.diverge) {
        const itens = await repo.lerItens(cx, mestre.pedido, e.industria);
        liq = somar([
          ...itens.map((l) => l.totliquido),
          ...todas.map((c) => c.totliquido),
        ]);
        bruto = somar([
          ...legado.brutoEfetivoPorLancto.values(),
          ...todas.map((c) => c.totbruto),
        ]);
        efeitos["totais_do_legado_recalculados"] = true;
      }
    }
    const totais: Record<string, { de: string | null; para: string }> = {};
    if (liq !== null) {
      colunas.push({ coluna: "ped_totliq", valor: piso(liq) });
      totais["ped_totliq"] = { de: atualMestre.liq, para: piso(liq) };
    }
    if (bruto !== null) {
      colunas.push({ coluna: "ped_totbruto", valor: piso(bruto) });
      totais["ped_totbruto"] = { de: atualMestre.bru, para: piso(bruto) };
    }
    if (ipi !== null) {
      colunas.push({ coluna: "ped_totalipi", valor: piso(ipi) });
      totais["ped_totalipi"] = { de: atualMestre.ipi, para: piso(ipi) };
    }

    // ---- efeitos de virar venda (os mesmos da mudança de situação): data = hoje (D2), número na indústria, dono
    const avisos: PedidoGravado["avisos"] = [];
    const hoje = await repo.hojeNoBrasil(cx);
    if (atualMestre.ped_data !== hoje) {
      colunas.push({ coluna: "ped_data", valor: hoje });
      efeitos["data"] = { de: atualMestre.ped_data, para: hoje };
      avisos.push({
        codigo: "DATA_ALTERADA",
        mensagem: `A data do pedido ${mestre.pedido} passou de ${dataBR(atualMestre.ped_data!)} para hoje (${dataBR(hoje)}): é quando a venda passa a contar.`,
      });
    }
    const extra = await repo.lerEstadoExtra(cx, mestre.pedido, e.industria);
    if ((extra.pedIndustria ?? "").trim() === "") {
      const numero = await repo.numerarPedidoDaIndustria(cx, e.industria);
      if (numero !== null) {
        colunas.push({ coluna: "ped_pedindustria", valor: numero });
        efeitos["pedindustria"] = { de: extra.pedIndustria, para: numero };
      }
    }
    if (atualMestre.ped_vendedor === "0") {
      const cliente = await repo.lerCliente(cx, e.cliente);
      const vend = await vendedorDoPedido(
        cx,
        user.userId,
        cliente?.vendedor ?? null,
      ); // virar venda sem dono = recusa (risco nº 4 do plano), como na mudança de situação
      colunas.push({ coluna: "ped_vendedor", valor: vend.vendedor });
      efeitos["vendedor"] = { de: 0, para: vend.vendedor, origem: vend.origem };
      avisos.push(...vend.avisos);
    }
    avisos.push({
      codigo: "MUDA_VENDA",
      mensagem: `O pedido ${mestre.pedido} passa a contar como venda (era ${rotuloDaSituacao(SITUACAO_DA_FILA)}, agora ${rotuloDaSituacao("P")}), com o valor de toda a fila. Isso muda o faturamento e as metas do mês.`,
    });
    const textos = textoDaConsolidacao(
      mestre.pedido,
      origens.map((o) => o.pedido),
    );
    avisos.push({ codigo: "CONSOLIDADO", mensagem: textos.resumo });

    // ---- 1) o MESTRE primeiro: UM UPDATE (versão + situação + totais) + evento. Com o cabeçalho já escrito nesta transação
    //         a versão não sobe de novo a cada item copiado (rev. 3 da ponte).
    const autor = await autorDe(cx, user, opcoes.origem);
    await registrarMudancaDeEstado(cx, {
      pedido: mestre.pedido,
      industria: e.industria,
      atual: atualMestre,
      versaoEsperada: Number.parseInt(atualMestre.ped_versao!, 10),
      tipo: "situacao",
      situacaoDe: SITUACAO_DA_FILA,
      situacaoPara: "P",
      colunas,
      autor,
      motivo,
      diff: {
        operacao: "consolidar",
        situacao: { de: SITUACAO_DA_FILA, para: "P" },
        consolidacao: {
          papel: "mestre",
          origens: origens.map((o) => o.pedido),
          /* o «Desfazer» devolve o mestre como estava */
          data_antes: atualMestre.ped_data,
          situacao_original_antes: extra.situacaoOriginal,
        },
        efeitos,
        totais,
        avisos: avisos.map((a) => a.codigo),
      },
    });

    // ---- 2) as cópias no mestre (o banco confere cada item contra o motor: SUFRAMA, arredondamento)
    const copiadosPorOrigem = new Map<
      string,
      { origem: string; copia: number; produto: string }[]
    >();
    for (const o of porOrigem) {
      const lista: { origem: string; copia: number; produto: string }[] = [];
      for (const [i, c] of o.copias.entries()) {
        const depois = await repo.inserirItem(cx, {
          ...c,
          pedido: mestre.pedido,
        });
        const dif = conferirComMotor(depois, {
          ipi: c.ipi,
          st: c.st,
          valcomipi: c.valcomipi,
          valcomst: c.valcomst,
          totliquido: c.totliquido,
          totbruto: c.totbruto,
        });
        if (dif.length > 0) {
          throw divergencia(
            `${mestre.pedido} produto ${c.produto} (de ${o.pedido}): ${dif.join("; ")}`,
          );
        }
        lista.push({
          origem: o.lanctos[i]!,
          copia: depois.lancto,
          produto: c.produto,
        });
      }
      copiadosPorOrigem.set(o.pedido, lista);
    }

    // ---- 3) cada ORIGEM: Q → U apontando o mestre; o evento lista os itens copiados (a chave do «Desfazer»)
    for (const o of origens) {
      const a = atuais.get(o.pedido)!;
      await registrarMudancaDeEstado(cx, {
        pedido: o.pedido,
        industria: e.industria,
        atual: a,
        versaoEsperada: Number.parseInt(a.ped_versao!, 10),
        tipo: "situacao",
        situacaoDe: SITUACAO_DA_FILA,
        situacaoPara: SITUACAO_CONSOLIDADA,
        colunas: [
          { coluna: "ped_situacao", valor: SITUACAO_CONSOLIDADA },
          { coluna: "ped_consolidado_pedido", valor: mestre.pedido },
        ],
        autor,
        motivo,
        diff: {
          operacao: "consolidar",
          situacao: { de: SITUACAO_DA_FILA, para: SITUACAO_CONSOLIDADA },
          consolidacao: {
            papel: "origem",
            mestre: mestre.pedido,
            itens_copiados: (copiadosPorOrigem.get(o.pedido) ?? []).map(
              (x) => ({
                ite_lancto_origem: Number.parseInt(x.origem, 10),
                ite_lancto_no_mestre: x.copia,
                produto: x.produto,
              }),
            ),
          },
        },
      });
    }

    const gravado = await fecharEResponder(
      cx,
      mestre.pedido,
      e.industria,
      avisos,
      [],
      ind.pedidoMinimo,
    );
    const info = await infoDaConsolidacao(
      cx,
      mestre.pedido,
      e.industria,
      gravado.ped_situacao,
      gravado.transmissao?.estado ?? "sem_registro",
    );
    return { ...gravado, ...(info ? { consolidacao: info } : {}) };
  });
}

/* ============================ desfazer consolidação =========================== */

/**
 * `POST /orders/:pedido/:industria/desfazer-consolidacao` (no MESTRE, com If-Match). D3: só enquanto o mestre continua
 * Pedido, não foi enviado à indústria e não tem nota. Remove do mestre os itens COPIADOS (os do evento de cada origem;
 * o que o REP já tinha tirado à mão fica registrado como «já ausente»), devolve o mestre a `Q` com a data e a origem de
 * antes, e cada origem `U → Q` (de volta à fila). Uma transação, evento por pedido.
 */
export async function desfazerConsolidacao(
  req: Request,
  chave: { pedido: string; industria: number | string },
  versao: number | string | null | undefined,
  opcoes: OpcoesCiclo = {},
): Promise<PedidoGravado> {
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  const motivo = validarMotivo(opcoes.motivo);
  return emTransacao(req, async (cx) => {
    if (!(await repo.consolidacaoInstalada(cx))) throw INDISPONIVEL();
    const atual = await abrirPedido(
      req,
      cx,
      user,
      k.pedido,
      k.industria,
      k.versaoEsperada,
    );
    const origens = await repo.origensDoMestre(cx, k.pedido, k.industria, true);
    if (origens.length === 0) {
      throw new ErroPedido(
        "NAO_E_CONSOLIDADO",
        "Este pedido não incorpora pedidos consolidados; não há o que desfazer.",
        422,
      );
    }
    const motivoDeNao = await porQueNaoDesfaz(
      cx,
      k.pedido,
      k.industria,
      (atual.ped_situacao ?? "").trim(),
      (await repo.estadoTransmissao(cx, k.pedido, k.industria)).estado,
    );
    if (motivoDeNao !== null) {
      throw new ErroPedido("NAO_DESFAZ", motivoDeNao, 422);
    }
    await exigirPedidoEditavel(cx, k.pedido, k.industria); // envio em curso = 409

    // ---- escopo das origens (404 idêntico) e os itens que cada uma deixou no mestre
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    const evMestre = await repo.ultimoEventoDeConsolidacao(
      cx,
      k.pedido,
      k.industria,
    );
    const consMestre = (evMestre?.diff["consolidacao"] ?? {}) as Record<
      string,
      unknown
    >;
    if (evMestre?.operacao !== "consolidar") throw semRegistro(k.pedido);
    const lanctos: number[] = [];
    const origensLidas: { pedido: string; atual: Linha }[] = [];
    for (const o of origens) {
      const p = o.ped_pedido!;
      await exigirPedidoVisivel(req, cx, escopo, user, p, k.industria, true);
      const ev = await repo.ultimoEventoDeConsolidacao(cx, p, k.industria);
      const c = (ev?.diff["consolidacao"] ?? {}) as Record<string, unknown>;
      if (ev?.operacao !== "consolidar" || c["mestre"] !== k.pedido)
        throw semRegistro(k.pedido);
      for (const x of (c["itens_copiados"] ?? []) as {
        ite_lancto_no_mestre: number;
      }[])
        lanctos.push(x.ite_lancto_no_mestre);
      origensLidas.push({
        pedido: p,
        atual: (await repo.lerCabecalho(cx, p, k.industria))!,
      });
    }

    // ---- o que sai do mestre (RN-72: a variação de remover cada item copiado que ainda está lá)
    const itens = await repo.lerItens(cx, k.pedido, k.industria, true);
    const porLancto = new Map(
      itens.map((l) => [Number.parseInt(l.lancto!, 10), l]),
    );
    const presentes = lanctos.filter((n) => porLancto.has(n));
    const ausentes = lanctos.filter((n) => !porLancto.has(n));
    const varLiq: (string | null)[] = [];
    const varBruto: (string | null)[] = [];
    const varIpi: (string | null)[] = [];
    for (const n of presentes) {
      const v = variacaoDeRemocao(gravadoParaRemover(porLancto.get(n)!));
      varLiq.push(v.totliq);
      varBruto.push(v.totbruto);
      varIpi.push(v.totalipi);
    }
    const colunas: { coluna: string; valor: string | number | null }[] = [
      { coluna: "ped_situacao", valor: SITUACAO_DA_FILA },
    ];
    const totais: Record<string, { de: string | null; para: string }> = {};
    const novo = (
      col: string,
      antigo: string | null,
      vs: (string | null)[],
    ) => {
      const t = aplicarVariacaoCabecalho(antigo ?? "0", vs);
      if (t === null) return;
      colunas.push({ coluna: col, valor: piso(t) });
      totais[col] = { de: antigo, para: piso(t) };
    };
    novo("ped_totliq", atual.liq, varLiq);
    novo("ped_totbruto", atual.bru, varBruto);
    novo("ped_totalipi", atual.ipi, varIpi);
    const efeitos: Record<string, unknown> = {};
    const dataAntes =
      typeof consMestre["data_antes"] === "string"
        ? (consMestre["data_antes"] as string)
        : null;
    if (dataAntes && dataAntes !== atual.ped_data) {
      colunas.push({ coluna: "ped_data", valor: dataAntes });
      efeitos["data"] = { de: atual.ped_data, para: dataAntes };
    }
    const extra = await repo.lerEstadoExtra(cx, k.pedido, k.industria);
    const origemAntes = (consMestre["situacao_original_antes"] ?? null) as
      string | null;
    if (origemAntes !== extra.situacaoOriginal) {
      colunas.push({ coluna: "ped_situacao_original", valor: origemAntes });
      efeitos["situacao_original"] = {
        de: extra.situacaoOriginal,
        para: origemAntes,
      };
    }
    const nums = origens.map((o) => o.ped_pedido!);
    const avisos: PedidoGravado["avisos"] = [
      {
        codigo: "MUDA_VENDA",
        mensagem: `O pedido ${k.pedido} deixa de contar como venda (era ${rotuloDaSituacao("P")}, agora ${rotuloDaSituacao(SITUACAO_DA_FILA)}) e volta à fila com ${listaPorExtenso(nums)}. Isso muda o faturamento e as metas do mês.`,
      },
    ];
    if (ausentes.length > 0) {
      avisos.push({
        codigo: "ITENS_JA_REMOVIDOS",
        mensagem: `${ausentes.length === 1 ? "Um item copiado já tinha" : `${ausentes.length} itens copiados já tinham`} saído do pedido ${k.pedido} à mão; os pedidos de origem continuam com os itens deles.`,
      });
    }

    // ---- 1) o mestre: UM UPDATE + evento; 2) os itens copiados saem; 3) as origens voltam à fila
    const autor = await autorDe(cx, user, opcoes.origem);
    await registrarMudancaDeEstado(cx, {
      pedido: k.pedido,
      industria: k.industria,
      atual,
      versaoEsperada: k.versaoEsperada,
      tipo: "situacao",
      situacaoDe: "P",
      situacaoPara: SITUACAO_DA_FILA,
      colunas,
      autor,
      motivo,
      diff: {
        operacao: "desfazer_consolidacao",
        situacao: { de: "P", para: SITUACAO_DA_FILA },
        consolidacao: {
          papel: "mestre",
          origens: nums,
          desfaz_evento: evMestre.id,
          itens_removidos: presentes,
          itens_ja_ausentes: ausentes,
        },
        efeitos,
        totais,
        avisos: avisos.map((a) => a.codigo),
      },
    });
    for (const n of presentes) {
      await repo.removerItem(cx, k.pedido, k.industria, n);
    }
    for (const o of origensLidas) {
      await registrarMudancaDeEstado(cx, {
        pedido: o.pedido,
        industria: k.industria,
        atual: o.atual,
        versaoEsperada: Number.parseInt(o.atual.ped_versao!, 10),
        tipo: "situacao",
        situacaoDe: SITUACAO_CONSOLIDADA,
        situacaoPara: SITUACAO_DA_FILA,
        colunas: [
          { coluna: "ped_situacao", valor: SITUACAO_DA_FILA },
          { coluna: "ped_consolidado_pedido", valor: null },
        ],
        autor,
        motivo,
        diff: {
          operacao: "desfazer_consolidacao",
          situacao: { de: SITUACAO_CONSOLIDADA, para: SITUACAO_DA_FILA },
          consolidacao: { papel: "origem", mestre: k.pedido },
        },
      });
    }
    const ind = await repo.lerIndustria(cx, k.industria);
    return fecharEResponder(
      cx,
      k.pedido,
      k.industria,
      avisos,
      [],
      ind?.pedidoMinimo ?? null,
    );
  });
}

const semRegistro = (mestre: string): ErroPedido =>
  new ErroPedido(
    "CONSOLIDACAO_SEM_REGISTRO",
    `Não achei o registro da consolidação do pedido ${mestre}; nada foi desfeito. Avise o suporte.`,
    422,
  );

/** Só o que `variacaoDeRemocao` lê (líquido, bruto, unitário, quantidade, IPI): a linha como o banco a tem. */
function gravadoParaRemover(l: Linha): LinhaGravada {
  return {
    quantidade: l.quant!,
    puni: l.puni,
    puniliq: l.puniliq,
    totbruto: l.totbruto,
    totliquido: l.totliquido,
    des: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => l[`d${n}`] ?? null),
    ipi: l.ipi,
    st: l.st,
    valcomipi: l.valcomipi,
    valcomst: l.valcomst,
    promocao: (l.ite_promocao as "S" | "N" | null) ?? null,
    desc_promo_cliente: l.desc_promo,
    forcado: l.forcado === "true",
  };
}
