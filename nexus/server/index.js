const uWS = require('uWebSockets.js');
const Redis = require('ioredis');
const path = require('path');
const fs = require('fs');
const { RoomManager } = require('./rooms');
const { setupWebSocket } = require('./ws');
const { setupAPI } = require('./api');

const PORT = parseInt(process.env.NEXUS_PORT || '9400', 10);
const HOST = process.env.NEXUS_HOST || '0.0.0.0';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

const redis = new Redis(REDIS_URL);
const roomManager = new RoomManager(redis);

const app = uWS.App();

// Setup WebSocket hub
setupWebSocket(app, roomManager);

// Setup HTTP API
setupAPI(app, roomManager);

// Serve static UI files
const uiDir = path.join(__dirname, '..', 'ui');

function serveFile(res, filePath, contentType) {
  res.onAborted(() => {});
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    res.cork(() => {
      res.writeStatus('200 OK');
      res.writeHeader('Content-Type', contentType);
      res.writeHeader('Access-Control-Allow-Origin', process.env.NEXUS_CORS_ORIGIN || '*');
      res.end(content);
    });
  } catch {
    res.cork(() => {
      res.writeStatus('404 Not Found');
      res.end('Not found');
    });
  }
}

app.get('/nexus/ui', (res) => serveFile(res, path.join(uiDir, 'index.html'), 'text/html'));
app.get('/nexus/ui/', (res) => serveFile(res, path.join(uiDir, 'index.html'), 'text/html'));
app.get('/nexus/ui/app.js', (res) => serveFile(res, path.join(uiDir, 'app.js'), 'application/javascript'));
app.get('/nexus/ui/style.css', (res) => serveFile(res, path.join(uiDir, 'style.css'), 'text/css'));

// Health check
app.get('/nexus/health', (res) => {
  res.cork(() => {
    res.writeStatus('200 OK');
    res.writeHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ status: 'ok', service: 'haive-nexus' }));
  });
});

app.listen(HOST, PORT, (token) => {
  if (token) {
    console.log(`hAIve-nexus listening on ${HOST}:${PORT}`);
    console.log(`  API:  http://${HOST}:${PORT}/nexus/api/rooms`);
    console.log(`  UI:   http://${HOST}:${PORT}/nexus/ui`);
    console.log(`  WS:   ws://${HOST}:${PORT}/nexus/room/:id`);
  } else {
    console.error(`Failed to listen on ${HOST}:${PORT}`);
    process.exit(1);
  }
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('Shutting down...');
  redis.disconnect();
  process.exit(0);
});
