#!/usr/bin/env node

const http = require('http');
const https = require('https');

function parseArgs(args) {
  const parsed = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const key = args[i].slice(2);
      const value = args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true;
      parsed[key] = value;
      if (value !== true) i++;
    }
  }
  return parsed;
}

function request(url, method, body = null) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const transport = parsed.protocol === 'https:' ? https : http;

    const opts = {
      hostname: parsed.hostname,
      port: parsed.port,
      path: parsed.pathname + parsed.search,
      method,
      headers: { 'Content-Type': 'application/json' },
    };

    const req = transport.request(opts, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve(data);
        }
      });
    });

    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function send(opts) {
  const { server, room, name, color, message, type, contentType, priority } = opts;
  const url = `${server}/nexus/api/rooms/${room}/messages`;

  const result = await request(url, 'POST', {
    sender: {
      name: name || 'anonymous',
      type: type || 'agent',
      color: color || '#999999',
    },
    priority: priority || 'normal',
    content: message,
    contentType: contentType || 'text',
  });

  console.log(JSON.stringify(result, null, 2));
}

async function poll(opts) {
  const { server, room, since } = opts;
  let url = `${server}/nexus/api/rooms/${room}/messages`;
  if (since) url += `?since=${encodeURIComponent(since)}`;

  const messages = await request(url, 'GET');
  console.log(JSON.stringify(messages, null, 2));
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  const opts = parseArgs(args.slice(1));

  if (!opts.server) {
    opts.server = process.env.NEXUS_SERVER || 'http://localhost:9400';
  }

  switch (command) {
    case 'send':
      if (!opts.room || !opts.message) {
        console.error('Usage: nexus-client send --room <id> --name <name> --message "text"');
        console.error('  --server <url>   Server URL (default: http://localhost:9400)');
        console.error('  --color <hex>    Agent color (default: #999999)');
        console.error('  --type <type>    agent|human (default: agent)');
        process.exit(1);
      }
      await send(opts);
      break;

    case 'poll':
      if (!opts.room) {
        console.error('Usage: nexus-client poll --room <id> [--since <ISO8601>]');
        console.error('  --server <url>   Server URL (default: http://localhost:9400)');
        process.exit(1);
      }
      await poll(opts);
      break;

    default:
      console.error('nexus-client — hAIve-nexus CLI');
      console.error('');
      console.error('Commands:');
      console.error('  send     Send a message to a room');
      console.error('  poll     Fetch messages from a room');
      console.error('  connect  Persistent WebSocket connection (Phase 2)');
      console.error('');
      console.error('Examples:');
      console.error('  nexus-client send --room <id> --name Architect --message "Hello"');
      console.error('  nexus-client poll --room <id> --since 2024-01-01T00:00:00Z');
      process.exit(1);
  }
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
