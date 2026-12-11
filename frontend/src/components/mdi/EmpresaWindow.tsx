/**
 * DADOS DA EMPRESA — a janela.
 *
 * ── O que ela NÃO tem, e por quê ──────────────────────────────────────────
 * Sem grade e sem "Novo": há UMA empresa por tenant, e a janela abre direto
 * na ficha. Sem "Excluir": ninguém apaga a própria empresa — o botão existiria
 * só para dar erro, e botão que não leva a lugar nenhum é o que o Rito do
 * Módulo proíbe.
 *
 * ── Herança de forms, com o ciclo de um registro só ───────────────────────
 * Usa `useCadastro` + `FormRenderer` como todo CRUD da casa (nav lateral,
 * seções com scroll-spy, máscaras, validação). A diferença está no
 * `EmpresaForm`, que sempre faz `PUT` — nunca `POST`. Ver o comentário lá.
 */
import * as React from "react";
import { Building2, Save, AlertTriangle, Upload, X } from "lucide-react";
import { useCadastro, FormRenderer, FichaHeader } from "@/components/form/FormKit";
import { empresaForm, type EmpresaForm } from "@/lib/forms/EmpresaForm";

export function EmpresaWindow() {
  const cad = useCadastro(empresaForm as EmpresaForm);
  const [carregando, setCarregando] = React.useState(true);
  const [erro, setErro] = React.useState<string | null>(null);
  const [ok, setOk] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const firstFieldRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const linhas = await empresaForm.list();
        if (!vivo) return;
        /* Base sem linha de empresa abre em branco — é situação real, não
           falha. O `open` do hook aceita o registro vazio. */
        cad.open(linhas[0] ?? empresaForm.emptyRecord());
      } catch (e) {
        if (vivo) {
          setErro(
            e instanceof Error && /403|permiss/i.test(e.message)
              ? "Só o administrador master vê os dados da empresa."
              : "Não foi possível carregar agora.",
          );
        }
      } finally {
        if (vivo) setCarregando(false);
      }
    })();
    return () => {
      vivo = false;
    };
    /* Uma vez ao montar: o `cad` muda a cada tecla e recarregaria o form
       inteiro, descartando o que a pessoa digitou. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const salvar = async () => {
    setErro(null);
    setOk(false);
    try {
      await cad.salvar();
      setOk(true);
      /* O aviso some sozinho: um "salvo" permanente na tela vira ruído e
         deixa dúvida sobre QUAL save ele confirma. */
      window.setTimeout(() => setOk(false), 2600);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  /* O logotipo vira base64 no browser — é como o V1 guarda (coluna `text`),
     e trocar para upload de arquivo exigiria storage que o V2 ainda não tem.
     O limite existe porque a imagem viaja em TODA leitura da empresa: a do
     lab já tem 260 KB, e sem teto alguém cola um PNG de 5 MB aqui. */
  const escolherLogo = (arquivo?: File) => {
    if (!arquivo) return;
    if (arquivo.size > 512 * 1024) {
      setErro("O logotipo precisa ter até 512 KB. Reduza a imagem e tente de novo.");
      return;
    }
    const fr = new FileReader();
    fr.onload = () => cad.upd("logotipo", String(fr.result ?? ""));
    fr.readAsDataURL(arquivo);
  };

  if (carregando) {
    return (
      <div className="space-y-3 p-6">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-10 animate-pulse rounded bg-white/[0.04]" />
        ))}
      </div>
    );
  }

  if (erro && !cad.draft.nome) {
    return (
      <div className="flex items-start gap-2 p-6 text-[13px] text-muted-foreground">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-attention" aria-hidden />
        {erro}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <FichaHeader
        icon={Building2}
        eyebrow="Utilitários · Dados da Empresa"
        title={cad.draft.nome || "Cadastro da empresa"}
        subtitle={
          cad.draft.cidade
            ? `${cad.draft.cidade}${cad.draft.uf ? "/" + cad.draft.uf : ""}`
            : "Preencha o CNPJ para buscar na Receita"
        }
        dirty={cad.dirty}
      />

      <div className="min-h-0 flex-1 overflow-auto">
        <FormRenderer
          form={empresaForm}
          cad={cad}
          onSubmit={salvar}
          firstFieldRef={firstFieldRef}
        />

        {/* O logotipo é o único campo que não cabe num input de texto — o
            `FormRenderer` desenha o rótulo, e o controle real vem aqui. */}
        <div className="border-t border-white/10 px-5 py-4">
          <div className="flex items-center gap-4">
            {cad.draft.logotipo ? (
              <img
                src={cad.draft.logotipo}
                alt="Logotipo da empresa"
                className="h-16 w-16 rounded-md object-contain ring-1 ring-white/10"
              />
            ) : (
              <div className="grid h-16 w-16 place-items-center rounded-md bg-white/[0.04] text-muted-foreground ring-1 ring-white/10">
                <Building2 className="h-6 w-6" aria-hidden />
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex min-h-9 items-center gap-2 rounded-md border border-white/15 px-3 text-[13px] transition hover:bg-white/[0.06]"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden />
                {cad.draft.logotipo ? "Trocar" : "Enviar"} logotipo
              </button>
              {cad.draft.logotipo && (
                <button
                  type="button"
                  /* Remover é ação EXPLÍCITA — a lei "EM BRANCO PRESERVA" diz
                     que campo vazio não apaga; este botão é o "apagar de
                     verdade" que ela exige. */
                  onClick={() => cad.upd("logotipo", "")}
                  className="inline-flex min-h-9 items-center gap-2 rounded-md border border-risk/40 px-3 text-[13px] text-risk transition hover:bg-risk/10"
                >
                  <X className="h-3.5 w-3.5" aria-hidden /> Remover
                </button>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => escolherLogo(e.target.files?.[0])}
            />
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3 border-t border-white/10 bg-[oklch(0.16_0.02_220)] px-5 py-3">
        {erro && (
          <span className="flex items-center gap-1.5 text-[12.5px] text-risk">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> {erro}
          </span>
        )}
        {ok && <span className="text-[12.5px] text-iris">Dados da empresa salvos.</span>}
        <button
          type="button"
          onClick={salvar}
          disabled={cad.saving || !cad.dirty}
          className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-md bg-iris px-5 text-[14px] font-semibold text-background transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Save className="h-4 w-4" aria-hidden />
          {cad.saving ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </div>
  );
}
