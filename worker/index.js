import { DurableObject } from 'cloudflare:workers';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_IDLE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const TAUNT_COOLDOWN_MS = 1200;

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return code;
}

function sanitizeRoomCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

/**
 * Per-room Durable Object using the WebSocket Hibernation API + SQLite storage.
 * One instance handles a single 4-letter game room (host + up to 4 players).
 */
export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS players (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          token_id TEXT NOT NULL,
          connected INTEGER NOT NULL DEFAULT 1,
          joined_at INTEGER NOT NULL
        );
      `);
    });
  }

  getMeta(key, fallback = null) {
    const row = this.ctx.storage.sql
      .exec('SELECT value FROM meta WHERE key = ?', key)
      .toArray()[0];
    if (!row) return fallback;
    try {
      return JSON.parse(row.value);
    } catch {
      return fallback;
    }
  }

  setMeta(key, value) {
    this.ctx.storage.sql.exec(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      JSON.stringify(value)
    );
  }

  clearRoom() {
    this.ctx.storage.sql.exec('DELETE FROM meta');
    this.ctx.storage.sql.exec('DELETE FROM players');
    this.ctx.storage.deleteAlarm().catch(() => {});
  }

  async touchAlarm() {
    try {
      await this.ctx.storage.setAlarm(Date.now() + ROOM_IDLE_TTL_MS);
    } catch {
      // Ignore alarm scheduling failures
    }
  }

  async alarm() {
    if (this.ctx.getWebSockets().length === 0) {
      this.clearRoom();
    } else {
      await this.touchAlarm();
    }
  }

  getPlayersPayload() {
    return this.ctx.storage.sql
      .exec('SELECT id, name, token_id, connected FROM players ORDER BY joined_at ASC')
      .toArray()
      .map((r) => ({
        id: r.id,
        name: r.name,
        tokenId: r.token_id,
        connected: r.connected !== 0
      }));
  }

  sendJson(ws, payload) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore closed/broken socket
    }
  }

  broadcast(payload, excludeWs = null, tags = null) {
    const raw = JSON.stringify(payload);
    const sockets = tags ? this.ctx.getWebSockets(tags) : this.ctx.getWebSockets();
    for (const sock of sockets) {
      if (sock === excludeWs) continue;
      try {
        sock.send(raw);
      } catch {
        // Ignore closed socket
      }
    }
  }

  sendToHost(payload) {
    const raw = JSON.stringify(payload);
    for (const sock of this.ctx.getWebSockets()) {
      const att = sock.deserializeAttachment();
      if (att?.role === 'host') {
        try {
          sock.send(raw);
        } catch {
          // Ignore closed socket
        }
      }
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const upgradeHeader = request.headers.get('Upgrade');
    if (upgradeHeader?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    const initialRoomCode = sanitizeRoomCode(url.searchParams.get('room'));
    if (initialRoomCode && !this.getMeta('code')) {
      this.setMeta('code', initialRoomCode);
    }

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      role: 'pending',
      playerId: null,
      roomCode: initialRoomCode || this.getMeta('code', '')
    });

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string') return;
    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }

    const att = ws.deserializeAttachment() || { role: 'pending', playerId: null, roomCode: '' };
    const roomCode = sanitizeRoomCode(msg.roomCode || att.roomCode || this.getMeta('code', '')) || generateRoomCode();

    // 1. Computer creates a Party / QR Host Display Room
    if (msg.type === 'create_party_host') {
      this.clearRoom();
      this.setMeta('code', roomCode);
      this.setMeta('isPartyMode', true);
      this.setMeta('created', true);
      this.setMeta('lastState', null);

      ws.serializeAttachment({ role: 'host', playerId: '__HOST_DISPLAY__', roomCode });

      this.sendJson(ws, {
        type: 'party_room_created',
        roomCode,
        lanIp: null,
        serverPort: null,
        players: []
      });
      await this.touchAlarm();
      return;
    }

    // 2. Classic peer room (host is also a player)
    if (msg.type === 'create_room') {
      const playerId = `p_${Date.now().toString(36)}`;
      const name = String(msg.name || 'Host').trim() || 'Host';
      const tokenId = msg.tokenId || 'crown';

      this.clearRoom();
      this.setMeta('code', roomCode);
      this.setMeta('isPartyMode', false);
      this.setMeta('created', true);
      this.setMeta('lastState', null);

      this.ctx.storage.sql.exec(
        'INSERT INTO players (id, name, token_id, connected, joined_at) VALUES (?, ?, ?, 1, ?)',
        playerId,
        name,
        tokenId,
        Date.now()
      );

      ws.serializeAttachment({ role: 'host', playerId, roomCode });

      this.sendJson(ws, {
        type: 'room_created',
        roomCode,
        lanIp: null,
        playerId,
        players: this.getPlayersPayload()
      });
      await this.touchAlarm();
      return;
    }

    // 3. Mobile phone or guest joins room
    if (msg.type === 'join_room' || msg.type === 'join_phone') {
      const isCreated = this.getMeta('created', false);
      if (!isCreated) {
        this.sendJson(ws, {
          type: 'error',
          message: `Room "${roomCode}" not found. Check the room code on the host screen.`
        });
        return;
      }

      const playersList = this.getPlayersPayload();
      const requestedName = String(msg.name || '').trim() || `Player ${playersList.length + 1}`;
      const existing = playersList.find(
        (p) => p.name.toLowerCase() === requestedName.toLowerCase() && !p.connected
      );
      const duplicateActive = playersList.find(
        (p) => p.name.toLowerCase() === requestedName.toLowerCase() && p.connected
      );
      if (duplicateActive) {
        this.sendJson(ws, {
          type: 'error',
          message: `Name "${requestedName}" is already in this room. Pick another name.`
        });
        return;
      }

      let playerId;
      if (existing) {
        this.ctx.storage.sql.exec(
          'UPDATE players SET connected = 1, token_id = COALESCE(?, token_id) WHERE id = ?',
          msg.tokenId || existing.tokenId,
          existing.id
        );
        playerId = existing.id;
      } else {
        if (playersList.length >= 4) {
          this.sendJson(ws, { type: 'error', message: 'Room is full (max 4 players).' });
          return;
        }
        playerId = `p_${Date.now().toString(36)}_${playersList.length + 1}`;
        this.ctx.storage.sql.exec(
          'INSERT INTO players (id, name, token_id, connected, joined_at) VALUES (?, ?, ?, 1, ?)',
          playerId,
          requestedName,
          msg.tokenId || 'car',
          Date.now()
        );
      }

      ws.serializeAttachment({ role: 'player', playerId, roomCode });

      const updatedPlayers = this.getPlayersPayload();
      const lastState = this.getMeta('lastState', null);
      this.sendJson(ws, {
        type: 'room_joined',
        roomCode,
        playerId,
        isPartyMode: this.getMeta('isPartyMode', false),
        players: updatedPlayers,
        state: lastState
      });
      this.broadcast({ type: 'room_update', players: updatedPlayers }, ws);
      return;
    }

    // 4. Host starts the game
    if (msg.type === 'start_game') {
      this.setMeta('lastState', msg.state || null);
      this.broadcast({ type: 'game_started', state: msg.state });
      return;
    }

    // 5. Host broadcasts authoritative gameState to all connected clients
    if (msg.type === 'sync_state') {
      this.setMeta('lastState', msg.state || null);
      this.broadcast({ type: 'sync_state', state: msg.state, extra: msg.extra }, ws);
      return;
    }

    // 6. Mobile phone sends a controller action -> forwarded to Host PC
    if (msg.type === 'player_action') {
      this.sendToHost({
        type: 'player_action',
        playerId: msg.playerId || att.playerId,
        action: msg.action,
        payload: msg.payload || {}
      });
      return;
    }

    // 7. Quick chat / emoji taunt -> broadcast to all (with per-socket cooldown)
    if (msg.type === 'chat_taunt') {
      const now = Date.now();
      if (att.lastTauntAt && now - att.lastTauntAt < TAUNT_COOLDOWN_MS) {
        return;
      }
      ws.serializeAttachment({ ...att, lastTauntAt: now });
      this.broadcast({
        type: 'chat_taunt',
        playerId: msg.playerId || att.playerId,
        playerName: msg.playerName,
        text: String(msg.text || '').slice(0, 36)
      });
    }
  }

  async webSocketClose(ws) {
    const att = ws.deserializeAttachment();
    if (!att) return;

    if (att.role === 'host') {
      const isPartyMode = this.getMeta('isPartyMode', false);
      if (isPartyMode || !this.getMeta('lastState', null)) {
        this.broadcast({ type: 'error', message: 'Host disconnected.' }, ws);
        this.clearRoom();
        return;
      }
    }

    if (att.playerId && att.playerId !== '__HOST_DISPLAY__') {
      const lastState = this.getMeta('lastState', null);
      if (!lastState) {
        this.ctx.storage.sql.exec('DELETE FROM players WHERE id = ?', att.playerId);
      } else {
        this.ctx.storage.sql.exec('UPDATE players SET connected = 0 WHERE id = ?', att.playerId);
      }
      this.broadcast({ type: 'room_update', players: this.getPlayersPayload() }, ws);
    }
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/info') {
      return Response.json({
        name: 'MONOPOLU 3D Party Server',
        runtime: 'cloudflare-workers',
        status: 'ok'
      });
    }

    if (url.pathname === '/ws') {
      const roomCode = sanitizeRoomCode(url.searchParams.get('room'));
      if (!roomCode) {
        return new Response('Missing room code (?room=ABCD)', { status: 400 });
      }
      const stub = env.GAME_ROOMS.getByName(roomCode);
      return stub.fetch(request);
    }

    return env.ASSETS.fetch(request);
  }
};
