import { DurableObject } from 'cloudflare:workers';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_IDLE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const TAUNT_COOLDOWN_MS = 650;
const MAX_CHAT_HISTORY = 50;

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
 * Per-room Durable Object using WebSocket Hibernation API + SQLite storage.
 * Supports seamless iOS Safari / mobile background wake-up reconnection,
 * zombie-socket replacement, ping/pong keepalive, and non-disruptive host rejoin.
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
          joined_at INTEGER NOT NULL,
          client_id TEXT
        );
      `);
      try {
        this.ctx.storage.sql.exec('ALTER TABLE players ADD COLUMN client_id TEXT');
      } catch {
        // Column already exists on upgraded DO instances
      }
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

  getPlayersRows() {
    return this.ctx.storage.sql
      .exec('SELECT id, name, token_id, connected, client_id FROM players ORDER BY joined_at ASC')
      .toArray();
  }

  getPlayersPayload() {
    return this.getPlayersRows().map((r) => ({
      id: r.id,
      name: r.name,
      tokenId: r.token_id,
      connected: r.connected !== 0
    }));
  }

  replaceStaleSockets({ playerId = null, replaceHost = false }, currentWs) {
    for (const sock of this.ctx.getWebSockets()) {
      if (sock === currentWs) continue;
      const att = sock.deserializeAttachment();
      if (!att) continue;
      const matchesPlayer = playerId && att.playerId === playerId;
      const matchesHost = replaceHost && att.role === 'host';
      if (matchesPlayer || matchesHost) {
        try {
          sock.serializeAttachment({ ...att, replaced: true });
          sock.close(1000, 'Replaced by reconnected session');
        } catch {
          // Ignore already-closed socket
        }
      }
    }
  }

  sendJson(ws, payload) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore closed/broken socket
    }
  }

  broadcast(payload, excludeWs = null) {
    const raw = JSON.stringify(payload);
    for (const sock of this.ctx.getWebSockets()) {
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
      if (att?.role === 'host' && !att.replaced) {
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
      clientId: null,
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

    // 0. Keepalive heartbeat (prevents iOS Safari & mobile carriers from dropping idle sockets)
    if (msg.type === 'ping') {
      this.sendJson(ws, { type: 'pong', ts: Date.now() });
      return;
    }

    const att = ws.deserializeAttachment() || { role: 'pending', playerId: null, clientId: null, roomCode: '' };
    const roomCode = sanitizeRoomCode(msg.roomCode || att.roomCode || this.getMeta('code', '')) || generateRoomCode();
    const clientId = msg.clientId || att.clientId || null;

    // 1. Computer creates a Party / QR Host Display Room
    if (msg.type === 'create_party_host') {
      this.clearRoom();
      this.setMeta('code', roomCode);
      this.setMeta('isPartyMode', true);
      this.setMeta('created', true);
      this.setMeta('hostClientId', clientId);
      this.setMeta('hostPlayerId', '__HOST_DISPLAY__');
      this.setMeta('lastState', null);
      this.setMeta('chatHistory', []);

      ws.serializeAttachment({ role: 'host', playerId: '__HOST_DISPLAY__', clientId, roomCode });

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

    // 1b. Host silently rejoins an existing Party or Online room after refresh / Wi-Fi blip
    if (msg.type === 'rejoin_host') {
      const isCreated = this.getMeta('created', false);
      if (!isCreated) {
        this.sendJson(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: `Room "${roomCode}" is no longer active.` });
        return;
      }
      const isPartyMode = this.getMeta('isPartyMode', false);
      const hostPlayerId = this.getMeta('hostPlayerId', isPartyMode ? '__HOST_DISPLAY__' : null);

      this.replaceStaleSockets({ playerId: hostPlayerId, replaceHost: true }, ws);

      if (hostPlayerId && hostPlayerId !== '__HOST_DISPLAY__') {
        this.ctx.storage.sql.exec('UPDATE players SET connected = 1 WHERE id = ?', hostPlayerId);
      }

      ws.serializeAttachment({ role: 'host', playerId: hostPlayerId, clientId, roomCode });

      const players = this.getPlayersPayload();
      const lastState = this.getMeta('lastState', null);
      const chatHistory = this.getMeta('chatHistory', []);
      this.sendJson(ws, {
        type: 'room_rejoined',
        roomCode,
        isHost: true,
        isPartyMode,
        playerId: hostPlayerId,
        players,
        state: lastState,
        chatHistory
      });
      this.broadcast({ type: 'room_update', players }, ws);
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
      this.setMeta('hostClientId', clientId);
      this.setMeta('hostPlayerId', playerId);
      this.setMeta('lastState', null);
      this.setMeta('chatHistory', []);

      this.ctx.storage.sql.exec(
        'INSERT INTO players (id, name, token_id, connected, joined_at, client_id) VALUES (?, ?, ?, 1, ?, ?)',
        playerId,
        name,
        tokenId,
        Date.now(),
        clientId
      );

      ws.serializeAttachment({ role: 'host', playerId, clientId, roomCode });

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

    // 3. Mobile phone or guest joins / silently rejoins room
    if (msg.type === 'join_room' || msg.type === 'join_phone') {
      const isCreated = this.getMeta('created', false);
      if (!isCreated) {
        this.sendJson(ws, {
          type: 'error',
          code: 'ROOM_NOT_FOUND',
          message: `Room "${roomCode}" not found. Check the room code on the host screen.`
        });
        return;
      }

      const rows = this.getPlayersRows();
      const lastState = this.getMeta('lastState', null);
      const hostPlayerId = this.getMeta('hostPlayerId', null);
      const requestedName = String(msg.name || '').trim() || `Player ${rows.length + 1}`;

      // Match existing seat by:
      // 1) persistent clientId (even if old zombie socket still looks connected!)
      // 2) explicit playerId
      // 3) matching name when disconnected OR during an already-started match
      const existing =
        (clientId && rows.find((r) => r.client_id && r.client_id === clientId)) ||
        (msg.playerId && rows.find((r) => r.id === msg.playerId)) ||
        rows.find(
          (r) =>
            r.name.toLowerCase() === requestedName.toLowerCase() &&
            (r.connected === 0 || lastState !== null)
        );

      let playerId;
      if (existing) {
        playerId = existing.id;
        // Close stale zombie socket without triggering a false disconnect
        this.replaceStaleSockets({ playerId, replaceHost: playerId === hostPlayerId }, ws);
        // Only update token before the match has started
        const nextToken = !lastState && msg.tokenId ? msg.tokenId : existing.token_id;
        this.ctx.storage.sql.exec(
          'UPDATE players SET connected = 1, token_id = ?, client_id = COALESCE(?, client_id) WHERE id = ?',
          nextToken,
          clientId,
          playerId
        );
      } else {
        if (lastState !== null) {
          this.sendJson(ws, {
            type: 'error',
            code: 'MATCH_IN_PROGRESS',
            message: 'Match is already in progress. Enter your existing player name to rejoin your seat.'
          });
          return;
        }
        const duplicateActive = rows.find(
          (r) => r.name.toLowerCase() === requestedName.toLowerCase() && r.connected !== 0
        );
        if (duplicateActive) {
          this.sendJson(ws, {
            type: 'error',
            code: 'DUPLICATE_NAME',
            message: `Name "${requestedName}" is already in this room. Pick another name.`
          });
          return;
        }
        if (rows.length >= 8) {
          this.sendJson(ws, { type: 'error', code: 'ROOM_FULL', message: 'Room is full (max 8 players).' });
          return;
        }
        playerId = `p_${Date.now().toString(36)}_${rows.length + 1}`;
        this.ctx.storage.sql.exec(
          'INSERT INTO players (id, name, token_id, connected, joined_at, client_id) VALUES (?, ?, ?, 1, ?, ?)',
          playerId,
          requestedName,
          msg.tokenId || 'car',
          Date.now(),
          clientId
        );
      }

      const isHostSeat = playerId === hostPlayerId;
      ws.serializeAttachment({
        role: isHostSeat ? 'host' : 'player',
        playerId,
        clientId,
        roomCode
      });

      const updatedPlayers = this.getPlayersPayload();
      const chatHistory = this.getMeta('chatHistory', []);
      this.sendJson(ws, {
        type: 'room_joined',
        roomCode,
        playerId,
        isHost: isHostSeat,
        isPartyMode: this.getMeta('isPartyMode', false),
        players: updatedPlayers,
        state: lastState,
        chatHistory
      });
      this.broadcast({ type: 'room_update', players: updatedPlayers }, ws);
      await this.touchAlarm();
      return;
    }

    // 4. Host starts the game
    if (msg.type === 'start_game') {
      this.setMeta('lastState', msg.state || null);
      this.broadcast({ type: 'game_started', state: msg.state });
      await this.touchAlarm();
      return;
    }

    // 5. Host broadcasts authoritative gameState to all connected clients
    if (msg.type === 'sync_state') {
      this.setMeta('lastState', msg.state || null);
      this.broadcast({ type: 'sync_state', state: msg.state, extra: msg.extra }, ws);
      return;
    }

    // 6. Mobile phone / guest sends a controller action -> forwarded to Host
    if (msg.type === 'player_action') {
      this.sendToHost({
        type: 'player_action',
        playerId: msg.playerId || att.playerId,
        action: msg.action,
        payload: msg.payload || {}
      });
      return;
    }

    // 7. Advanced Room Chat / Quick Taunts / Mentions / Reactions -> persisted & broadcast
    if (msg.type === 'chat_message' || msg.type === 'chat_taunt') {
      const now = Date.now();
      if (att.lastTauntAt && now - att.lastTauntAt < TAUNT_COOLDOWN_MS) {
        return;
      }
      const cleanText = String(msg.text || '').trim().slice(0, 140);
      if (!cleanText) return;

      ws.serializeAttachment({ ...att, lastTauntAt: now });

      const entry = {
        id: msg.id || `m_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        playerId: msg.playerId || att.playerId,
        playerName: String(msg.playerName || 'Player').slice(0, 20),
        playerColor: msg.playerColor || null,
        playerEmoji: msg.playerEmoji || null,
        targetId: msg.targetId || null,
        targetName: msg.targetName ? String(msg.targetName).slice(0, 20) : null,
        kind: msg.kind || (msg.type === 'chat_taunt' ? 'taunt' : 'chat'),
        text: cleanText,
        ts: now
      };

      const history = [...this.getMeta('chatHistory', []), entry].slice(-MAX_CHAT_HISTORY);
      this.setMeta('chatHistory', history);

      this.broadcast({
        type: 'chat_message',
        message: entry,
        // Keep top-level fields for backward compatibility
        playerId: entry.playerId,
        playerName: entry.playerName,
        text: entry.text
      });
      return;
    }

    // 8. Explicit player leave (temporary step-away keeps seat; permanent=true deletes player & notifies host)
    if (msg.type === 'leave_room') {
      const targetId = msg.playerId || att.playerId;
      if (targetId && targetId !== '__HOST_DISPLAY__') {
        const lastState = this.getMeta('lastState', null);
        const existingRow = this.getPlayersRows().find((r) => r.id === targetId);
        if (msg.permanent || !lastState) {
          this.ctx.storage.sql.exec('DELETE FROM players WHERE id = ?', targetId);
          if (msg.permanent && lastState) {
            this.broadcast(
              {
                type: 'player_left_permanently',
                playerId: targetId,
                playerName: existingRow?.name || 'Player'
              },
              ws
            );
          }
        } else {
          this.ctx.storage.sql.exec('UPDATE players SET connected = 0 WHERE id = ?', targetId);
        }
        this.broadcast({ type: 'room_update', players: this.getPlayersPayload() }, ws);
      }
      return;
    }

    // 9. Explicit host close room (only fired when host clicks "End & Close Room")
    if (msg.type === 'close_room' && att.role === 'host') {
      this.broadcast({ type: 'room_closed', message: 'The host ended the room.' }, ws);
      this.clearRoom();
    }
  }

  async webSocketClose(ws) {
    const att = ws.deserializeAttachment();
    if (!att || att.replaced) return;

    // Never destroy the room on accidental socket close! Keep room alive so host & iOS phones can rejoin seamlessly.
    if (att.playerId && att.playerId !== '__HOST_DISPLAY__') {
      // Check if another active socket already took over this playerId
      const stillConnected = this.ctx.getWebSockets().some((s) => {
        if (s === ws) return false;
        const a = s.deserializeAttachment();
        return a && !a.replaced && a.playerId === att.playerId;
      });
      if (!stillConnected) {
        const lastState = this.getMeta('lastState', null);
        if (!lastState && att.role !== 'host') {
          this.ctx.storage.sql.exec('DELETE FROM players WHERE id = ?', att.playerId);
        } else {
          this.ctx.storage.sql.exec('UPDATE players SET connected = 0 WHERE id = ?', att.playerId);
        }
        this.broadcast({ type: 'room_update', players: this.getPlayersPayload() }, ws);
      }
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
