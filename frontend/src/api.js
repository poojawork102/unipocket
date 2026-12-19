import axios from "axios";

const SESSION_KEY = "unipocket_session";
const LEGACY_KEYS = ["unipocket_user", "up_user"];

export const EMAIL_DOMAIN = "mitwpu.edu.in";
export const EMAIL_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*@mitwpu\.edu\.in$/;
export const STUDENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{2,19}$/;

export function loadSession() {
  LEGACY_KEYS.forEach(k => localStorage.removeItem(k));
  try {
    const session = JSON.parse(localStorage.getItem(SESSION_KEY));
    return session?.token && session?.user ? session : null;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

const client = axios.create({ baseURL: `${process.env.REACT_APP_BACKEND_URL || ""}/api`, timeout: 20000 });

client.interceptors.request.use(config => {
  const session = loadSession();
  if (session) config.headers.Authorization = `Bearer ${session.token}`;
  return config;
});

let onSessionExpired = () => {};
export function setSessionExpiredHandler(fn) {
  onSessionExpired = fn;
}

client.interceptors.response.use(
  res => res,
  err => {
    const isAuthCall = err.config?.url?.startsWith("/auth/");
    if (err.response?.status === 401 && !isAuthCall) onSessionExpired(errorMessage(err));
    return Promise.reject(err);
  }
);

export function errorMessage(err, fallback = "Something went wrong. Please try again.") {
  if (err?.response?.data?.error) return err.response.data.error;
  if (err?.code === "ECONNABORTED") return "The server took too long to respond. Please try again.";
  if (err?.request && !err.response) return "Can't reach the server. Check your connection.";
  return fallback;
}

export function errorField(err) {
  return err?.response?.data?.field || null;
}

export function localDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default client;
