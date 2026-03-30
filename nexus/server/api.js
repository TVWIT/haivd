const { generatePromptsForRoom } = require('./prompts');

function readBody(res) {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    res.onData((chunk, isLast) => {
      buffer = Buffer.concat([buffer, Buffer.from(chunk)]);
      if (isLast) {
        try {
          resolve(JSON.parse(buffer.toString()));
        } catch {
          resolve({});
        }
      }
    });
    res.onAborted(() => reject(new Error('Request aborted')));
  });
}

function sendJSON(res, statusCode, data) {
  res.cork(() => {
    res.writeStatus(statusCode);
    res.writeHeader('Content-Type', 'application/json');
    res.writeHeader('Access-Control-Allow-Origin', process.env.NEXUS_CORS_ORIGIN || '*');
    res.end(JSON.stringify(data));
  });
}

function setupAPI(app, roomManager) {
  // CORS preflight
  app.options('/nexus/api/*', (res) => {
    res.cork(() => {
      res.writeHeader('Access-Control-Allow-Origin', process.env.NEXUS_CORS_ORIGIN || '*');
      res.writeHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.writeHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.end();
    });
  });

  // Create room
  app.post('/nexus/api/rooms', async (res, req) => {
    res.onAborted(() => {});
    try {
      const body = await readBody(res);
      const room = await roomManager.createRoom(body.name, body.config);
      sendJSON(res, '201 Created', room);
    } catch (err) {
      sendJSON(res, '500 Internal Server Error', { error: err.message });
    }
  });

  // List rooms
  app.get('/nexus/api/rooms', async (res) => {
    res.onAborted(() => {});
    try {
      const rooms = await roomManager.listRooms();
      sendJSON(res, '200 OK', rooms);
    } catch (err) {
      sendJSON(res, '500 Internal Server Error', { error: err.message });
    }
  });

  // Get room
  app.get('/nexus/api/rooms/:id', async (res, req) => {
    res.onAborted(() => {});
    const id = req.getParameter(0);
    try {
      const room = await roomManager.getRoom(id);
      if (!room) {
        sendJSON(res, '404 Not Found', { error: 'Room not found' });
        return;
      }
      sendJSON(res, '200 OK', room);
    } catch (err) {
      sendJSON(res, '500 Internal Server Error', { error: err.message });
    }
  });

  // Delete room
  app.del('/nexus/api/rooms/:id', async (res, req) => {
    res.onAborted(() => {});
    const id = req.getParameter(0);
    try {
      const deleted = await roomManager.deleteRoom(id);
      if (!deleted) {
        sendJSON(res, '404 Not Found', { error: 'Room not found' });
        return;
      }
      sendJSON(res, '200 OK', { deleted: true });
    } catch (err) {
      sendJSON(res, '500 Internal Server Error', { error: err.message });
    }
  });

  // Get messages
  app.get('/nexus/api/rooms/:id/messages', async (res, req) => {
    res.onAborted(() => {});
    const id = req.getParameter(0);
    const query = req.getQuery() || '';
    const params = new URLSearchParams(query);
    const since = params.get('since');

    try {
      const messages = await roomManager.getMessages(id, since);
      sendJSON(res, '200 OK', messages);
    } catch (err) {
      sendJSON(res, '500 Internal Server Error', { error: err.message });
    }
  });

  // Post message (HTTP fallback)
  app.post('/nexus/api/rooms/:id/messages', async (res, req) => {
    res.onAborted(() => {});
    const id = req.getParameter(0);

    try {
      const body = await readBody(res);
      const msg = await roomManager.addMessage(id, {
        sender: body.sender || { name: 'anonymous', type: 'agent', color: '#999' },
        priority: body.sender?.type === 'human' ? 'high' : (body.priority || 'normal'),
        content: body.content || '',
        contentType: body.contentType || 'text',
        replyTo: body.replyTo || null,
        metadata: body.metadata || {},
      });

      // Broadcast via WS
      app.publish(`room:${id}`, JSON.stringify({ type: 'message', message: msg }));

      sendJSON(res, '201 Created', msg);
    } catch (err) {
      sendJSON(res, '500 Internal Server Error', { error: err.message });
    }
  });

  // Generate bootstrap prompts
  app.get('/nexus/api/rooms/:id/prompts', async (res, req) => {
    res.onAborted(() => {});
    const id = req.getParameter(0);
    const query = req.getQuery() || '';
    const params = new URLSearchParams(query);
    const agentsParam = params.get('agents') || '';

    if (!agentsParam) {
      sendJSON(res, '400 Bad Request', { error: 'agents query parameter required (comma-separated)' });
      return;
    }

    try {
      const room = await roomManager.getRoom(id);
      if (!room) {
        sendJSON(res, '404 Not Found', { error: 'Room not found' });
        return;
      }

      const agentNames = agentsParam.split(',').map((n) => n.trim()).filter(Boolean);
      const host = req.getHeader('host') || `localhost:${process.env.NEXUS_PORT || 9400}`;
      const protocol = req.getHeader('x-forwarded-proto') || 'http';
      const serverUrl = `${protocol}://${host}`;

      const prompts = generatePromptsForRoom(id, serverUrl, agentNames);
      sendJSON(res, '200 OK', prompts);
    } catch (err) {
      sendJSON(res, '500 Internal Server Error', { error: err.message });
    }
  });
}

module.exports = { setupAPI };
