const { randomUUID } = require('crypto');

const MAX_MESSAGES = parseInt(process.env.NEXUS_MAX_MESSAGES || '1000', 10);

class RoomManager {
  constructor(redis) {
    this.redis = redis;
  }

  async createRoom(name, config = {}) {
    const id = randomUUID();
    const now = new Date().toISOString();

    await this.redis.hset(`nexus:room:${id}:meta`, {
      id,
      name: name || 'Untitled Room',
      createdAt: now,
      config: JSON.stringify(config),
    });

    await this.redis.sadd('nexus:rooms', id);

    return { id, name: name || 'Untitled Room', createdAt: now, config };
  }

  async getRoom(id) {
    const meta = await this.redis.hgetall(`nexus:room:${id}:meta`);
    if (!meta || !meta.id) return null;

    const agents = await this.redis.smembers(`nexus:room:${id}:agents`);
    const presence = await this.redis.hgetall(`nexus:room:${id}:presence`);

    return {
      ...meta,
      config: meta.config ? JSON.parse(meta.config) : {},
      agents,
      presence,
    };
  }

  async listRooms() {
    const ids = await this.redis.smembers('nexus:rooms');
    const rooms = [];

    for (const id of ids) {
      const meta = await this.redis.hgetall(`nexus:room:${id}:meta`);
      if (meta && meta.id) {
        rooms.push({
          ...meta,
          config: meta.config ? JSON.parse(meta.config) : {},
        });
      }
    }

    return rooms;
  }

  async deleteRoom(id) {
    const exists = await this.redis.exists(`nexus:room:${id}:meta`);
    if (!exists) return false;

    await this.redis.del(
      `nexus:room:${id}:meta`,
      `nexus:room:${id}:messages`,
      `nexus:room:${id}:agents`,
      `nexus:room:${id}:presence`
    );
    await this.redis.srem('nexus:rooms', id);

    return true;
  }

  async addMessage(roomId, message) {
    const msg = {
      id: randomUUID(),
      roomId,
      timestamp: new Date().toISOString(),
      ...message,
    };

    const serialized = JSON.stringify(msg);
    await this.redis.rpush(`nexus:room:${roomId}:messages`, serialized);
    await this.redis.ltrim(`nexus:room:${roomId}:messages`, -MAX_MESSAGES, -1);

    return msg;
  }

  async getMessages(roomId, since = null) {
    const raw = await this.redis.lrange(`nexus:room:${roomId}:messages`, 0, -1);
    let messages = raw.map((m) => JSON.parse(m));

    if (since) {
      const sinceDate = new Date(since);
      messages = messages.filter((m) => new Date(m.timestamp) > sinceDate);
    }

    return messages;
  }

  async registerAgent(roomId, agentName) {
    await this.redis.sadd(`nexus:room:${roomId}:agents`, agentName);
  }

  async updatePresence(roomId, agentName) {
    await this.redis.hset(
      `nexus:room:${roomId}:presence`,
      agentName,
      Date.now().toString()
    );
  }

  async removeAgent(roomId, agentName) {
    await this.redis.srem(`nexus:room:${roomId}:agents`, agentName);
    await this.redis.hdel(`nexus:room:${roomId}:presence`, agentName);
  }
}

module.exports = { RoomManager };
