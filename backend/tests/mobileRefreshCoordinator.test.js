'use strict';

const {
  isAuthRefreshExcluded,
  isDefinitiveAuthError,
  createRefreshCoordinator,
} = require('../../services/authRefreshCoordinator');

describe('Mobile Auth Refresh Coordinator (services/authRefreshCoordinator.js)', () => {
  function createHarness(initial = {}) {
    let accessToken = 'accessToken' in initial ? initial.accessToken : 'old-access';
    let refreshToken = 'refreshToken' in initial ? initial.refreshToken : 'old-refresh';
    let sessionEpoch = initial.sessionEpoch ?? 1;

    const clearTokens = jest.fn(async () => {
      sessionEpoch += 1;
      accessToken = null;
      refreshToken = null;
    });
    const saveTokens = jest.fn(async (nextAccess, nextRefresh) => {
      sessionEpoch += 1;
      accessToken = nextAccess;
      refreshToken = nextRefresh;
    });
    const postRefresh = jest.fn();
    const onAuthFailure = jest.fn();
    const retryRequest = jest.fn(async (cfg) => ({ status: 200, config: cfg }));

    const coordinator = createRefreshCoordinator({
      getRefreshToken: async () => refreshToken,
      getSessionEpoch: () => sessionEpoch,
      saveTokens,
      clearTokens,
      postRefresh,
      onAuthFailure,
      retryRequest,
    });

    return {
      coordinator,
      clearTokens,
      saveTokens,
      postRefresh,
      onAuthFailure,
      retryRequest,
      getTokens: () => ({ accessToken, refreshToken, sessionEpoch }),
      simulateLogout: async () => clearTokens(),
      simulateNewLogin: async (a, r) => saveTokens(a, r),
    };
  }

  test('shares one postRefresh call across concurrent 401 responses and persists rotated tokens', async () => {
    const h = createHarness();
    let resolveRefresh;
    h.postRefresh.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        })
    );

    const p1 = h.coordinator.handleResponseError({
      response: { status: 401 },
      config: { url: '/api/viajes', headers: {} },
    });
    const p2 = h.coordinator.handleResponseError({
      response: { status: 401 },
      config: { url: '/api/calles/viewport', headers: {} },
    });

    // Wait a microtask so postRefresh has started once
    await Promise.resolve();
    await Promise.resolve();
    expect(h.postRefresh).toHaveBeenCalledTimes(1);
    expect(h.postRefresh).toHaveBeenCalledWith('old-refresh');

    resolveRefresh({ accessToken: 'new-access', refreshToken: 'new-refresh' });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.config.headers.Authorization).toBe('Bearer new-access');
    expect(r2.config.headers.Authorization).toBe('Bearer new-access');
    expect(h.saveTokens).toHaveBeenCalledTimes(1);
    expect(h.saveTokens).toHaveBeenCalledWith('new-access', 'new-refresh');
    expect(h.onAuthFailure).not.toHaveBeenCalled();
  });

  test('preserves local tokens and skips /login redirect on transient network, timeout, 429, and 5xx errors', async () => {
    const transientErrors = [
      Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }),
      Object.assign(new Error('timeout of 5000ms exceeded'), { code: 'ECONNABORTED' }),
      { response: { status: 429, data: { message: 'Too many requests' } } },
      { response: { status: 500, data: { message: 'Internal error' } } },
      { response: { status: 503, data: { message: 'Service unavailable' } } },
    ];

    for (const err of transientErrors) {
      const h = createHarness();
      h.postRefresh.mockRejectedValueOnce(err);

      await expect(
        h.coordinator.handleResponseError({
          response: { status: 401 },
          config: { url: '/api/users/profile', headers: {} },
        })
      ).rejects.toBe(err);

      expect(h.clearTokens).not.toHaveBeenCalled();
      expect(h.onAuthFailure).not.toHaveBeenCalled();
      expect(h.getTokens().refreshToken).toBe('old-refresh');
      expect(isDefinitiveAuthError(err)).toBe(false);
    }
  });

  test('clears tokens and calls onAuthFailure on definitive 401/403 refresh rejection or missing refreshToken', async () => {
    for (const status of [400, 401, 403]) {
      const h = createHarness();
      const err = { response: { status } };
      h.postRefresh.mockRejectedValueOnce(err);

      await expect(
        h.coordinator.handleResponseError({
          response: { status: 401 },
          config: { url: '/api/users/profile', headers: {} },
        })
      ).rejects.toBe(err);

      expect(h.clearTokens).toHaveBeenCalledTimes(1);
      expect(h.onAuthFailure).toHaveBeenCalledTimes(1);
      expect(h.getTokens().refreshToken).toBeNull();
    }

    const noToken = createHarness({ refreshToken: null });
    await expect(
      noToken.coordinator.handleResponseError({
        response: { status: 401 },
        config: { url: '/api/users/profile', headers: {} },
      })
    ).rejects.toThrow(/No refresh token/i);
    expect(noToken.clearTokens).toHaveBeenCalledTimes(1);
    expect(noToken.onAuthFailure).toHaveBeenCalledTimes(1);
  });

  test('prevents voluntary logout from being reversed by an in-flight refresh response', async () => {
    const h = createHarness();
    let resolveRefresh;
    h.postRefresh.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        })
    );

    const pending = h.coordinator.handleResponseError({
      response: { status: 401 },
      config: { url: '/api/viajes', headers: {} },
    });

    await Promise.resolve();
    await Promise.resolve();
    await h.simulateLogout();

    resolveRefresh({ accessToken: 'late-access', refreshToken: 'late-refresh' });

    await expect(pending).rejects.toThrow(/Session changed/i);
    expect(h.saveTokens).not.toHaveBeenCalled();
    expect(h.getTokens().accessToken).toBeNull();
    expect(h.getTokens().refreshToken).toBeNull();
  });

  test('prevents late refresh response from overwriting a newer login session', async () => {
    const h = createHarness();
    let resolveRefresh;
    h.postRefresh.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        })
    );

    const pending = h.coordinator.handleResponseError({
      response: { status: 401 },
      config: { url: '/api/viajes', headers: {} },
    });

    await Promise.resolve();
    await Promise.resolve();
    await h.simulateNewLogin('brand-new-access', 'brand-new-refresh');

    resolveRefresh({ accessToken: 'stale-access', refreshToken: 'stale-refresh' });

    await expect(pending).rejects.toThrow(/Session changed/i);
    expect(h.saveTokens).toHaveBeenCalledTimes(1);
    expect(h.getTokens().accessToken).toBe('brand-new-access');
    expect(h.getTokens().refreshToken).toBe('brand-new-refresh');
    expect(h.onAuthFailure).not.toHaveBeenCalled();
  });

  test('skips refresh on auth endpoints and already-retried requests to prevent infinite loops', async () => {
    const excludedUrls = [
      '/auth/login',
      '/auth/register',
      '/auth/google',
      '/auth/forgot-password',
      '/auth/verify-code',
      '/auth/reset-password',
      '/auth/refresh',
      '/auth/logout',
      'http://localhost:3000/auth/refresh?foo=1',
    ];

    for (const url of excludedUrls) {
      expect(isAuthRefreshExcluded(url)).toBe(true);
      const h = createHarness();
      const err = { response: { status: 401 }, config: { url, headers: {} } };
      await expect(h.coordinator.handleResponseError(err)).rejects.toBe(err);
      expect(h.postRefresh).not.toHaveBeenCalled();
    }

    expect(isAuthRefreshExcluded('/api/anomalias')).toBe(false);

    const hRetry = createHarness();
    const retryErr = {
      response: { status: 401 },
      config: { url: '/api/anomalias', _retry: true, headers: {} },
    };
    await expect(hRetry.coordinator.handleResponseError(retryErr)).rejects.toBe(retryErr);
    expect(hRetry.postRefresh).not.toHaveBeenCalled();
  });
});
