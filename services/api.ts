import axios from "axios";
import { router } from "expo-router";
import {
  getRefreshToken,
  getToken,
  removeToken,
  saveToken,
} from "../utils/authStorage";

const AUTH_REFRESH_EXCLUDED_PATHS = [
  "/auth/login",
  "/auth/register",
  "/auth/google",
  "/auth/forgot-password",
  "/auth/verify-code",
  "/auth/reset-password",
  "/auth/refresh",
];

export function isAuthRefreshExcluded(url?: string): boolean {
  if (!url) return false;
  const pathOnly = url.split("?")[0].replace(/^https?:\/\/[^/]+/i, "");
  return AUTH_REFRESH_EXCLUDED_PATHS.some(
    (excluded) => pathOnly === excluded || pathOnly.endsWith(excluded),
  );
}

const api = axios.create({
  baseURL: process.env.EXPO_PUBLIC_API_URL || "http://localhost:3000",
  headers: {
    "Content-Type": "application/json",
  },
});

let refreshPromise: Promise<{
  accessToken: string;
  refreshToken: string;
}> | null = null;

async function refreshSessionTokens(): Promise<{
  accessToken: string;
  refreshToken: string;
}> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const currentRefreshToken = await getRefreshToken();

      if (!currentRefreshToken) {
        throw new Error("No refresh token");
      }

      const baseURL = api.defaults.baseURL || "http://localhost:3000";
      const res = await axios.post(`${baseURL}/auth/refresh`, {
        refreshToken: currentRefreshToken,
      });

      const newAccessToken = res.data?.accessToken;
      if (!newAccessToken) {
        throw new Error("Missing accessToken in refresh response");
      }

      const newRefreshToken = res.data?.refreshToken ?? currentRefreshToken;
      await saveToken(newAccessToken, newRefreshToken);

      return {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
      };
    })().finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
}

api.interceptors.request.use(
  async (config) => {
    const token = await getToken();

    if (token) {
      config.headers = config.headers ?? {};
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error),
);

/* =========================
   RESPONSE INTERCEPTOR
   (AUTO REFRESH TOKEN)
========================= */
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !isAuthRefreshExcluded(originalRequest.url)
    ) {
      originalRequest._retry = true;

      try {
        const { accessToken } = await refreshSessionTokens();
        originalRequest.headers = originalRequest.headers ?? {};
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;

        return api(originalRequest);
      } catch (err) {
        await removeToken();
        router.replace("/login");
        return Promise.reject(err);
      }
    }

    return Promise.reject(error);
  },
);

export default api;
