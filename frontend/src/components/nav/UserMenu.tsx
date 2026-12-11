import { useRouter } from "@tanstack/react-router";
import { ChevronDown, LogOut } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuthStore } from "@/stores/useAuthStore";

/* ============================================================
   UserMenu — o menu do usuário no header.

   🔴 POR QUE ELE NASCEU (Hamilton, 15/09/2026: *"faça o botão de logoff
   funcionar"*): o canto direito do header tinha as iniciais, o nome e um
   `ChevronDown` — dentro de uma `<div>` SEM `onClick`. A seta para baixo é
   um contrato visual: quem a vê espera que abra alguma coisa. Não abria
   nada, e não havia como sair do sistema pela tela.

   É a mesma lei que as abas de portal já obedecem com o rótulo `soon` —
   *"honestidade de UI: portal que ainda não existe se declara e não finge
   clique"* (`routes/index.tsx`). O chevron fingia.

   ── O QUE TEM DENTRO ──────────────────────────────────────────────────
   Só "Sair". O V1 mostrava "Ajustes" ao lado dele (ver o `ProfileCard` de
   lá), mas no V2 esse item apontaria para uma tela que ainda não existe —
   e um item morto no menu repetiria, por dentro, o defeito que este
   componente conserta.

   O cabeçalho do menu mostra nome + empresa porque o gatilho só cabe o
   primeiro nome: quem tem duas empresas precisa ver em qual está antes de
   sair. É leitura, não ação.
   ============================================================ */
export function UserMenu() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  if (!user) return null;

  const nome = [user.nome, user.sobrenome].filter(Boolean).join(" ").trim();
  /* As iniciais saem do nome REAL — o "HM" era literal no header, e teria
     ficado "HM" para qualquer pessoa que logasse. */
  const iniciais =
    [user.nome?.[0], user.sobrenome?.[0]].filter(Boolean).join("").toUpperCase() || "?";

  function sair() {
    /* O store avisa o backend (`POST /auth/logout` → `sessions.deactivate`),
       limpa `sm_token` e `sm_auth_state`, e zera o estado. Sem a chamada ao
       backend a sessão ficava ATIVA no servidor e seguia contando para o
       limite de dispositivos — a causa do 409 ao sair e voltar. */
    logout();
    void router.navigate({ to: "/login" });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Menu de ${nome || "usuário"}`}
          className="flex items-center gap-2 rounded-md cursor-pointer border border-chassis-border bg-chassis-surface/70 px-1.5 py-1 text-chassis-text transition hover:bg-chassis-border/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-teal-glow/60"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded border border-chassis-border bg-chassis-border/60 font-mono text-[12px] font-semibold text-chassis-text">
            {iniciais}
          </span>
          <span className="pr-1 text-[12px] font-medium">{user.nome || nome}</span>
          <ChevronDown className="h-3 w-3 text-chassis-muted" />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="min-w-[220px] border-chassis-border bg-chassis-surface text-chassis-text"
      >
        <DropdownMenuLabel className="pb-1">
          <span className="block text-[12px] font-medium leading-tight">{nome}</span>
          {user.empresa && (
            <span className="block text-[12px] font-normal leading-tight text-chassis-muted">
              {user.empresa}
            </span>
          )}
        </DropdownMenuLabel>

        <DropdownMenuSeparator className="bg-chassis-border" />

        <DropdownMenuItem
          onSelect={sair}
          className="cursor-pointer gap-2 text-[12px] focus:bg-chassis-border/60 focus:text-chassis-text"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden />
          Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
