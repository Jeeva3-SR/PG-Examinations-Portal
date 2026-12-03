import useAuthStore from '../store/useAuthStore';

/**
 * A few older pages call window.fetch('/api/...') directly instead of the axios
 * `api` client, so they never sent the login token. Now that the backend checks
 * roles, those calls would fail. This wrapper adds the Bearer token to every
 * same-origin /api request made with fetch.
 */
export function installAuthFetch() {
  if (typeof window === 'undefined' || window.__authFetchInstalled) return;
  const originalFetch = window.fetch.bind(window);

  window.fetch = (input, init = {}) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    const isApi = url.startsWith('/api') || url.startsWith(`${window.location.origin}/api`);
    if (!isApi) return originalFetch(input, init);

    const token = useAuthStore.getState().token || localStorage.getItem('token');
    if (!token) return originalFetch(input, init);

    const headers = new Headers(init.headers || (typeof input !== 'string' ? input.headers : undefined));
    if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
    return originalFetch(input, { ...init, headers });
  };
  window.__authFetchInstalled = true;
}
