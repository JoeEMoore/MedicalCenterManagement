const TOKEN_KEY = 'mcms_auth_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiRequest(path, { method = 'GET', body = null, lockToken = null, isFormData = false } = {}) {
  const headers = {};
  const token = getStoredToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (lockToken) {
    headers['X-Lock-Token'] = lockToken;
  }
  if (body && !isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errObj = data?.error || {};
    throw new ApiError(
      res.status,
      errObj.code || 'API_ERROR',
      errObj.message || `Request failed with status ${res.status}`,
      errObj.details || null
    );
  }
  return data;
}

export function formatEuro(val) {
  const num = Number(val || 0);
  return `€${num.toFixed(2)}`;
}

export function formatDate(val) {
  if (!val) return '—';
  return new Date(val).toLocaleDateString('en-GB');
}

export function formatDateTime(val) {
  if (!val) return '—';
  return new Date(val).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
