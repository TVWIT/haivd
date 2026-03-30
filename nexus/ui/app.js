/* hAIve-nexus UI */

const API = '/nexus/api';
let ws = null;
let currentRoom = null;

// DOM elements
const lobby = document.getElementById('lobby');
const roomView = document.getElementById('room-view');
const roomsContainer = document.getElementById('rooms-container');
const createRoomForm = document.getElementById('create-room-form');
const roomTitle = document.getElementById('room-title');
const presenceBar = document.getElementById('presence-bar');
const messagesEl = document.getElementById('messages');
const msgInput = document.getElementById('msg-input');
const sendBtn = document.getElementById('send-btn');
const backBtn = document.getElementById('back-btn');
const promptsPanel = document.getElementById('prompts-panel');
const promptsContainer = document.getElementById('prompts-container');
const closePrompts = document.getElementById('close-prompts');

// ---- API helpers ----

async function apiFetch(path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  return res.json();
}

// ---- Lobby ----

async function loadRooms() {
  const rooms = await apiFetch('/rooms');
  roomsContainer.innerHTML = '';

  if (!rooms.length) {
    roomsContainer.innerHTML = '<p style="color:var(--text-muted)">No rooms yet.</p>';
    return;
  }

  rooms.forEach((room) => {
    const card = document.createElement('div');
    card.className = 'room-card';
    card.innerHTML = `
      <div class="room-info">
        <h3>${esc(room.name)}</h3>
        <span class="room-id">${room.id}</span>
      </div>
      <div class="room-actions">
        <button class="btn-secondary" data-prompts="${room.id}">Prompts</button>
        <button class="btn-danger" data-delete="${room.id}">Delete</button>
      </div>
    `;
    card.querySelector('.room-info').addEventListener('click', () => joinRoom(room));
    card.querySelector('[data-delete]').addEventListener('click', (e) => {
      e.stopPropagation();
      deleteRoom(room.id);
    });
    card.querySelector('[data-prompts]').addEventListener('click', (e) => {
      e.stopPropagation();
      showPrompts(room.id);
    });
    roomsContainer.appendChild(card);
  });
}

createRoomForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('room-name').value.trim();
  const agents = document.getElementById('agent-names').value.trim();

  const room = await apiFetch('/rooms', {
    method: 'POST',
    body: JSON.stringify({ name, config: { agents: agents ? agents.split(',').map((a) => a.trim()) : [] } }),
  });

  document.getElementById('room-name').value = '';
  document.getElementById('agent-names').value = '';

  joinRoom(room);
});

async function deleteRoom(id) {
  if (!confirm('Delete this room?')) return;
  await apiFetch(`/rooms/${id}`, { method: 'DELETE' });
  loadRooms();
}

// ---- Room ----

function joinRoom(room) {
  currentRoom = room;
  lobby.classList.add('hidden');
  roomView.classList.remove('hidden');
  roomTitle.textContent = room.name;
  messagesEl.innerHTML = '';
  promptsPanel.classList.add('hidden');

  connectWS(room.id);
}

backBtn.addEventListener('click', () => {
  leaveRoom();
});

function leaveRoom() {
  if (ws) {
    ws.close();
    ws = null;
  }
  currentRoom = null;
  roomView.classList.add('hidden');
  lobby.classList.remove('hidden');
  loadRooms();
}

// ---- WebSocket ----

function connectWS(roomId) {
  if (ws) ws.close();

  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = `${proto}://${location.host}/nexus/room/${roomId}?name=Observer&type=human&color=%23ffffff`;

  ws = new WebSocket(url);

  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);

    if (data.type === 'history') {
      data.messages.forEach(renderMessage);
      scrollToBottom();
    } else if (data.type === 'message') {
      renderMessage(data.message);
      scrollToBottom();
    } else if (data.type === 'presence') {
      updatePresence(data.presence);
    }
  };

  ws.onclose = () => {
    if (currentRoom && currentRoom.id === roomId) {
      // Reconnect after 2s
      setTimeout(() => {
        if (currentRoom && currentRoom.id === roomId) connectWS(roomId);
      }, 2000);
    }
  };

  // Heartbeat
  const hb = setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'heartbeat' }));
    } else {
      clearInterval(hb);
    }
  }, 15000);
}

// ---- Messages ----

function renderMessage(msg) {
  const div = document.createElement('div');

  if (msg.contentType === 'status') {
    div.className = 'msg msg-status';
    div.textContent = msg.content;
  } else {
    div.className = `msg${msg.priority === 'high' ? ' msg-high' : ''}`;
    const time = new Date(msg.timestamp).toLocaleTimeString();
    div.innerHTML = `
      <div class="msg-header">
        <span class="sender-name" style="color:${esc(msg.sender.color)}">${esc(msg.sender.name)}</span>
        <span class="msg-time">${time}</span>
        ${msg.priority === 'high' ? '<span style="color:var(--high-priority);font-size:0.7rem">HIGH</span>' : ''}
      </div>
      <div class="msg-content">${esc(msg.content)}</div>
    `;
  }

  messagesEl.appendChild(div);
}

function scrollToBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

// ---- Send ----

function sendMessage() {
  const text = msgInput.value.trim();
  if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;

  ws.send(JSON.stringify({
    type: 'message',
    content: text,
    contentType: 'text',
  }));

  msgInput.value = '';
}

sendBtn.addEventListener('click', sendMessage);
msgInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') sendMessage();
});

// ---- Presence ----

function updatePresence(presence) {
  if (!presence) return;
  presenceBar.innerHTML = '';

  const now = Date.now();
  for (const [name, ts] of Object.entries(presence)) {
    const age = now - parseInt(ts, 10);
    let statusClass = 'dot-online';
    if (age > 60000) statusClass = 'dot-offline';
    else if (age > 30000) statusClass = 'dot-stale';

    const dot = document.createElement('span');
    dot.className = 'presence-dot';
    dot.innerHTML = `<span class="dot ${statusClass}"></span>${esc(name)}`;
    presenceBar.appendChild(dot);
  }
}

// Periodically fetch presence
setInterval(async () => {
  if (!currentRoom) return;
  try {
    const room = await apiFetch(`/rooms/${currentRoom.id}`);
    if (room && room.presence) updatePresence(room.presence);
  } catch {}
}, 10000);

// ---- Prompts ----

async function showPrompts(roomId) {
  const agentInput = prompt('Enter agent names (comma-separated):');
  if (!agentInput) return;

  const agents = encodeURIComponent(agentInput.trim());
  const data = await apiFetch(`/rooms/${roomId}/prompts?agents=${agents}`);

  promptsContainer.innerHTML = '';
  for (const [name, info] of Object.entries(data)) {
    const block = document.createElement('div');
    block.className = 'prompt-block';
    block.innerHTML = `
      <h4 style="color:${esc(info.color)}">${esc(name)}</h4>
      <pre>${esc(info.prompt)}</pre>
    `;
    const copyBtn = document.createElement('button');
    copyBtn.className = 'copy-btn';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(info.prompt);
      copyBtn.textContent = 'Copied!';
      setTimeout(() => (copyBtn.textContent = 'Copy'), 1500);
    });
    block.querySelector('pre').style.position = 'relative';
    block.querySelector('pre').appendChild(copyBtn);
    promptsContainer.appendChild(block);
  }

  // Show in room view or lobby
  if (currentRoom) {
    promptsPanel.classList.remove('hidden');
  } else {
    joinRoom({ id: roomId, name: 'Room' });
    setTimeout(() => promptsPanel.classList.remove('hidden'), 500);
  }
}

closePrompts.addEventListener('click', () => {
  promptsPanel.classList.add('hidden');
});

// ---- Util ----

function esc(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

// ---- Init ----

loadRooms();
