'use strict';

const AUTH_REFRESH_EXCLUDED_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/google',
  '/auth/forgot-password',
  '/auth/verify-code',
  '/auth/reset-password',
  '/auth/refresh',
  '/auth/logout',
];

function isAuthRefreshExcluded(url) {
  if (typeof url !== 'string' || url.length === 0) {
    return false;
  }
  const pathOnly = url.split('?')[0].replace(/^https?:\/\/[^/]+/i, '');
  return AUTH_REFRESH_EXCLUDED_PATHS.some(
    (excluded) => pathOnly === excluded || pathOnly.endsWith(excluded)
  );
}

function isDefinitiveAuthError(error) {
  if (!error) {
    return false;
  }
  if (error.isMissingRefreshToken === true) {
    return true;
  }
  const status = error.response?.status;
  return status === 400 || status === 401 || status === 403;
}

function createRefreshCoordinator({
  getRefreshToken,
  getSessionEpoch,
  saveTokens,
  clearTokens,
  postRefresh,
  onAuthFailure,
  retryRequest,
}) {
  let refreshPromise = null;

  async function refreshSessionTokens() {
    if (!refreshPromise) {
      refreshPromise = (async () => {
        const startEpoch = getSessionEpoch();
        const currentRefreshToken = await getRefreshToken();

        if (!currentRefreshToken) {
          const missingErr = new Error('No refresh token');
          missingErr.isMissingRefreshToken = true;
          throw missingErr;
        }

        let resData;
        try {
          resData = await postRefresh(currentRefreshToken);
        } catch (err) {
          if (isDefinitiveAuthError(err)) {
            const latestRefresh = await getRefreshToken();
            if (getSessionEpoch() === startEpoch && latestRefresh === currentRefreshToken) {
              await clearTokens();
              await onAuthFailure();
            }
          }
          throw err;
        }

        const newAccessToken = resData?.accessToken;
        if (typeof newAccessToken !== 'string' || newAccessToken.length === 0) {
          throw new Error('Missing accessToken in refresh response');
        }

        const latestRefresh = await getRefreshToken();
        if (getSessionEpoch() !== startEpoch || latestRefresh !== currentRefreshToken) {
          const staleErr = new Error('Session changed during token refresh');
          staleErr.isStaleRefresh = true;
          throw staleErr;
        }

        const newRefreshToken = resData?.refreshToken ?? currentRefreshToken;
        await saveTokens(newAccessToken, newRefreshToken);

        return {
          accessToken: newAccessToken,
          refreshToken: newRefreshToken,
          startEpoch,
        };
      })()
        .catch(async (err) => {
          if (err?.isMissingRefreshToken) {
            await clearTokens();
            await onAuthFailure();
          }
          throw err;
        })
        .finally(() => {
          refreshPromise = null;
        });
    }

    return refreshPromise;
  }

  async function handleResponseError(error) {
    const originalRequest = error?.config;

    if (
      error?.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !isAuthRefreshExcluded(originalRequest.url)
    ) {
      originalRequest._retry = true;
      const { accessToken } = await refreshSessionTokens();

      originalRequest.headers = originalRequest.headers ?? {};
      originalRequest.headers.Authorization = `Bearer ${accessToken}`;

      return retryRequest(originalRequest);
    }

    throw error;
  }

  return {
    refreshSessionTokens,
    handleResponseError,
  };
}

module.exports = {
  AUTH_REFRESH_EXCLUDED_PATHS,
  isAuthRefreshExcluded,
  isDefinitiveAuthError,
  createRefreshCoordinator,
};
