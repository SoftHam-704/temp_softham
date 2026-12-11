import { toast } from "sonner";
import { AvisoNovaVersao } from "@/components/AvisoNovaVersao";

/** Mostra a mensagem de versão nova (o `id` fixo evita duplicar se a checagem disparar de novo). */
export function avisarNovaVersao(): void {
  toast.custom((id) => <AvisoNovaVersao id={id} />, {
    id: "nova-versao",
    duration: Infinity,
  });
}
