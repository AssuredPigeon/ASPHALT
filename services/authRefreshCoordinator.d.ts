export const AUTH_REFRESH_EXCLUDED_PATHS: string[];

export function isAuthRefreshExcluded(url?: string): boolean;

export function isDefinitiveAuthError(error: unknown): boolean;

export interface RefreshResult {
  accessToken: string;
  refreshToken: string;
  startEpoch: number;
}

export interface RefreshCoordinatorDeps {
  getRefreshToken: () => Promise<string | null>;
  getSessionEpoch: () => number;
  saveTokens: (accessToken: string, refreshToken: string) => Promise<void>;
  clearTokens: () => Promise<void>;
  postRefresh: (
    refreshToken: string,
  ) => Promise<{ accessToken?: string; refreshToken?: string }>;
  onAuthFailure: () => void | Promise<void>;
  retryRequest: (requestConfig: any) => Promise<any>;
}

export function createRefreshCoordinator(deps: RefreshCoordinatorDeps): {
  refreshSessionTokens: () => Promise<RefreshResult>;
  handleResponseError: (error: any) => Promise<any>;
};
