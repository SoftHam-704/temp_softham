/**
 * Namespace /parametros — preferências operacionais por usuário.
 *
 * A trava de nível vive nos HANDLERS, não numa linha só de `use`: ler os
 * próprios parâmetros é direito de qualquer usuário autenticado; ler os de
 * OUTRO exige gerência. Uma trava única no router não saberia distinguir os
 * dois casos — e é justamente essa distinção que impede a tela de virar um
 * visualizador de senha de e-mail alheia.
 */
import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import {
  listarUsuariosHandler,
  getParametrosHandler,
  salvarParametrosHandler,
  testarEmailHandler,
} from "./parametros.controller";

export const parametrosRoutes = Router();

parametrosRoutes.use(authMiddleware);

/* `/users` ANTES do `/:userId` — na ordem inversa, "users" cairia no
   parâmetro de rota e o handler tentaria buscar o usuário de id "users". */
parametrosRoutes.get("/users", listarUsuariosHandler);
parametrosRoutes.get("/", getParametrosHandler);
parametrosRoutes.get("/:userId", getParametrosHandler);
/* F10e-3: «Testar conexão» do SMTP do PRÓPRIO usuário (a do token): conecta, negocia TLS e autentica; não envia mensagem. */
parametrosRoutes.post("/email/testar", testarEmailHandler);
parametrosRoutes.post("/", salvarParametrosHandler);
