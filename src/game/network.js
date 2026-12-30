const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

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
