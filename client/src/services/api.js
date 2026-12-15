import axios from 'axios';

export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/$/, '');
const TOKEN_KEY = 'dsa_token';
const CLIENT_KEY = 'dsa_client_id';

// Token lives in sessionStorage: it disappears when the tab/browser closes.
export const tokenStore = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (t) => sessionStorage.setItem(TOKEN_KEY, t),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

// One id per browser tab; the server uses it to prevent two concurrent exam windows.
export function clientId() {
  let id = sessionStorage.getItem(CLIENT_KEY);
  if (!id) {
    id = (crypto.randomUUID && crypto.randomUUID()) || String(Math.random()).slice(2) + Date.now();
    sessionStorage.setItem(CLIENT_KEY, id);
  }
  return id;
}

const api = axios.create({ baseURL: `${API_URL}/api`, timeout: 120000 });

api.interceptors.request.use((config) => {
  const t = tokenStore.get();
  if (t) config.headers.Authorization = `Bearer ${t}`;
  config.headers['X-Client-Id'] = clientId();
  return config;
});

api.interceptors.response.use(
  (r) => r,
  (err) => {
    const code = err.response && err.response.data && err.response.data.error;
    if (err.response && err.response.status === 401 && tokenStore.get() && code !== 'INVALID_CREDENTIALS') {
      tokenStore.clear();
      window.dispatchEvent(new CustomEvent('auth:expired'));
    }
    return Promise.reject(err);
  }
);

export const errMsg = (err) => {
  if (err && err.response && err.response.data) return err.response.data.message || err.response.data.error || 'Request failed';
  if (err && err.code === 'ECONNABORTED') return 'The server took too long to respond';
  if (err && err.message === 'Network Error') return 'Cannot reach the server. Check your connection.';
  return (err && err.message) || 'Something went wrong';
};
export const errCode = (err) => err && err.response && err.response.data && err.response.data.error;

/** Download a file endpoint (PDF/CSV/XLSX) with the auth header and save it. */
export async function downloadFile(path, fallbackName) {
  const res = await api.get(path, { responseType: 'blob' });
  const cd = res.headers['content-disposition'] || '';
  const m = cd.match(/filename="?([^";]+)"?/);
  const name = (m && m[1]) || fallbackName;
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Best-effort save while the page is unloading (keepalive survives navigation). */
export function saveDraftKeepalive(payload) {
  try {
    fetch(`${API_URL}/api/code/save-draft`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenStore.get()}`, 'X-Client-Id': clientId() },
      body: JSON.stringify(payload),
    });
  } catch {
    /* ignore */
  }
}

export default api;
