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
      // Prefer real home/office Wi-Fi LAN addresses over virtual WSL/Docker subnets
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

function broadcastAll(room, payload, excludeWs = null) {
  const raw = JSON.stringify(payload);
  if (room.hostWs && room.hostWs !== excludeWs && room.hostWs.readyState === 1) {
    room.hostWs.send(raw);
  }
  for (const client of room.clients) {
    // The host of an online game is also one of its players, so it is already covered above
    if (client.ws !== excludeWs && client.ws !== room.hostWs && client.ws.readyState === 1) {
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
  let isHostDisplay = false;

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }

    // 1. Computer creates a Party / QR Host Display Room (main 3D TV screen)
    if (msg.type === 'create_party_host') {
      const code = generateCode();
      const lanIp = getLanIp();
      const room = {
        code,
        hostWs: ws,
        isPartyMode: true,
        clients: [],
        lastState: null
      };
      rooms.set(code, room);
      currentRoom = room;
      isHostDisplay = true;

      ws.send(
        JSON.stringify({
          type: 'party_room_created',
          roomCode: code,
          lanIp,
          serverPort: PORT,
          players: []
        })
      );
      return;
    }

    // 2. Classic peer room (host is also a player)
    if (msg.type === 'create_room') {
      const code = generateCode();
      const playerId = `p_${Date.now().toString(36)}`;
      const room = {
        code,
        hostWs: ws,
        isPartyMode: false,
        clients: [{ ws, id: playerId, name: msg.name || 'Host', tokenId: msg.tokenId || 'crown', connected: true }],
        lastState: null
      };
      rooms.set(code, room);
      currentRoom = room;
      currentPlayerId = playerId;

      ws.send(
        JSON.stringify({
          type: 'room_created',
          roomCode: code,
          lanIp: getLanIp(),
          playerId,
          players: getPlayersPayload(room)
        })
      );
      return;
    }

    // 3. Mobile phone or guest joins room
    if (msg.type === 'join_room' || msg.type === 'join_phone') {
      const code = (msg.roomCode || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) {
        ws.send(JSON.stringify({ type: 'error', message: `Room "${code}" not found. Check the QR code on the computer screen.` }));
        return;
      }

      // Check if reconnecting by existing player name
      const requestedName = (msg.name || '').trim() || `Player ${room.clients.length + 1}`;
      const existing = room.clients.find(
        (c) => c.name.toLowerCase() === requestedName.toLowerCase() && c.connected === false
      );

      let playerId;
      if (existing) {
        existing.ws = ws;
        existing.connected = true;
        if (msg.tokenId) existing.tokenId = msg.tokenId;
        playerId = existing.id;
      } else {
        if (room.clients.length >= 4) {
          ws.send(JSON.stringify({ type: 'error', message: 'Room is full (max 4 players).' }));
          return;
        }
        playerId = `p_${Date.now().toString(36)}_${room.clients.length + 1}`;
        room.clients.push({
          ws,
          id: playerId,
          name: requestedName,
          tokenId: msg.tokenId || 'car',
          connected: true
        });
      }

      currentRoom = room;
      currentPlayerId = playerId;

      const players = getPlayersPayload(room);
      ws.send(
        JSON.stringify({
          type: 'room_joined',
          roomCode: code,
          playerId,
          isPartyMode: room.isPartyMode,
          players,
          state: room.lastState
        })
      );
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

    // 5. Host broadcasts authoritative gameState to all connected phones
    if (msg.type === 'sync_state') {
      const room = rooms.get(msg.roomCode);
      if (room) {
        room.lastState = msg.state;
        broadcastAll(room, { type: 'sync_state', state: msg.state, extra: msg.extra }, ws);
      }
      return;
    }

    // 6. Mobile phone sends a controller action -> forwarded to Host PC!
    if (msg.type === 'player_action') {
      const room = rooms.get(msg.roomCode);
      if (room && room.hostWs && room.hostWs.readyState === 1) {
        room.hostWs.send(
          JSON.stringify({
            type: 'player_action',
            playerId: msg.playerId || currentPlayerId,
            action: msg.action,
            payload: msg.payload || {}
          })
        );
      }
      return;
    }

    // 7. Quick chat / emoji taunt -> broadcast to PC 3D board & all phones
    if (msg.type === 'chat_taunt') {
      const room = rooms.get(msg.roomCode);
      if (room) {
        broadcastAll(room, {
          type: 'chat_taunt',
          playerId: msg.playerId || currentPlayerId,
          playerName: msg.playerName,
          text: msg.text
        });
      }
      return;
    }
  });

  ws.on('close', () => {
    if (!currentRoom) return;
    if (isHostDisplay) {
      broadcastAll(currentRoom, { type: 'error', message: 'Host computer disconnected.' }, ws);
      rooms.delete(currentRoom.code);
      return;
    }
    const client = currentRoom.clients.find((c) => c.id === currentPlayerId);
    if (client) {
      // Before game starts, remove cleanly; during game, mark disconnected so they can reconnect!
      if (!currentRoom.lastState) {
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
