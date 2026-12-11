import { useCallback, useEffect, useState } from "react";
import {
  IrisModal,
  relatorioDaMedicao,
  type RegistroDeContratos,
  type TurnoConcluido,
} from "@softham/iris-ui";
import { api } from "@/lib/api";
/* A SEGUNDA LINHA NÃO É OPCIONAL — está assim no LEIA-ME do SDK, e eu descobri
   do jeito difícil: sem ela o modal monta, fica `position: static` e vai parar
   em y=-1412 (fora da tela). Nenhum erro no console; só não aparece.
   Este é o CSS DA CASCA (da frota), não CSS de produto — o recado proíbe o
   segundo, não o primeiro.

   🔴 E ELE ENTRA DENTRO DE UMA @layer, POR UM MOTIVO MEDIDO (2026-08-27).

   ⚠️ ATUALIZAÇÃO (2026-08-28, alpha.14): o reset **já vem escopado** —
   `.iris-ui-root,.iris-ui-root *{…}` — e não vaza mais. Reportei ao SDK como
   pendência e era FALSO POSITIVO meu: o grep começava no `*` e cortava o
   seletor. A camada FICA assim mesmo, por dois motivos: ela não custa nada em
   runtime, e é a garantia de que uma folha de terceiro nunca vai atropelar as
   utilities do produto — inclusive numa versão futura. Defesa barata contra
   regressão que já aconteceu uma vez.

   O histórico, que explica por que a camada nasceu:
   o `iris-ui.css` do alpha.4/alpha.5 trazia um reset global SEM camada:

       *{margin:0;padding:0;box-sizing:border-box}

   CSS fora de camada SEMPRE vence CSS dentro de camada, e as utilities do
   Tailwind 4 vivem em `@layer utilities`. Resultado: esse `*` zerava o
   padding de TODA a aplicação — não só da IRIS. O login ficou com os campos
   colados, e a causa não era o nosso CSS.

   Provado por execução: com o import, `padding: 0px`; sem ele, `20.25px`.

   `?url` + a camada resolvem sem tocar no pacote da frota: o CSS da casca
   continua carregando inteiro, mas perde para as nossas utilities em vez de
   atropelá-las. Quando o SDK publicar o reset dentro de camada própria (ou
   escopado ao modal), isto pode voltar a ser um import simples. */
import irisCss from "@softham/iris-ui/styles.css?url";
import { iaLigada, useAuthStore } from "@/stores/useAuthStore";
import { EVENTO_ABRIR_IRIS } from "@/lib/irisAbrir";

/* ============================================================
   IrisChrome — a casca da IRIS montada no CHROME do app.

   Padrão Harness da nova IRIS (autorizado por Hamilton, 2026-08-25):
   o `<IrisModal>` vem do SDK `@softham/iris-ui` e é montado FORA das
   telas e das abas — aqui, no `__root`. Não recebe CSS de produto e
   os blocos factuais dele não são adaptados: a casca é da frota, não
   do RepOne.

   Duas decisões de Hamilton que este arquivo obedece:
   1. `Ctrl+K` é o atalho UNIVERSAL da frota para abrir a IRIS;
   2. a IRIS é modal EXCLUSIVO — sobrepõe todas as outras janelas.
      Por isso ela não é uma janela MDI: o MDI empilha, ela cobre.

   O que NÃO muda: cognição, tools e banco. Isto é casca.
   ============================================================ */

/** Mesma chave que o `lib/api.ts` usa — não inventar um segundo lugar. */
const CHAVE_TOKEN = "sm_token";

/**
 * Injeta o CSS da casca DENTRO de uma camada, uma vez por documento.
 *
 * ⚠️ O nome começa com `use` porque o ESLint exige — `usarCssDaCasca` violava
 * `react-hooks/rules-of-hooks`, e a regra está certa: isto É um hook.
 *
 * `@import url(...) layer(iris)` é o único jeito de encamadar folha de
 * terceiro sem editar o arquivo dela. Como `@layer` só declara precedência
 * (não muda o conteúdo), a casca continua com a aparência da frota — ela só
 * deixa de atropelar as utilities do produto.
 *
 * A camada é declarada ANTES de qualquer regra própria do arquivo, porque
 * `@import` precisa vir no topo — e a ordem de declaração é o que define
 * quem perde. `iris` fica abaixo de tudo que o Tailwind gera.
 */
function useCssDaCasca(): void {
  useEffect(() => {
    const ID = "iris-ui-css-em-camada";
    if (document.getElementById(ID)) return;
    const style = document.createElement("style");
    style.id = ID;
    /* Só o `@import`: a ORDEM das camadas é declarada em `src/styles.css`,
       que carrega antes deste script.

       Não dá para declarar a ordem aqui: `@import` tem que ser a primeira
       regra da folha, então um `@layer` antes dele invalidaria o import — e
       o CSS da casca simplesmente não carregaria. Medido, custou uma
       tentativa. */
    style.textContent = `@import url("${irisCss}") layer(iris);`;
    document.head.appendChild(style);
  }, []);
}

export function IrisChrome() {
  const [aberto, setAberto] = useState(false);
  const user = useAuthStore((s) => s.user);
  const ligada = iaLigada(user);
  useCssDaCasca();

  /* Ctrl+K (e ⌘K no Mac). `preventDefault` porque o navegador usa a mesma
     combinação para a barra de busca. */
  useEffect(() => {
    if (!ligada) return; // empresa sem IRIS: o Ctrl+K fica com o navegador
    function aoTeclar(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setAberto((v) => !v);
      }
    }
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [ligada]);

  /* Botões do app (cabeçalho, Aprendizado) abrem o modal por aqui — ver `lib/irisAbrir.ts`. */
  useEffect(() => {
    const abrir = () => setAberto(true);
    window.addEventListener(EVENTO_ABRIR_IRIS, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR_IRIS, abrir);
  }, []);

  /* O SDK pede o token na hora da chamada, não na montagem — assim ele pega
     o token novo depois de um relogin sem precisar remontar. */
  const getAccessToken = useCallback(() => localStorage.getItem(CHAVE_TOKEN) ?? "", []);

  /* ── O FIO DOS CONTRATOS (15/09/2026) ───────────────────────────────────
     Com `contratos`, a casca MEDE cada turno (`medirTurno`) e devolve os
     achados — é o que tira a C-03 e a C-10 de `nao_avaliavel`. Sem ele, o
     contrato existe no backend e não chega a lugar nenhum.

     Busca UMA vez, quando a IRIS abre pela primeira vez: o registro é
     constante do servidor (1.408 bytes hoje), não muda durante a sessão, e
     não vale pagá-lo em toda pergunta — foi por isso que virou rota própria
     em vez de vir embutido no turno (Hamilton, 15/09).

     Falha em silêncio DE PROPÓSITO: sem contratos a IRIS responde igual, só
     não mede. Derrubar a IRIS porque a régua não carregou seria trocar uma
     ferramenta que funciona por uma conferência que não. */
  const [contratos, setContratos] = useState<RegistroDeContratos | undefined>();
  useEffect(() => {
    if (!aberto || contratos) return;
    let vivo = true;
    void api
      .get<{ success: boolean; data: RegistroDeContratos }>("/iris/contratos")
      .then((r) => {
        if (vivo && r.data?.data) setContratos(r.data.data);
      })
      .catch(() => {
        /* silêncio deliberado — ver o comentário acima. */
      });
    return () => {
      vivo = false;
    };
  }, [aberto, contratos]);

  /* ── A SAÍDA DA MEDIÇÃO (15/09/2026) ────────────────────────────────────
     O fio dos contratos, sozinho, montava o cano e esquecia a saída: a casca
     media cada turno e o veredito não ia a lugar nenhum — o `TurnoConcluido`
     só chega a quem passa este callback, e nós não passávamos. Medição que
     ninguém lê é o silêncio do STD-002 com outra roupa.

     Vai para o CONSOLE, e não para a tela, por decisão de Hamilton (15/09,
     opção "a"): "C-03 reprovou" é vocabulário NOSSO. O REP não faz nada com
     isso, e inventar interface para ele antes de saber o que lhe dizer seria
     desenhar no escuro. Aqui serve a nós — prova que a suíte roda e o que ela
     acha — sem ocupar um pixel da tela dele.

     O formato vem pronto do `relatorioDaMedicao` da casca: cabeçalho da
     pergunta, tool e via, o carimbo, e a `notaDoTurno` quando há ressalva.
     Não reformato nada — o formato é dele, e duplicá-lo aqui repetiria em
     miniatura a história das seis cópias do formatador de moeda. */
  const aoConcluirTurno = useCallback((turno: TurnoConcluido) => {
    /* Plano visual (alpha.39): o que a TELA aplicou em cada bloco — original, sugerido pelo Jev,
       aplicado, origem (pedido | jev | fallback), motivo e papel. Calculado pelo mesmo resolver do
       servidor; só diagnóstico, nada vai para fora do navegador. */
    if (turno.aplicacaoVisual?.length) {
      console.groupCollapsed(`[IRIS · plano visual] ${turno.aplicacaoVisual.length} bloco(s)`);
      console.table(turno.aplicacaoVisual);
      console.groupEnd();
    }
    const m = turno.medicao;
    if (!m) return; // sem contratos, ou turno sem dado: nada a relatar.

    /* `reprovado` é o que exige ação; o resto do relatório já conta o todo. */
    const reprovados = m.achados.filter((a) => a.estado === "reprovado");
    const selo = reprovados.length === 0 ? "✓" : `✗ ${reprovados.length}`;

    console.groupCollapsed(`[IRIS · conformidade] ${selo} — ${m.pergunta}`);
    console.log(relatorioDaMedicao(m));
    for (const a of reprovados) {
      console.warn(`${a.check} · ${a.titulo}${a.onde ? ` — ${a.onde}` : ""}`, a.detalhe);
    }
    console.groupEnd();
  }, []);

  // Sem usuário não há IRIS: na tela de login ela não existe.
  if (!user || !ligada) return null;

  return (
    <IrisModal
      isOpen={aberto}
      onClose={() => setAberto(false)}
      appId="rep-one"
      /* Harness F1 (07/12/2026): modo e capacidades explícitos (C-01 da casca). Sem `modo`, passar `capacidades`
         faria a casca cair no modo ambiente. `sinal_de_vida_v1` = a frase de espera, atividade e desfecho.
         `blocos_v1` (alpha.68, 08/12/2026) = a casca desenha os blocos com fonte. Inerte até o servidor ligar
         `IRIS_BLOCOS_V1` (desligado; F2.5 provou o stream byte a byte igual sem ele). Para REP comum, ligar só
         depois das correções do recorte de carteira (F2.6, B1/B2).
         `conversas_v1` (alpha.79) = lista de conversas guardadas. Inerte até o servidor ligar `IRIS_CONVERSAS`:
         `GET /iris/conversas` responde 404 e o botão não aparece. */
      modo="chat"
      capacidades={["cartao_previa_v1", "sinal_de_vida_v1", "blocos_v1", "conversas_v1"]}
      baseUrl="/api"
      getAccessToken={getAccessToken}
      contratos={contratos}
      aoConcluirTurno={aoConcluirTurno}
      /* A IRIS abre SEMPRE no menu inicial (Hamilton, 06/12/2026): sem `panoramaAoMontar` ela não dispara consulta nenhuma
         ao abrir. O panorama do dia (GET /iris/panorama) segue no servidor e se pede pelas sugestões, como qualquer pergunta. */
      hostContext={{
        userName: [user.nome, user.sobrenome].filter(Boolean).join(" "),
        clientName: user.empresa,
      }}
    />
  );
}
