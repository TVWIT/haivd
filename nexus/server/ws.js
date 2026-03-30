const { RoomManager } = require('./rooms');

// Map of roomId -> Set of WebSocket connections
const roomSubscribers = new Map();

function setupWebSocket(app, roomManager) {
  app.ws('/nexus/room/:id', {
    idleTimeout: 120,
    maxPayloadLength: 64 * 1024,

    upgrade: (res, req, context) => {
      const roomId = req.getParameter(0);
      const url = req.getUrl();
      const query = req.getQuery() || '';

      // Parse agent name from query string
      const params = new URLSearchParams(query);
      const name = params.get('name') || 'anonymous';
      const color = params.get('color') || '#999999';
      const type = params.get('type') || 'agent';

      res.upgrade(
        { roomId, name, color, type },
        req.getHeader('sec-websocket-key'),
        req.getHeader('sec-websocket-protocol'),
        req.getHeader('sec-websocket-extensions'),
        context
      );
    },

    open: async (ws) => {
      const { roomId, name, type } = ws.getUserData();

      // Subscribe to room topic
      ws.subscribe(`room:${roomId}`);

      // Track subscriber
      if (!roomSubscribers.has(roomId)) {
        roomSubscribers.set(roomId, new Set());
      }
      roomSubscribers.get(roomId).add(ws);

      // Register agent and update presence
      await roomManager.registerAgent(roomId, name);
      await roomManager.updatePresence(roomId, name);

      // Send message history
      const messages = await roomManager.getMessages(roomId);
      ws.send(JSON.stringify({ type: 'history', messages }));

      // Broadcast join event
      const joinMsg = await roomManager.addMessage(roomId, {
        sender: { name, type, color: ws.getUserData().color },
        priority: 'normal',
        content: `${name} joined the room`,
        contentType: 'status',
        replyTo: null,
        metadata: {},
      });

      app.publish(`room:${roomId}`, JSON.stringify({ type: 'message', message: joinMsg }));
    },

    message: async (ws, rawMessage, isBinary) => {
      const { roomId, name, color, type } = ws.getUserData();

      try {
        const text = Buffer.from(rawMessage).toString('utf-8');
        const data = JSON.parse(text);

        // Handle heartbeat
        if (data.type === 'heartbeat') {
          await roomManager.updatePresence(roomId, name);
          ws.send(JSON.stringify({ type: 'heartbeat_ack' }));
          return;
        }

        // Handle chat message
        if (data.type === 'message') {
          const priority = type === 'human' ? 'high' : (data.priority || 'normal');

          const msg = await roomManager.addMessage(roomId, {
            sender: { name, type, color },
            priority,
            content: data.content || '',
            contentType: data.contentType || 'text',
            replyTo: data.replyTo || null,
            metadata: data.metadata || {},
          });

          app.publish(`room:${roomId}`, JSON.stringify({ type: 'message', message: msg }));
        }
      } catch (err) {
        ws.send(JSON.stringify({ type: 'error', error: 'Invalid message format' }));
      }
    },

    close: async (ws, code, message) => {
      const { roomId, name, type, color } = ws.getUserData();

      // Remove from subscribers
      const subs = roomSubscribers.get(roomId);
      if (subs) {
        subs.delete(ws);
        if (subs.size === 0) roomSubscribers.delete(roomId);
      }

      // Broadcast leave event
      const leaveMsg = await roomManager.addMessage(roomId, {
        sender: { name, type, color },
        priority: 'normal',
        content: `${name} left the room`,
        contentType: 'status',
        replyTo: null,
        metadata: {},
      });

      app.publish(`room:${roomId}`, JSON.stringify({ type: 'message', message: leaveMsg }));
    },
  });

  return roomSubscribers;
}

module.exports = { setupWebSocket, roomSubscribers };
