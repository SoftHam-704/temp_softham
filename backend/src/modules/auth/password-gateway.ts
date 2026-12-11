import bcrypt from "bcryptjs";
import type { PasswordGateway } from "./ports";

/**
 * PONTE DE SENHA (padrão Clinicas, PLANO-MIGRACAO-V2-NATIVO.md §4 Fase 1, herança
 * ruim #1 do checklist §5): aceita bcrypt OU o legado de `user_nomes.senha` em texto
 * puro (sem prefixo). A distinção é só o prefixo `$2` (todo hash bcrypt começa com
 * `$2a$`/`$2b$`/`$2y$`) — nunca tenta `bcrypt.compare` contra texto puro (formato errado
 * já falharia, mas o `startsWith` evita gastar CPU/gerar exceção à toa).
 */
export const passwordGateway: PasswordGateway = {
  async compare(plain, stored) {
    if (stored.startsWith("$2")) {
      return bcrypt.compare(plain, stored);
    }
    return plain === stored;
  },
  async hash(plain) {
    return bcrypt.hash(plain, 10);
  },
};
