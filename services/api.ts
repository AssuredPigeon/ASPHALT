import axios from "axios";
import { router } from "expo-router";
import {
  getRefreshToken,
  getSessionEpoch,
  getToken,
  removeToken,
  saveToken,
} from "../utils/authStorage";
import {
  createRefreshCoordinator,
  isAuthRefreshExcluded,
} from "./authRefreshCoordinator";

export { isAuthRefreshExcluded };

const api = axios.create({
  baseURL: process.env.EXPO_PUBLIC_API_URL || "http://localhost:3000",
  headers: {
    "Content-Type": "application/json",
  },
});

const refreshCoordinator = createRefreshCoordinator({
  getRefreshToken,
  getSessionEpoch,
  saveTokens: saveToken,
  clearTokens: removeToken,
  postRefresh: async (refreshToken: string) => {
    const baseURL = api.defaults.baseURL || "http://localhost:3000";
    const res = await axios.post(`${baseURL}/auth/refresh`, { refreshToken });
    return res.data;
  },
  onAuthFailure: () => {
    router.replace("/login");
  },
  retryRequest: (originalRequest) => api(originalRequest),
});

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
  (error) => refreshCoordinator.handleResponseError(error),
);

export default api;
