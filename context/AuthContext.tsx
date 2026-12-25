import api from "@/services/api";
import { isDefinitiveAuthError } from "@/services/authRefreshCoordinator";
import { getRefreshToken, getToken, removeToken, saveToken } from "@/utils/authStorage";
import React, { createContext, useContext, useEffect, useState } from "react";


interface User {
  id_usuario: number;
  email: string;
  nombre: string;
  nivel: number;
  puntos: number;
  fecha_registro: string;
  avatar_url: string | null;
}


interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (accessToken: string, refreshToken: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    checkUser();
  }, []);

  const checkUser = async () => {
    const token = await getToken();
    console.log("CHECK USER - token existe:", !!token);

    if (!token) {
      setLoading(false);
      return;
    }

    try {
      const res = await api.get("/auth/me");
      console.log("CHECK USER - /auth/me OK:", res.data);
      setUser(res.data.user);
    } catch (error: any) {
      console.log("CHECK USER - error:", error?.response?.status, error?.message);
      if (isDefinitiveAuthError(error)) {
        await removeToken();
      }
      setUser(null);
    } finally {
      console.log("CHECK USER - loading → false");
      setLoading(false);
    }
  };

  const login = async (accessToken: string, refreshToken: string) => {
    await saveToken(accessToken, refreshToken);

    const res = await api.get("/auth/me");
    setUser(res.data.user);
  };

  const logout = async () => {
    const refreshToken = await getRefreshToken();
    await removeToken();
    setUser(null);

    try {
      if (refreshToken) {
        await api.post("/auth/logout", { refreshToken });
      }
    } catch (error) {
      console.log("Error cerrando sesión:", error);
    }
  };

  const refreshUser = async () => {
    try {
      const res = await api.get("/auth/me");
      setUser(res.data.user);
    } catch (e) {
      console.error("Error refreshing user:", e);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return context;
};
