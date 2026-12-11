import * as React from "react";
import { AlertTriangle } from "lucide-react";
import { PedCampo, PedCampos, PedPill, PedSelect } from "@/components/mdi/ped/PedKit";
import { motivoSugerido } from "@/lib/forms/PedidoForm";
import { codigoNumerico } from "@/lib/pedido/formato";
import type { VendedorDoPedido, VendedoresAtribuiveis } from "@/lib/pedido/api";

/* ============================================================
   PedVendedor — o vendedor do pedido (VR-2, B-VR-08). Padrão = o da carteira do cliente (só mostra). A gerência
   (o SERVIDOR diz quem: `pode_escolher`) abre «Outro vendedor…», escolhe e informa o MOTIVO, que vai ao evento do pedido.
   A tela não decide nada: quem confere permissão, vendedor ativo e motivo é o servidor (o erro volta como mensagem).
   ============================================================ */

export interface PedVendedorProps {
  info: VendedorDoPedido | null;
  lista: VendedoresAtribuiveis;
  /** em edição o vendedor vigente é o GRAVADO; em pedido novo é o da carteira */
  edicao: boolean;
  /** vendedor escolhido nesta edição ("" = nenhum) e o motivo */
  escolhido: string;
  motivo: string;
  somenteLeitura?: boolean;
  onEscolher: (codigo: string) => void;
  onMotivo: (v: string) => void;
}

const rotulo = (cod: number | null, nome: string | null): string =>
  cod === null ? "—" : nome ? `${nome} (${cod})` : `Código ${cod}`;

export function PedVendedor(p: PedVendedorProps) {
  const { info } = p;
  const sugerido = React.useRef("");
  const [aberto, setAberto] = React.useState(p.escolhido !== "");
  // gravou (o vendedor vigente mudou): a escolha já está no pedido, os campos de troca se recolhem
  React.useEffect(() => {
    if (p.escolhido === "") setAberto(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só a mudança do vendedor vigente recolhe
  }, [info?.codigo]);
  if (!info) return null;

  const vigente = p.edicao ? info.codigo : info.padrao;
  const vigenteNome = p.edicao ? info.nome : info.padrao_nome;
  const escolhidoNum = p.escolhido === "" ? null : codigoNumerico(p.escolhido);
  const escolhidoNome =
    escolhidoNum === null
      ? null
      : (p.lista.vendedores.find((v) => v.codigo === escolhidoNum)?.nome ?? null);
  const efetivo = escolhidoNum ?? vigente;
  const diferenteDaCarteira = efetivo !== null && info.padrao !== null && efetivo !== info.padrao;
  const pode = (p.lista.pode_escolher || info.pode_escolher) && !p.somenteLeitura;

  const opcoes = [
    { value: "", label: "Selecione o vendedor" },
    ...p.lista.vendedores
      .filter((v) => v.codigo !== vigente)
      .map((v) => ({ value: String(v.codigo), label: `${v.nome} (${v.codigo})` })),
  ];

  return (
    <div className="ped-vendedor" data-testid="ped-vendedor">
      <div className="ped-vendedor__linha">
        <span className="ped-campo__rot">Vendedor</span>
        <b data-testid="ped-vendedor-atual">
          {escolhidoNum !== null
            ? rotulo(escolhidoNum, escolhidoNome)
            : rotulo(vigente, vigenteNome)}
        </b>
        {info.padrao !== null && !diferenteDaCarteira && (
          <span className="ped-vendedor__dica">da carteira</span>
        )}
        {pode && !aberto && (
          <PedPill onClick={() => setAberto(true)} data-testid="ped-vendedor-outro">
            Outro vendedor…
          </PedPill>
        )}
      </div>
      {pode && aberto && (
        <PedCampos colunas={2}>
          <PedSelect
            rotulo="Outro vendedor"
            valor={p.escolhido}
            opcoes={opcoes}
            onMudar={(v) => {
              p.onEscolher(v);
              const nome = p.lista.vendedores.find((x) => String(x.codigo) === v)?.nome ?? null;
              const r = motivoSugerido(p.motivo, sugerido.current, nome);
              sugerido.current = r.sugestao;
              if (r.motivo !== p.motivo) p.onMotivo(r.motivo);
            }}
            aria="Outro vendedor para este pedido"
          />
          <PedCampo
            rotulo="Motivo da troca"
            valor={p.motivo}
            onMudar={p.onMotivo}
            maxLength={200}
            placeholder="Por que não é o da carteira?"
            aria="Motivo da troca de vendedor"
          />
        </PedCampos>
      )}
      {pode && aberto && (
        <PedPill
          onClick={() => {
            p.onEscolher("");
            p.onMotivo("");
            sugerido.current = "";
            setAberto(false);
          }}
          data-testid="ped-vendedor-voltar"
        >
          {p.edicao ? "Manter o vendedor gravado" : "Usar o da carteira"}
        </PedPill>
      )}
      {diferenteDaCarteira && (
        <div className="ped-avisos" role="status" data-testid="ped-vendedor-aviso">
          <span className="ped-avisos__item">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
            Vendedor diferente da carteira do cliente ({rotulo(info.padrao, info.padrao_nome)}).
            {p.escolhido !== "" ? " O motivo fica registrado no pedido." : ""}
          </span>
        </div>
      )}
    </div>
  );
}
