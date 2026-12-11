import axios from "axios";
import { toast } from "sonner";
import { MSG_SEM_ACESSO } from "@/lib/permissoes";

/**
 * Client HTTP canônico do V2 — espelha e:\Sistemas_ia\RepOne\src\shared\lib\api.ts (V1).
 * Injeta o Bearer token (mesma chave "sm_token" do localStorage) em toda chamada.
 */
// Fallback aponta pra API de produção — o backend V1 local não alcança o
// Pgpool interno (10.100.33.74) de fora da rede da SaveInCloud, então testar
// login/CRUD localmente só funciona contra a API real. Ver PDIR 2026-07-04.
// Em dev a base é RELATIVA ("/api"): o proxy do vite.config repassa pro backend
// real servidor→servidor, porque o CORS de produção só aceita a origem sm-v2.
export const api = axios.create({
  baseURL: import.meta.env.DEV
    ? "/api"
    : (import.meta.env.VITE_API_URL || "https://sm-v2.softham.com.br") + "/api",
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("sm_token");
  // quem já fixou o token (a fila de visitas, que tem dono) não é sobrescrito
  if (token && !config.headers.Authorization) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/** Chave lida pela tela de login pra explicar POR QUE o usuário caiu. */
export const LOGOUT_REASON_KEY = "repone.logout.reason";

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const code = error.response?.data?.code;

    /* Grupo de usuário sem acesso à tela: o backend responde 403 FORBIDDEN_MENU. Aviso único (id fixo —
       várias chamadas da mesma tela não empilham toasts) e o erro segue para quem chamou. */
    if (status === 403 && code === "FORBIDDEN_MENU") {
      toast.error(error.response?.data?.message || MSG_SEM_ACESSO, { id: "perm-denied" });
      error.isPermissionDenied = true;
    }

    // IRIS desligada não é sessão inválida — a feature trata, ninguém é deslogado.
    if (status === 401 && code !== "IRIS_DISABLED") {
      // SESSION_REVOKED = alguém entrou com este usuário em outro dispositivo
      // (kick do forceLogin). Guardamos o motivo pro login exibir.
      if (code === "SESSION_REVOKED") {
        sessionStorage.setItem(
          LOGOUT_REASON_KEY,
          "Sua sessão foi encerrada porque este usuário entrou em outro dispositivo.",
        );
      } else if (code === "USUARIO_INATIVO") {
        sessionStorage.setItem(LOGOUT_REASON_KEY, error.response.data.message);
      } else if (code === "INVALID_TOKEN") {
        sessionStorage.setItem(LOGOUT_REASON_KEY, "Sua sessão expirou. Entre novamente.");
      }
      localStorage.removeItem("sm_token");
      localStorage.removeItem("sm_auth_state");
      // Fora da tela de login → volta pra ela (o guard do cockpit também cobre,
      // mas o interceptor garante mesmo com janelas MDI abertas).
      if (!window.location.pathname.startsWith("/login")) {
        window.location.href = "/login";
      }
    }
    return Promise.reject(error);
  },
);
