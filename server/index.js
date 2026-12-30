import http from 'http';
import os from 'os';
import { WebSocketServer } from 'ws';

const PORT = process.env.PORT || 3001;

function getLanIp() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      const lower = name.toLowerCase();
      const isVirtual =
        lower.includes('wsl') ||
        lower.includes('vethernet') ||
        lower.includes('virtual') ||
        lower.includes('hyper-v') ||
        lower.includes('docker');
      candidates.push({ address: net.address, name, isVirtual });
    }
  }
  const preferred =
    candidates.find((c) => !c.isVirtual && c.address.startsWith('192.168.')) ||
    candidates.find((c) => !c.isVirtual && c.address.startsWith('10.')) ||
    candidates.find((c) => !c.isVirtual) ||
    candidates[0];
  return preferred ? preferred.address : 'localhost';
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json');
  if (req.url === '/info') {
    res.end(JSON.stringify({ lanIp: getLanIp(), port: PORT, status: 'ok' }));
    return;
  }
  res.end(JSON.stringify({ name: 'MONOPOLU 3D Party Server', lanIp: getLanIp(), port: PORT }));
});

const wss = new WebSocketServer({ server });
const rooms = new Map();

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastAll(room, payload, excludeWs = null) {
  const raw = JSON.stringify(payload);
  if (room.hostWs && room.hostWs !== excludeWs && room.hostWs.readyState === 1) {
    room.hostWs.send(raw);
  }
  for (const client of room.clients) {
    // The host of an online game is also one of its players, so it is already covered above
    if (client.ws && client.ws !== excludeWs && client.ws !== room.hostWs && client.ws.readyState === 1) {
      client.ws.send(raw);
    }
  }
}

function getPlayersPayload(room) {
  return room.clients.map(({ id, name, tokenId, connected }) => ({
    id,
    name,
    tokenId,
    connected: connected !== false
  }));
}

wss.on('connection', (ws) => {
  let currentRoom = null;
  let currentPlayerId = null;
  let isHostSocket = false;

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }

    if (msg.type === 'ping') {
      sendJson(ws, { type: 'pong', ts: Date.now() });
      return;
    }

    // 1. Computer creates a Party / QR Host Display Room
    if (msg.type === 'create_party_host') {
      const code = (msg.roomCode || generateCode()).toUpperCase();
      const lanIp = getLanIp();
      const room = {
        code,
        hostWs: ws,
        hostClientId: msg.clientId || null,
        hostPlayerId: '__HOST_DISPLAY__',
        isPartyMode: true,
        clients: [],
        lastState: null,
        chatHistory: []
      };
      rooms.set(code, room);
      currentRoom = room;
      currentPlayerId = '__HOST_DISPLAY__';
      isHostSocket = true;

      sendJson(ws, {
        type: 'party_room_created',
        roomCode: code,
        lanIp,
        serverPort: PORT,
        players: []
      });
      return;
    }

    // 1b. Host silently rejoins existing room after refresh / blip
    if (msg.type === 'rejoin_host') {
      const code = (msg.roomCode || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) {
        sendJson(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: `Room "${code}" is no longer active.` });
        return;
      }
      if (room.hostWs && room.hostWs !== ws) {
        room.hostWs._replaced = true;
        try {
          room.hostWs.close();
        } catch {
          // Ignore
        }
      }
      room.hostWs = ws;
      currentRoom = room;
      currentPlayerId = room.hostPlayerId;
      isHostSocket = true;

      const hostClient = room.clients.find((c) => c.id === room.hostPlayerId);
      if (hostClient) {
        hostClient.ws = ws;
        hostClient.connected = true;
      }

      const players = getPlayersPayload(room);
      sendJson(ws, {
        type: 'room_rejoined',
        roomCode: code,
        isHost: true,
        isPartyMode: room.isPartyMode,
        lanIp: getLanIp(),
        playerId: room.hostPlayerId,
        players,
        state: room.lastState,
        chatHistory: room.chatHistory || []
      });
      broadcastAll(room, { type: 'room_update', players }, ws);
      return;
    }

    // 2. Classic peer room (host is also a player)
    if (msg.type === 'create_room') {
      const code = (msg.roomCode || generateCode()).toUpperCase();
      const playerId = `p_${Date.now().toString(36)}`;
      const room = {
        code,
        hostWs: ws,
        hostClientId: msg.clientId || null,
        hostPlayerId: playerId,
        isPartyMode: false,
        clients: [
          {
            ws,
            id: playerId,
            clientId: msg.clientId || null,
            name: msg.name || 'Host',
            tokenId: msg.tokenId || 'crown',
            connected: true
          }
        ],
        lastState: null,
        chatHistory: []
      };
      rooms.set(code, room);
      currentRoom = room;
      currentPlayerId = playerId;
      isHostSocket = true;

      sendJson(ws, {
        type: 'room_created',
        roomCode: code,
        lanIp: getLanIp(),
        playerId,
        players: getPlayersPayload(room)
      });
      return;
    }

    // 3. Mobile phone or guest joins / silently rejoins room
    if (msg.type === 'join_room' || msg.type === 'join_phone') {
      const code = (msg.roomCode || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) {
        sendJson(ws, {
          type: 'error',
          code: 'ROOM_NOT_FOUND',
          message: `Room "${code}" not found. Check the QR code on the computer screen.`
        });
        return;
      }

      const requestedName = (msg.name || '').trim() || `Player ${room.clients.length + 1}`;
      const existing =
        (msg.clientId && room.clients.find((c) => c.clientId && c.clientId === msg.clientId)) ||
        (msg.playerId && room.clients.find((c) => c.id === msg.playerId)) ||
        room.clients.find(
          (c) =>
            c.name.toLowerCase() === requestedName.toLowerCase() &&
            (c.connected === false || room.lastState !== null)
        );

      let playerId;
      if (existing) {
        if (existing.ws && existing.ws !== ws) {
          existing.ws._replaced = true;
          try {
            existing.ws.close();
          } catch {
            // Ignore
          }
        }
        existing.ws = ws;
        existing.connected = true;
        if (msg.clientId) existing.clientId = msg.clientId;
        if (!room.lastState && msg.tokenId) existing.tokenId = msg.tokenId;
        playerId = existing.id;
        if (playerId === room.hostPlayerId) {
          room.hostWs = ws;
          isHostSocket = true;
        }
      } else {
        if (room.lastState !== null) {
          sendJson(ws, {
            type: 'error',
            code: 'MATCH_IN_PROGRESS',
            message: 'Match is already in progress. Enter your existing player name to rejoin your seat.'
          });
          return;
        }
        const dup = room.clients.find(
          (c) => c.name.toLowerCase() === requestedName.toLowerCase() && c.connected !== false
        );
        if (dup) {
          sendJson(ws, {
            type: 'error',
            code: 'DUPLICATE_NAME',
            message: `Name "${requestedName}" is already in this room. Pick another name.`
          });
          return;
        }
        if (room.clients.length >= 8) {
          sendJson(ws, { type: 'error', code: 'ROOM_FULL', message: 'Room is full (max 8 players).' });
          return;
        }
        playerId = `p_${Date.now().toString(36)}_${room.clients.length + 1}`;
        room.clients.push({
          ws,
          id: playerId,
          clientId: msg.clientId || null,
          name: requestedName,
          tokenId: msg.tokenId || 'car',
          connected: true
        });
      }

      currentRoom = room;
      currentPlayerId = playerId;

      const players = getPlayersPayload(room);
      sendJson(ws, {
        type: 'room_joined',
        roomCode: code,
        playerId,
        isHost: playerId === room.hostPlayerId,
        isPartyMode: room.isPartyMode,
        players,
        state: room.lastState,
        chatHistory: room.chatHistory || []
      });
      broadcastAll(room, { type: 'room_update', players }, ws);
      return;
    }

    // 4. Host starts the game
    if (msg.type === 'start_game') {
      const room = rooms.get(msg.roomCode);
      if (room) {
        room.lastState = msg.state;
        broadcastAll(room, { type: 'game_started', state: msg.state });
      }
      return;
    }

    // 5. Host broadcasts authoritative gameState
    if (msg.type === 'sync_state') {
      const room = rooms.get(msg.roomCode);
      if (room) {
        room.lastState = msg.state;
        broadcastAll(room, { type: 'sync_state', state: msg.state, extra: msg.extra }, ws);
      }
      return;
    }

    // 6. Controller action -> forwarded to Host
    if (msg.type === 'player_action') {
      const room = rooms.get(msg.roomCode);
      if (room && room.hostWs && room.hostWs.readyState === 1) {
        sendJson(room.hostWs, {
          type: 'player_action',
          playerId: msg.playerId || currentPlayerId,
          action: msg.action,
          payload: msg.payload || {}
        });
      }
      return;
    }

    // 7. Advanced Room Chat / Quick Taunt / Mentions
    if (msg.type === 'chat_message' || msg.type === 'chat_taunt') {
      const room = rooms.get(msg.roomCode) || currentRoom;
      const cleanText = String(msg.text || '').trim().slice(0, 140);
      if (room && cleanText) {
        const entry = {
          id: msg.id || `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          playerId: msg.playerId || currentPlayerId,
          playerName: String(msg.playerName || 'Player').slice(0, 20),
          playerColor: msg.playerColor || null,
          playerEmoji: msg.playerEmoji || null,
          targetId: msg.targetId || null,
          targetName: msg.targetName ? String(msg.targetName).slice(0, 20) : null,
          kind: msg.kind || (msg.type === 'chat_taunt' ? 'taunt' : 'chat'),
          text: cleanText,
          ts: Date.now()
        };
        room.chatHistory = [...(room.chatHistory || []), entry].slice(-50);
        broadcastAll(room, {
          type: 'chat_message',
          message: entry,
          playerId: entry.playerId,
          playerName: entry.playerName,
          text: entry.text
        });
      }
      return;
    }

    // 8. Explicit player leave (temporary step-away keeps seat; permanent=true removes player from game)
    if (msg.type === 'leave_room') {
      const room = rooms.get(msg.roomCode) || currentRoom;
      const targetId = msg.playerId || currentPlayerId;
      if (room && targetId && targetId !== '__HOST_DISPLAY__') {
        const existing = room.clients.find((cl) => cl.id === targetId);
        if (msg.permanent || !room.lastState) {
          room.clients = room.clients.filter((c) => c.id !== targetId);
          if (msg.permanent && room.lastState) {
            broadcastAll(
              room,
              {
                type: 'player_left_permanently',
                playerId: targetId,
                playerName: existing?.name || 'Player'
              },
              ws
            );
          }
        } else if (existing) {
          existing.connected = false;
        }
        broadcastAll(room, { type: 'room_update', players: getPlayersPayload(room) }, ws);
      }
      return;
    }

    // 9. Explicit host room close
    if (msg.type === 'close_room' && isHostSocket && currentRoom) {
      broadcastAll(currentRoom, { type: 'room_closed', message: 'The host ended the room.' }, ws);
      rooms.delete(currentRoom.code);
    }
  });

  ws.on('close', () => {
    if (!currentRoom || ws._replaced) return;
    // Never delete the room on accidental disconnect; allow host & iPhones to reconnect silently!
    const client = currentRoom.clients.find((c) => c.id === currentPlayerId);
    if (client && client.ws === ws) {
      if (!currentRoom.lastState && !isHostSocket) {
        currentRoom.clients = currentRoom.clients.filter((c) => c.id !== currentPlayerId);
      } else {
        client.connected = false;
      }
      broadcastAll(currentRoom, {
        type: 'room_update',
        players: getPlayersPayload(currentRoom)
      });
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const lanIp = getLanIp();
  console.log(`MONOPOLU 3D Party Server running!`);
  console.log(`  Local:   ws://localhost:${PORT}`);
  console.log(`  LAN IP:  ws://${lanIp}:${PORT}`);
});
