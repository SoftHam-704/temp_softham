import { useEffect, useState } from "react";
import { Building2, ChevronLeft, ChevronRight, Hash, Package } from "lucide-react";
import { type ErroDoPortal, type IndustriaDoPortal, type ListaDePedidos } from "./portalApi";
import { usePortalDados } from "./usePortalDados";
import { Carregando, EstadoVazio, Falha } from "./pecas";

/** Meus pedidos: o rótulo da situação vem PRONTO do servidor (J = «Aguardando o representante»); a cor só segue a letra. */
export function AbaPedidos({
  token,
  industria,
  recarga,
  aoErro,
}: {
  token: string;
  industria: IndustriaDoPortal | null;
  recarga: number;
  aoErro: (e: ErroDoPortal) => void;
}) {
  const [pagina, setPagina] = useState(1);
  useEffect(() => setPagina(1), [industria?.id]);
  const caminho = `/pedidos?pagina=${pagina}${industria ? `&industria=${industria.id}` : ""}`;
  const { dados, carregando, erro } = usePortalDados<ListaDePedidos>(
    token,
    caminho,
    aoErro,
    recarga,
  );

  if (carregando) return <Carregando texto="Buscando seus pedidos…" />;
  if (erro) return <Falha erro={erro} />;
  if (!dados || dados.pedidos.length === 0) {
    return (
      <EstadoVazio
        icone={<Package size={26} aria-hidden />}
        titulo="Nenhum pedido encontrado"
        texto={industria ? "Tente escolher outra indústria." : "Seus pedidos aparecem aqui."}
      />
    );
  }
  const paginas = Math.max(1, Math.ceil(dados.paginacao.total / dados.paginacao.por_pagina));
  return (
    <>
      {!industria && (
        <p
          className="pl-mudo"
          style={{ margin: "0 0 8px", display: "flex", gap: 6, alignItems: "center" }}
        >
          <Building2 size={14} aria-hidden /> Mostrando todas as suas indústrias.
        </p>
      )}
      {dados.pedidos.map((p) => (
        <div
          key={`${p.industria.id}-${p.pedido}`}
          className={`pl-pedido pl-sit-${p.situacao}`}
          data-testid="pedido-card"
        >
          <div className="pl-pedido-topo">
            <span className="pl-chip">{p.situacao_txt}</span>
            <span className="pl-mudo">{p.industria.nome}</span>
          </div>
          <div className="pl-pedido-base">
            <div>
              <div className="pl-num">
                <Hash size={12} aria-hidden /> {p.pedido}
              </div>
              {p.oc && <div className="pl-mudo">OC: {p.oc}</div>}
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="pl-valor">{p.total_txt}</div>
              <div className="pl-mudo">{p.data}</div>
            </div>
          </div>
        </div>
      ))}
      {paginas > 1 && (
        <div className="pl-paginas">
          <button
            type="button"
            className="pl-pag-btn"
            aria-label="Página anterior"
            disabled={pagina <= 1}
            onClick={() => setPagina((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft size={16} />
          </button>
          <span className="pl-mudo">
            {pagina} / {paginas}
          </span>
          <button
            type="button"
            className="pl-pag-btn"
            aria-label="Próxima página"
            disabled={pagina >= paginas}
            onClick={() => setPagina((p) => Math.min(paginas, p + 1))}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </>
  );
}
