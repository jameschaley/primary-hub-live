import { DurableObject } from 'cloudflare:workers';
import * as core from './room-core.js';

const IDLE_MS = 8 * 60 * 60 * 1000; // a room that nobody has touched for 8 hours is wiped
const TOUCH_EVERY_MS = 60 * 1000; // record activity at most once a minute (not on every picture frame)

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const self = this;
    this.lastTouch = 0;
    // iPads send "ping" every 25s to keep school wifi from dropping the connection.
    // Cloudflare answers "pong" itself, without waking the room, so this costs nothing.
    try { ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); } catch (e) {}
    this.room = {
      sockets: () => self.ctx.getWebSockets(),
      getAtt: (ws) => ws.deserializeAttachment() || {},
      setAtt: (ws, a) => ws.serializeAttachment(a),
      get: (k) => self.ctx.storage.get(k),
      put: (k, v) => self.ctx.storage.put(k, v),
      del: (k) => self.ctx.storage.delete(k),
      touch: async () => {
        const now = Date.now();
        if (now - self.lastTouch < TOUCH_EVERY_MS) return;
        self.lastTouch = now;
        await self.ctx.storage.put('last', now);
        if (!(await self.ctx.storage.getAlarm())) await self.ctx.storage.setAlarm(now + IDLE_MS);
      },
    };
  }
  async fetch(request) {
    const url = new URL(request.url);
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    await core.onConnect(this.room, server, url.searchParams.get('role') === 'teacher' ? 'teacher' : 'student', url.searchParams.get('key') || '');
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, message) { await core.onMessage(this.room, ws, typeof message === 'string' ? message : ''); }
  async webSocketClose(ws, code, reason) { try { ws.close(code, reason); } catch (e) {} await core.onClose(this.room, ws); }
  async webSocketError(ws) { await core.onClose(this.room, ws); }
  async alarm() {
    // Only wipe after 8 hours with NO activity (previously it wiped 8 hours after the first lesson, even mid-class).
    const last = (await this.ctx.storage.get('last')) || 0;
    if (Date.now() - last < IDLE_MS) { await this.ctx.storage.setAlarm(last + IDLE_MS); return; }
    this.ctx.getWebSockets().forEach((w) => { try { w.close(1001, 'class ended'); } catch (e) {} });
    await this.ctx.storage.deleteAll();
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws') {
      const code = (url.searchParams.get('c') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) return new Response('Class code required', { status: 400 });
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      return env.ROOM.get(env.ROOM.idFromName(code)).fetch(request);
    }
    if (url.pathname === '/health') return new Response('ok');
    return new Response('Not found', { status: 404 });
  },
};
