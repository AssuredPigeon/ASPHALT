import api from "@/services/api";
import { getRefreshToken, getToken, removeToken, saveToken } from "@/utils/authStorage";
import AsyncStorage from "@react-native-async-storage/async-storage";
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
  loginAsGuest: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const GUEST_NAMES = [
  "Ruta Libre", "Viajero Asfalto", "Eco Conductor", "Bache Hunter", 
  "Explorador Vial", "Camino Seguro", "Pionero Calle", "Vialix Guest"
];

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

    if (token === "guest-token") {
      try {
        const cachedGuest = await AsyncStorage.getItem("@guest_user");
        if (cachedGuest) {
          setUser(JSON.parse(cachedGuest));
        } else {
          // Fallback en caso de que se haya borrado la cache pero se tenga el token
          await generateAndSaveGuest();
        }
      } catch (err) {
        setUser(null);
      } finally {
        setLoading(false);
      }
      return;
    }

    try {
      const res = await api.get("/auth/me");
      console.log("CHECK USER - /auth/me OK:", res.data);
      setUser(res.data.user);
    } catch (error: any) {
      console.log("CHECK USER - error:", error?.response?.status, error?.message);
      await removeToken();
      setUser(null);
    } finally {
      console.log("CHECK USER - loading → false");
      setLoading(false);
    }
  };

  const generateAndSaveGuest = async () => {
    const randomNum = Math.floor(Math.random() * 9000) + 1000;
    const nameIndex = Math.floor(Math.random() * GUEST_NAMES.length);
    const randomName = `${GUEST_NAMES[nameIndex]} #${randomNum}`;
    const avatarNum = Math.floor(Math.random() * 70) + 1;
    const randomAvatar = `https://i.pravatar.cc/150?img=${avatarNum}`;
    const randomPoints = Math.floor(Math.random() * 400) + 50;
    const randomLevel = Math.floor(randomPoints / 100) + 1;

    const guestUser: User = {
      id_usuario: -1,
      email: `invitado_${randomNum}@asphalt.com`,
      nombre: randomName,
      nivel: randomLevel,
      puntos: randomPoints,
      fecha_registro: new Date().toISOString(),
      avatar_url: randomAvatar,
    };

    await AsyncStorage.setItem("@guest_user", JSON.stringify(guestUser));
    await saveToken("guest-token", "guest-refresh-token");
    setUser(guestUser);
  };

  const loginAsGuest = async () => {
    setLoading(true);
    try {
      await generateAndSaveGuest();
    } catch (err) {
      console.error("Error logging in as guest:", err);
    } finally {
      setLoading(false);
    }
  };

  const login = async (accessToken: string, refreshToken: string) => {
    await saveToken(accessToken, refreshToken);
    await AsyncStorage.removeItem("@guest_user"); // Limpiar rastro de invitado si inicia sesión real

    const res = await api.get("/auth/me");
    setUser(res.data.user);
  };

  const logout = async () => {
    try {
      const refreshToken = await getRefreshToken();

      if (refreshToken && refreshToken !== "guest-refresh-token") {
        await api.post("/auth/logout", { refreshToken });
      }
    } catch (error) {
      console.log("Error cerrando sesión:", error);
    }

    await removeToken();
    await AsyncStorage.removeItem("@guest_user");
    setUser(null);
  };

  const refreshUser = async () => {
    const token = await getToken();
    if (token === "guest-token") return; // Invitados no se refrescan del server

    try {
      const res = await api.get("/auth/me");
      setUser(res.data.user);
    } catch (e) {
      console.error("Error refreshing user:", e);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser, loginAsGuest }}>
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

