import {
  FinCard,
  FinCruz,
  FinGlobo,
  FinHero,
  FinMeioTom,
  FinPill,
  FinPontos,
  FinRaiz,
  FinRotulo,
  FinTitulo,
  FinVazio,
} from "./FinKit";

/* ============================================================
   FinAmostras — folha de amostras da identidade (swatches, tipografia, componentes, modo papel).
   NÃO entra em nenhuma janela nem rota: é renderizada só pela captura (tema/capturar-fin.mjs) para a prova visual.
   Valores de PROVA genéricos; nenhum dado real.
   ============================================================ */

const SWATCHES: [string, string][] = [
  ["petróleo", "--fin-petroleo"],
  ["petróleo 2", "--fin-petroleo-2"],
  ["teal de marca", "--fin-teal-marca"],
  ["teal vivo", "--fin-teal-vivo"],
  ["névoa", "--fin-nevoa"],
  ["prata", "--fin-prata"],
  ["fio", "--fin-prata-fio"],
  ["abismo", "--fin-abismo"],
  ["abismo 2", "--fin-abismo-2"],
  ["cartão", "--fin-cartao"],
  ["papel", "--fin-papel"],
  ["ok", "--fin-ok"],
  ["aviso", "--fin-aviso"],
  ["risco", "--fin-risco"],
];

export function FinAmostras() {
  return (
    <FinRaiz className="p-6" style={{ width: 1180 }}>
      <FinRotulo>
        Identidade do Financeiro · folha de amostras <FinCruz />
      </FinRotulo>
      <FinTitulo as="h1" teal texto="Less noise / more *impact*" className="mt-2 text-[34px]" />

      <FinRotulo className="mb-2 mt-6">Paleta</FinRotulo>
      <div className="grid grid-cols-7 gap-2">
        {SWATCHES.map(([nome, token]) => (
          <div
            key={token}
            className="overflow-hidden rounded-xl border border-[color:var(--fin-borda)]"
          >
            <div className="h-11" style={{ background: `var(${token})` }} />
            <div className="px-2 py-1.5 text-[12px]" style={{ background: "var(--fin-card-2)" }}>
              <div className="font-semibold">{nome}</div>
              <div className="fin-muted fin-num">{token}</div>
            </div>
          </div>
        ))}
      </div>

      <FinRotulo className="mb-2 mt-6">Tipografia</FinRotulo>
      <FinCard className="grid grid-cols-3 gap-6 p-4">
        <div>
          <FinTitulo as="h2" texto="Contas a *receber*" className="text-[22px]" />
          <div className="fin-t2 mt-1 text-[12px]">
            Título: caixa alta, palavra-chave em negrito
          </div>
        </div>
        <div>
          <FinRotulo>Brand colors</FinRotulo>
          <div className="mt-1 flex items-center gap-2">
            <FinCruz tipo="traco" />
            <span className="fin-t2 text-[12px]">legenda com traço curto</span>
          </div>
        </div>
        <div>
          <div className="fin-num text-[26px] font-bold leading-none">R$ 146.320,80</div>
          <div className="fin-t2 mt-1 text-[12px]">Números: sempre Inter, tabulares (1 ≠ I)</div>
        </div>
      </FinCard>

      <FinRotulo className="mb-2 mt-6">Componentes</FinRotulo>
      <div className="grid grid-cols-3 gap-3">
        <FinCard className="p-4">
          <FinRotulo>FinCard</FinRotulo>
          <div className="fin-num mt-2 text-[22px] font-bold">R$ 88.415,60</div>
          <div className="fin-risco fin-num mt-1 text-[12px]">Vencido: R$ 6.980,25</div>
        </FinCard>
        <FinCard papel className="p-4">
          <FinRotulo>FinCard papel</FinRotulo>
          <div className="fin-ok fin-num mt-2 text-[22px] font-bold">R$ 57.905,20</div>
          <div className="fin-aviso fin-num mt-1 text-[12px]">Vence hoje: R$ 1.450,00</div>
        </FinCard>
        <FinCard className="p-4">
          <FinRotulo>FinPill</FinRotulo>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <FinPill>Contorno</FinPill>
            <FinPill ativa>Ativa</FinPill>
            <FinPill cheia>Cheia</FinPill>
            <FinPill petroleo>Petróleo</FinPill>
            <FinPill compacta>Compacta</FinPill>
          </div>
        </FinCard>
      </div>

      <FinRotulo className="mb-2 mt-6">
        FinHero (textura: pontos + cruz, meio-tom, globo estático, fio de luz)
      </FinRotulo>
      <div className="overflow-hidden rounded-[14px] border border-[color:var(--fin-borda)]">
        <FinHero>
          <div className="px-5 py-4">
            <FinRotulo>
              Painel administrativo <FinCruz />
            </FinRotulo>
            <FinTitulo as="h2" teal texto="*FINANCEIRO*" className="mt-1.5 text-[30px]" />
            <div className="fin-t2 mt-1 flex items-center gap-2 text-[12px]">
              <FinCruz tipo="traco" /> hero com textura
            </div>
          </div>
        </FinHero>
      </div>

      <FinRotulo className="mb-2 mt-6">Texturas isoladas e estado vazio</FinRotulo>
      <div className="grid grid-cols-4 gap-3">
        <div className="h-[110px] overflow-hidden rounded-xl border border-[color:var(--fin-borda)]">
          <FinPontos />
        </div>
        <div className="h-[110px] overflow-hidden rounded-xl border border-[color:var(--fin-borda)]">
          <FinMeioTom />
        </div>
        <div className="h-[110px] overflow-hidden rounded-xl border border-[color:var(--fin-borda)] bg-[color:var(--fin-preto)]">
          <FinGlobo />
        </div>
        <FinVazio titulo="Sem lançamentos em aberto" texto="no período selecionado" />
      </div>

      <FinRotulo className="mb-2 mt-6">
        Modo papel (relatórios e impressão — aplicação na fase 4)
      </FinRotulo>
      <FinRaiz papel className="rounded-[14px] border border-[color:var(--fin-borda)] p-4">
        <FinTitulo as="h2" texto="DRE *gerencial*" className="text-[20px]" />
        <div className="fin-t2 mt-1 text-[12px]">
          Papel #f8f8f8 · cartão #fff · texto petróleo escuro
        </div>
        <div className="mt-3 grid grid-cols-3 gap-3">
          <FinCard className="p-3">
            <FinRotulo>Receitas</FinRotulo>
            <div className="fin-ok fin-num mt-1 text-[20px] font-bold">R$ 111.500,00</div>
          </FinCard>
          <FinCard className="p-3">
            <FinRotulo>Despesas</FinRotulo>
            <div className="fin-risco fin-num mt-1 text-[20px] font-bold">R$ 88.650,60</div>
          </FinCard>
          <FinCard className="p-3">
            <FinRotulo>Atenção</FinRotulo>
            <div className="fin-aviso fin-num mt-1 text-[20px] font-bold">R$ 1.450,00</div>
          </FinCard>
        </div>
      </FinRaiz>
    </FinRaiz>
  );
}
