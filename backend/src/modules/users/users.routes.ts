/**
 * Namespace /users — a base de usuários e as políticas de grupo.
 *
 * A LISTA DE USUÁRIOS é só do MASTER (D-14, Hamilton 04/12/2026): não leva a senha (ver `CAMPOS_USUARIO` no
 * controller), mas diz de cada um se tem senha e como ela está guardada. O único consumidor é a janela Usuários — a
 * ficha de vendedor escolhe o usuário por uma lista própria e enxuta (`GET /sellers/user-options`, gerência para
 * cima, sem senha nem papel). A ESCRITA exige MASTER, checada dentro de cada
 * handler — criar, editar ou inativar usuário é ato de administração. O DELETE não apaga: inativa (users.acesso).
 */
import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { LEVEL, requireLevel } from "../../shared/roles";
import {
  listarUsuariosHandler,
  criarUsuarioHandler,
  atualizarUsuarioHandler,
  excluirUsuarioHandler,
  listarGruposHandler,
  salvarGrupoHandler,
  excluirGrupoHandler,
  obterPermissoesGrupoHandler,
  salvarPermissoesGrupoHandler,
} from "./users.controller";

export const usersRoutes = Router();

usersRoutes.use(authMiddleware);

/* `/groups` ANTES das rotas com `:codigo` — na ordem inversa, "groups"
   cairia no parâmetro e o handler buscaria o usuário de código "groups". */
usersRoutes.get("/groups", listarGruposHandler);
usersRoutes.post("/groups", salvarGrupoHandler);
usersRoutes.put("/groups/:grupo", salvarGrupoHandler);
usersRoutes.delete("/groups/:grupo", excluirGrupoHandler);
/* A MATRIZ de permissões do grupo (MASTER). Mais específica que `/groups/:grupo` só no método/segmento. */
usersRoutes.get("/groups/:grupo/permissions", obterPermissoesGrupoHandler);
usersRoutes.put("/groups/:grupo/permissions", salvarPermissoesGrupoHandler);

usersRoutes.get("/", requireLevel(LEVEL.MASTER), listarUsuariosHandler);
usersRoutes.post("/", criarUsuarioHandler);
usersRoutes.put("/:codigo", atualizarUsuarioHandler);
usersRoutes.delete("/:codigo", excluirUsuarioHandler);
