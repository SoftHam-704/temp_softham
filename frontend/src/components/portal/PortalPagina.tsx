import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Award,
  BarChart2,
  Building2,
  MapPin,
  Package,
  RotateCcw,
  Send,
} from "lucide-react";
import {
  ErroDoPortal,
  TEXTO_LINK_VENCIDO,
  chamarPortal,
  lerTokenDoLink,
  type Painel,
  type TabelaDePrecos,
  type Validacao,
} from "./portalApi";
import { usePortalDados } from "./usePortalDados";
import { AbaPedidos } from "./AbaPedidos";
import { AbaCotar } from "./AbaCotar";
import { AbaAbc } from "./AbaAbc";
import { AbaRecompra } from "./AbaRecompra";
import { AbaPainel } from "./AbaPainel";
import { TabelaDePrecosImpressao } from "./TabelaDePrecosImpressao";
import { Carregando } from "./pecas";
import "./portal.css";

type Aba = "pedidos" | "cotar" | "abc" | "recompra" | "painel";

const ABAS: { id: Aba; rotulo: string; Icone: typeof Package }[] = [
  { id: "pedidos", rotulo: "Pedidos", Icone: Package },
  { id: "cotar", rotulo: "Cotar", Icone: Send },
  { id: "abc", rotulo: "ABC", Icone: Award },
  { id: "recompra", rotulo: "Recompra", Icone: RotateCcw },
  { id: "painel", rotulo: "Painel", Icone: BarChart2 },
];

function TelaCheia({
  icone,
  titulo,
  texto,
  acao,
}: {
  icone: ReactNode;
  titulo: string;
  texto: string;
  acao?: ReactNode;
}) {
  return (
    <div className="pl-raiz pl-tela-cheia">
      <div className="pl-card" role="alert">
        <div style={{ marginBottom: 12 }}>{icone}</div>
        <h1 className="pl-h" style={{ fontSize: 18 }}>
          {titulo}
        </h1>
        <p className="pl-mudo" style={{ margin: "8px 0 0" }}>
          {texto}
        </p>
        {acao}
      </div>
    </div>
  );
}

/** A página pública do lojista. Tudo vem do servidor pelo link; nada daqui conhece o app do REP. */
export function PortalPagina() {
  // undefined = ainda lendo o fragmento (o servidor não o enxerga); null = sem link utilizável
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    document.documentElement.lang = "pt-BR"; // a casca do app declara «en»; a tela do lojista é em português
    setToken(lerTokenDoLink());
  }, []);

  const [linkMorto, setLinkMorto] = useState(false);
  const aoErro = useCallback((e: ErroDoPortal) => {
    if (e.tipo === "link") setLinkMorto(true);
  }, []);

  const validacao = usePortalDados<Validacao>(
    token ? token : null,
    token ? "/validate" : null,
    aoErro,
  );
  const [aba, setAba] = useState<Aba>("painel");
  const [industriaId, setIndustriaId] = useState<number | null>(null);
  const [texto, setTexto] = useState("");
  const [recargaPedidos, setRecargaPedidos] = useState(0);

  const industrias = useMemo(() => validacao.dados?.industrias ?? [], [validacao.dados]);
  const industria = useMemo(
    () => industrias.find((i) => i.id === industriaId) ?? null,
    [industrias, industriaId],
  );
  // uma indústria só: não há o que escolher
  useEffect(() => {
    if (industrias.length === 1 && industriaId === null) setIndustriaId(industrias[0]!.id);
  }, [industrias, industriaId]);

  const painel = usePortalDados<Painel>(
    token ? token : null,
    token && industria ? `/painel?industria=${industria.id}` : null,
    aoErro,
  );

  const adicionarLinhas = useCallback((linhas: string[]) => {
    setTexto((t) => [t.replace(/\s+$/, ""), ...linhas].filter(Boolean).join("\n"));
    setAba("cotar");
  }, []);

  /* ---- tabela de preços: o diálogo de impressão do navegador (salvar em PDF), sem biblioteca nova ---- */
  const [baixando, setBaixando] = useState(false);
  const [erroDaTabela, setErroDaTabela] = useState("");
  const [paraImprimir, setParaImprimir] = useState<TabelaDePrecos | null>(null);

  async function baixarTabela() {
    if (!token || !industria || baixando) return;
    setBaixando(true);
    setErroDaTabela("");
    try {
      const r = await chamarPortal<TabelaDePrecos>(
        token,
        "GET",
        `/tabela-precos?industria=${industria.id}`,
      );
      /* Os logotipos vêm à parte (rota leve, com limite próprio): falhou, a tabela sai sem logo, nunca sem tabela. */
      const logos = await chamarPortal<{
        representante: string | null;
        industria: string | null;
      }>(token, "GET", `/tabela-precos/logotipos?industria=${industria.id}`).catch(() => null);
      const d = r.dados;
      setParaImprimir(
        logos
          ? {
              ...d,
              representante: d.representante
                ? { ...d.representante, logotipo: logos.dados.representante }
                : null,
              industria: { ...d.industria, logotipo: logos.dados.industria },
            }
          : d,
      );
    } catch (e) {
      if (e instanceof ErroDoPortal) {
        aoErro(e);
        setErroDaTabela(e.texto);
      }
    } finally {
      setBaixando(false);
    }
  }

  useEffect(() => {
    if (!paraImprimir) return;
    const tituloAntes = document.title;
    document.title = `Tabela de precos - ${paraImprimir.industria.nome}`;
    const fim = () => {
      document.title = tituloAntes;
      setParaImprimir(null);
    };
    window.addEventListener("afterprint", fim, { once: true });
    // dois quadros: o documento de impressão já está no DOM quando o navegador tira a "foto" da página
    let q2 = 0;
    const q1 = requestAnimationFrame(() => {
      q2 = requestAnimationFrame(() => window.print());
    });
    return () => {
      cancelAnimationFrame(q1);
      cancelAnimationFrame(q2);
      window.removeEventListener("afterprint", fim);
    };
  }, [paraImprimir]);

  /* ---- telas inteiras ---- */
  if (token === undefined) {
    return (
      <div className="pl-raiz pl-tela-cheia">
        <Carregando texto="Validando acesso…" />
      </div>
    );
  }
  if (token === null || linkMorto || validacao.erro?.tipo === "link") {
    return (
      <TelaCheia
        icone={<AlertTriangle size={36} color="var(--pl-vermelho)" aria-hidden />}
        titulo="Link vencido ou cancelado"
        texto={TEXTO_LINK_VENCIDO}
      />
    );
  }
  if (validacao.carregando) {
    return (
      <div className="pl-raiz pl-tela-cheia">
        <Carregando texto="Validando acesso…" />
      </div>
    );
  }
  if (validacao.erro || !validacao.dados) {
    return (
      <TelaCheia
        icone={<AlertTriangle size={36} color="var(--pl-ambar)" aria-hidden />}
        titulo="Não foi possível abrir agora"
        texto={validacao.erro?.texto ?? "Tente de novo em instantes."}
        acao={
          <div className="pl-btn-linha" style={{ justifyContent: "center" }}>
            <button
              type="button"
              className="pl-btn pl-btn-escuro"
              onClick={() => window.location.reload()}
            >
              Tentar de novo
            </button>
          </div>
        }
      />
    );
  }

  const v = validacao.dados;
  return (
    <div className="pl-raiz">
      <header className="pl-topo">
        <div className="pl-topo-in">
          <div className="pl-marca">
            <span className="pl-marca-r">R</span> Portal do lojista
          </div>
          <div className="pl-ola">Olá,</div>
          <div className="pl-nome" data-testid="nome-do-cliente">
            {v.cliente.nome}
          </div>
          {(v.cliente.cidade || v.cliente.uf) && (
            <div className="pl-cidade">
              <MapPin size={13} aria-hidden />{" "}
              {[v.cliente.cidade, v.cliente.uf].filter(Boolean).join(" · ")}
            </div>
          )}
          <div className="pl-kpis">
            <div className="pl-kpi">
              <div className="pl-kpi-r">Pedidos</div>
              <div className="pl-kpi-v">{v.stats.total_pedidos}</div>
              <div className="pl-kpi-s">no histórico</div>
            </div>
            <div className="pl-kpi-div" />
            <div className="pl-kpi">
              <div className="pl-kpi-r">Faturado</div>
              <div className="pl-kpi-v" style={{ fontSize: 16 }}>
                {v.stats.total_faturado_txt}
              </div>
              <div className="pl-kpi-s">acumulado</div>
            </div>
          </div>
        </div>
      </header>

      <div className="pl-abas-faixa">
        <div className="pl-abas" role="tablist" aria-label="Seções do portal">
          {ABAS.map(({ id, rotulo, Icone }) => (
            <button
              key={id}
              type="button"
              role="tab"
              className="pl-aba"
              aria-selected={aba === id}
              onClick={() => setAba(id)}
              data-testid={`aba-${id}`}
            >
              <Icone size={16} aria-hidden />
              {rotulo}
            </button>
          ))}
        </div>
      </div>

      <main className="pl-conteudo">
        {industrias.length > 0 && (
          <div className="pl-linha-industria">
            <Building2 size={16} aria-hidden />
            <select
              className="pl-select"
              aria-label="Indústria"
              value={industriaId === null ? "" : String(industriaId)}
              onChange={(e) => setIndustriaId(e.target.value ? Number(e.target.value) : null)}
              data-testid="industria"
            >
              <option value="">
                {aba === "pedidos" ? "Todas as indústrias" : "Escolha a indústria"}
              </option>
              {industrias.map((i) => (
                <option key={i.id} value={String(i.id)}>
                  {i.nome}
                </option>
              ))}
            </select>
          </div>
        )}

        {aba === "pedidos" && (
          <AbaPedidos
            token={token}
            industria={industria}
            recarga={recargaPedidos}
            aoErro={aoErro}
          />
        )}
        {aba === "cotar" && (
          <AbaCotar
            token={token}
            industria={industria}
            texto={texto}
            aoMudarTexto={setTexto}
            painel={painel}
            aoAdicionar={adicionarLinhas}
            aoErro={aoErro}
            aoEnviado={() => setRecargaPedidos((n) => n + 1)}
            aoVerPedidos={() => setAba("pedidos")}
            aoBaixarTabela={() => void baixarTabela()}
            baixandoTabela={baixando}
            erroDaTabela={erroDaTabela}
          />
        )}
        {aba === "abc" && <AbaAbc token={token} industria={industria} aoErro={aoErro} />}
        {aba === "recompra" && (
          <AbaRecompra
            token={token}
            industria={industria}
            aoErro={aoErro}
            aoAdicionar={adicionarLinhas}
          />
        )}
        {aba === "painel" && (
          <AbaPainel industria={industria} painel={painel} aoAdicionar={adicionarLinhas} />
        )}
      </main>

      {paraImprimir && <TabelaDePrecosImpressao dados={paraImprimir} />}
    </div>
  );
}
