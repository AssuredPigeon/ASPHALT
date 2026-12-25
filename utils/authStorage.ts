import AsyncStorage from "@react-native-async-storage/async-storage";

const SESSION_STORAGE_KEY = "vialix_auth_session";
const LEGACY_ACCESS_TOKEN_KEY = "accessToken";
const LEGACY_REFRESH_TOKEN_KEY = "refreshToken";

interface StoredSession {
  accessToken: string | null;
  refreshToken: string | null;
}

let sessionEpoch = 0;
let storageQueue: Promise<unknown> = Promise.resolve();

function enqueueStorage<T>(operation: () => Promise<T>): Promise<T> {
  const next = storageQueue.then(operation, operation);
  storageQueue = next.catch(() => {});
  return next;
}

export const getSessionEpoch = (): number => sessionEpoch;

export const bumpSessionEpoch = (): number => {
  sessionEpoch += 1;
  return sessionEpoch;
};

async function readStoredSession(): Promise<StoredSession> {
  const rawUnified = await AsyncStorage.getItem(SESSION_STORAGE_KEY);
  if (typeof rawUnified === "string" && rawUnified.length > 0) {
    try {
      const parsed = JSON.parse(rawUnified) as Partial<StoredSession> | null;
      if (
        parsed &&
        typeof parsed.accessToken === "string" &&
        parsed.accessToken.length > 0 &&
        typeof parsed.refreshToken === "string" &&
        parsed.refreshToken.length > 0
      ) {
        return {
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken,
        };
      }
    } catch {
      // Malformed JSON falls back to legacy keys check below
    }
  }

  const legacyPairs = await AsyncStorage.multiGet([
    LEGACY_ACCESS_TOKEN_KEY,
    LEGACY_REFRESH_TOKEN_KEY,
  ]);
  const accessToken = legacyPairs[0]?.[1] || null;
  const refreshToken = legacyPairs[1]?.[1] || null;

  return { accessToken, refreshToken };
}

/* Guardar ambos tokens de forma unificada y serializada */
export const saveToken = async (
  accessToken: string,
  refreshToken: string,
): Promise<void> => {
  const writeEpoch = bumpSessionEpoch();
  const payload = JSON.stringify({ accessToken, refreshToken });

  await enqueueStorage(async () => {
    if (sessionEpoch !== writeEpoch) {
      return;
    }

    await AsyncStorage.setItem(SESSION_STORAGE_KEY, payload);

    try {
      await AsyncStorage.multiRemove([
        LEGACY_ACCESS_TOKEN_KEY,
        LEGACY_REFRESH_TOKEN_KEY,
      ]);
    } catch {
      // Primary unified session is already committed
    }
  });
};

/* Obtener access token */
export const getToken = async (): Promise<string | null> => {
  const session = await enqueueStorage(readStoredSession);
  return session.accessToken;
};

/* Obtener refresh token */
export const getRefreshToken = async (): Promise<string | null> => {
  const session = await enqueueStorage(readStoredSession);
  return session.refreshToken;
};

/* Borrar sesión completa */
export const removeToken = async (): Promise<void> => {
  bumpSessionEpoch();
  await enqueueStorage(async () => {
    await AsyncStorage.multiRemove([
      SESSION_STORAGE_KEY,
      LEGACY_ACCESS_TOKEN_KEY,
      LEGACY_REFRESH_TOKEN_KEY,
    ]);
  });
};
