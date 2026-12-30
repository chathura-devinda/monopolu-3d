const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CLIENT_ID_KEY = 'monopolu3d_client_id_v1';
const ROOM_SESSION_KEY = 'monopolu3d_room_session_v1';
const PHONE_SESSION_KEY = 'monopolu_phone_session_v2';
const TAB_ACTIVE_KEY = 'monopolu3d_tab_active_v1';
const SESSION_MAX_AGE_MS = 6 * 60 * 60 * 1000; // 6 hours

let memoryClientId = null;

function safeGet(storage, key) {
  try {
    return storage?.getItem(key) || null;
  } catch {
    return null;
  }
}

function safeSet(storage, key, val) {
  try {
    storage?.setItem(key, val);
  } catch {
    // Ignore Safari Private Browsing / quota errors
  }
}

function safeRemove(storage, key) {
  try {
    storage?.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

export function getOrCreateClientId() {
  if (typeof window === 'undefined') return 'server';
  let id = safeGet(window.localStorage, CLIENT_ID_KEY) || safeGet(window.sessionStorage, CLIENT_ID_KEY) || memoryClientId;
  if (!id) {
    id = `cid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    memoryClientId = id;
    safeSet(window.localStorage, CLIENT_ID_KEY, id);
    safeSet(window.sessionStorage, CLIENT_ID_KEY, id);
  }
  return id;
}

export function saveRoomSession(session) {
  if (typeof window === 'undefined' || !session?.roomCode) return;
  const payload = JSON.stringify({ ...session, updatedAt: Date.now() });
  safeSet(window.localStorage, ROOM_SESSION_KEY, payload);
}

export function loadRoomSession() {
  if (typeof window === 'undefined') return null;
  const raw = safeGet(window.localStorage, ROOM_SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed?.roomCode || Date.now() - (parsed.updatedAt || 0) > SESSION_MAX_AGE_MS) {
      safeRemove(window.localStorage, ROOM_SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearRoomSession() {
  if (typeof window === 'undefined') return;
  safeRemove(window.localStorage, ROOM_SESSION_KEY);
}

export function savePhoneSession(session) {
  if (typeof window === 'undefined' || !session?.roomCode) return;
  const payload = JSON.stringify({ ...session, updatedAt: Date.now() });
  safeSet(window.localStorage, PHONE_SESSION_KEY, payload);
  safeSet(window.sessionStorage, PHONE_SESSION_KEY, payload);
}

export function loadPhoneSession(expectedRoomCode = '') {
  if (typeof window === 'undefined') return null;
  const raw = safeGet(window.sessionStorage, PHONE_SESSION_KEY) || safeGet(window.localStorage, PHONE_SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed?.roomCode || Date.now() - (parsed.updatedAt || 0) > SESSION_MAX_AGE_MS) {
      clearPhoneSession();
      return null;
    }
    if (expectedRoomCode && parsed.roomCode.toUpperCase() !== expectedRoomCode.toUpperCase()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPhoneSession() {
  if (typeof window === 'undefined') return;
  safeRemove(window.localStorage, PHONE_SESSION_KEY);
  safeRemove(window.sessionStorage, PHONE_SESSION_KEY);
}

export function setTabActiveMode(mode) {
  if (typeof window === 'undefined') return;
  safeSet(window.sessionStorage, TAB_ACTIVE_KEY, mode);
}

export function getTabActiveMode() {
  if (typeof window === 'undefined') return null;
  return safeGet(window.sessionStorage, TAB_ACTIVE_KEY);
}

export function clearTabActiveMode() {
  if (typeof window === 'undefined') return;
  safeRemove(window.sessionStorage, TAB_ACTIVE_KEY);
}

export function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return code;
}

export function isLocalNetworkHost(hostname) {
  if (!hostname) return true;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') return true;
  if (hostname.startsWith('192.168.') || hostname.startsWith('10.')) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)) return true;
  return hostname.endsWith('.local');
}

export function getDefaultWsUrl() {
  if (import.meta?.env?.VITE_WS_URL) {
    return import.meta.env.VITE_WS_URL;
  }
  if (typeof window === 'undefined') {
    return 'ws://localhost:3001';
  }
  const { hostname, host, protocol } = window.location;
  if (isLocalNetworkHost(hostname)) {
    return `ws://${hostname}:3001`;
  }
  const wsProto = protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${host}/ws`;
}

export function buildRoomWsUrl(baseUrl, roomCode) {
  const cleanCode = String(roomCode || '').toUpperCase().trim();
  if (!cleanCode) return baseUrl;
  try {
    const parsed = new URL(baseUrl);
    if (parsed.pathname === '/ws' || parsed.pathname === '/ws/') {
      parsed.searchParams.set('room', cleanCode);
      return parsed.toString();
    }
    return baseUrl;
  } catch {
    return baseUrl;
  }
}

export function getJoinBaseUrl(lanIp, port) {
  if (typeof window !== 'undefined') {
    const { hostname, origin } = window.location;
    if (!isLocalNetworkHost(hostname)) {
      return origin;
    }
  }
  const webPort = port || (typeof window !== 'undefined' ? window.location.port : '5173');
  const host = lanIp || (typeof window !== 'undefined' ? window.location.hostname : 'localhost');
  return `http://${host}${webPort ? `:${webPort}` : ''}`;
}
