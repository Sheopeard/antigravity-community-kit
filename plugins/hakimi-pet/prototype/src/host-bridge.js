'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  MESSAGE_TYPES,
  createHostSyncMessage,
  createHostCommandAckMessage,
} = require('./protocol');

const DEFAULT_BRIDGE_FILE = path.join(
  os.homedir(),
  '.gemini',
  'antigravity',
  'custom_theme',
  'pet_bridge.json',
);

function parseJsonBody(req, maxBytes = 65536) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      size += Buffer.byteLength(chunk, 'utf8');
      if (size > maxBytes) {
        reject(new Error('payload-too-large'));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (_err) {
        reject(new Error('invalid-json'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload, corsOrigin) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (corsOrigin) {
    headers['Access-Control-Allow-Origin'] = corsOrigin;
    headers['Access-Control-Allow-Headers'] = 'Content-Type, X-Hakimi-Token';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
  }
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(payload));
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (origin === 'null') return true;
  return /^(https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?|file:\/\/|vscode-webview:\/\/|app:\/\/)/i.test(origin);
}

class HostHttpBridge {
  constructor(options = {}) {
    this.coordinator = options.coordinator;
    this.bridgeFilePath = options.bridgeFilePath || DEFAULT_BRIDGE_FILE;
    this.token = options.token || crypto.randomBytes(24).toString('hex');
    this.server = null;
    this.port = null;
    this.clients = new Set();
    this.hostSeq = 0;
    this.heartbeatTimer = null;
  }

  hasConnectedHost() {
    return this.clients.size > 0;
  }

  nextHostSeq() {
    this.hostSeq += 1;
    return this.hostSeq;
  }

  broadcast(eventName, payload) {
    if (this.clients.size === 0) return false;
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of Array.from(this.clients)) {
      if (res.writableEnded || res.destroyed) {
        this.clients.delete(res);
        continue;
      }
      try {
        res.write(frame);
      } catch (_err) {
        this.clients.delete(res);
      }
    }
    return this.clients.size > 0;
  }

  sendPetEvent(eventMsg) {
    if (!eventMsg || typeof eventMsg !== 'object') return false;
    if (eventMsg.type === MESSAGE_TYPES.PET_COMMAND) {
      return this.broadcast('pet-command', eventMsg);
    }
    return this.broadcast('pet-state', eventMsg);
  }

  validateAuth(req, urlObj) {
    const headerToken = req.headers['x-hakimi-token'];
    const queryToken = urlObj.searchParams.get('token');
    const provided = typeof headerToken === 'string' ? headerToken : (queryToken || '');
    if (!provided || provided.length !== this.token.length) return false;
    try {
      return crypto.timingSafeEqual(Buffer.from(provided, 'utf8'), Buffer.from(this.token, 'utf8'));
    } catch (_err) {
      return false;
    }
  }

  async handleRequest(req, res) {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    if (origin && !isAllowedOrigin(origin)) {
      sendJson(res, 403, { ok: false, error: 'forbidden-origin' }, null);
      return;
    }
    const corsOrigin = origin || '*';
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': corsOrigin,
        'Access-Control-Allow-Headers': 'Content-Type, X-Hakimi-Token',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      });
      res.end();
      return;
    }

    const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = urlObj.pathname;

    if (req.method === 'GET' && pathname === '/healthz') {
      const snap = this.coordinator ? this.coordinator.getSnapshot() : null;
      sendJson(res, 200, {
        ok: true,
        pid: process.pid,
        phase: snap ? snap.phase : null,
        state: snap ? snap.state : null,
        renderMode: snap ? snap.renderMode : null,
        connectedClients: this.clients.size,
      }, corsOrigin);
      return;
    }

    if (!this.validateAuth(req, urlObj)) {
      sendJson(res, 401, { ok: false, error: 'unauthorized' }, corsOrigin);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': corsOrigin,
      });
      this.clients.add(res);
      const snap = this.coordinator ? this.coordinator.getSnapshot() : null;
      if (snap) {
        res.write(`event: pet-state\ndata: ${JSON.stringify({
          phase: snap.phase,
          state: snap.state,
          renderMode: snap.renderMode,
          dockRect: snap.dockRect,
          ts: Date.now(),
        })}\n\n`);
      }
      req.on('close', () => {
        this.clients.delete(res);
      });
      return;
    }

    if (req.method === 'POST') {
      let body;
      try {
        body = await parseJsonBody(req);
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message }, corsOrigin);
        return;
      }

      if (!this.coordinator) {
        sendJson(res, 503, { ok: false, error: 'coordinator-unavailable' }, corsOrigin);
        return;
      }

      if (pathname === '/api/sync') {
        const msg = createHostSyncMessage({
          phase: body.phase,
          state: body.state,
          dockRect: body.dockRect,
          capabilities: body.capabilities,
          quotaPayload: body.quotaPayload,
          seq: this.nextHostSeq(),
          ts: Date.now(),
        });
        const result = this.coordinator.applyHostMessage(msg, 'host-bridge');
        sendJson(res, 200, {
          ok: true,
          accepted: Boolean(result && result.accepted),
          phase: result?.snapshot?.phase || null,
          state: result?.snapshot?.state || null,
        }, corsOrigin);
        return;
      }

      if (pathname === '/api/press') {
        if (body.dockRect) {
          this.coordinator.applyHostMessage(
            createHostSyncMessage({
              phase: undefined,
              state: undefined,
              dockRect: body.dockRect,
              capabilities: body.capabilities,
              seq: this.nextHostSeq(),
              ts: Date.now(),
            }),
            'host-bridge',
          );
        }
        const pointer = body.pointer || this.coordinator.getCursorScreenPoint();
        const resPress = this.coordinator.handleHostPress(pointer, body.gestureId || null);
        sendJson(res, 200, {
          ok: true,
          accepted: Boolean(resPress && resPress.accepted),
          phase: resPress?.snapshot?.phase || null,
        }, corsOrigin);
        return;
      }

      if (pathname === '/api/release') {
        const pointer = body.pointer || this.coordinator.getCursorScreenPoint();
        const resRel = this.coordinator.handlePointerRelease(pointer, body.gestureId || null);
        sendJson(res, 200, {
          ok: true,
          accepted: Boolean(resRel && resRel.accepted),
          phase: resRel?.snapshot?.phase || null,
        }, corsOrigin);
        return;
      }

      if (pathname === '/api/cancel') {
        const resCancel = this.coordinator.handleCancel(
          typeof body.reason === 'string' ? body.reason : 'host-bridge-cancel',
        );
        sendJson(res, 200, {
          ok: true,
          accepted: Boolean(resCancel && resCancel.accepted),
          phase: resCancel?.snapshot?.phase || null,
        }, corsOrigin);
        return;
      }

      if (pathname === '/api/command-ack') {
        const ack = createHostCommandAckMessage({
          requestId: body.requestId || 'unknown',
          command: body.command || 'unknown',
          status: body.status || (body.ok ? 'executed' : 'failed'),
          accepted: body.ok !== false,
          dryRun: Boolean(body.dryRun),
          detail: body.detail || null,
          reason: body.reason || null,
          seq: this.nextHostSeq(),
          ts: Date.now(),
        });
        this.coordinator.applyHostMessage(ack, 'host-bridge');
        sendJson(res, 200, { ok: true }, corsOrigin);
        return;
      }
    }

    sendJson(res, 404, { ok: false, error: 'not-found' }, corsOrigin);
  }

  writeBridgeFile() {
    if (!this.bridgeFilePath || !this.port) return;
    try {
      const dir = path.dirname(this.bridgeFilePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${this.bridgeFilePath}.${process.pid}.tmp`;
      const info = {
        port: this.port,
        token: this.token,
        pid: process.pid,
        startedAt: Date.now(),
      };
      fs.writeFileSync(tmp, JSON.stringify(info, null, 2), 'utf8');
      fs.renameSync(tmp, this.bridgeFilePath);
    } catch (_err) {
      // Ignore bridge file write errors in restricted environments.
    }
  }

  removeBridgeFile() {
    if (!this.bridgeFilePath) return;
    try {
      if (!fs.existsSync(this.bridgeFilePath)) return;
      const existing = JSON.parse(fs.readFileSync(this.bridgeFilePath, 'utf8'));
      if (existing && existing.pid === process.pid) {
        fs.unlinkSync(this.bridgeFilePath);
      }
    } catch (_err) {
      // Ignore cleanup errors.
    }
  }

  start() {
    return new Promise((resolve, reject) => {
      if (this.server) {
        resolve({ port: this.port, token: this.token, bridgeFilePath: this.bridgeFilePath });
        return;
      }
      const server = http.createServer((req, res) => {
        void this.handleRequest(req, res).catch(() => {
          if (!res.headersSent) {
            sendJson(res, 500, { ok: false, error: 'internal-error' }, '*');
          }
        });
      });
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        this.server = server;
        this.port = addr && typeof addr === 'object' ? addr.port : null;
        this.writeBridgeFile();
        this.heartbeatTimer = setInterval(() => {
          for (const res of Array.from(this.clients)) {
            if (res.writableEnded || res.destroyed) {
              this.clients.delete(res);
              continue;
            }
            try {
              res.write(': ping\n\n');
            } catch (_err) {
              this.clients.delete(res);
            }
          }
        }, 15000);
        if (typeof this.heartbeatTimer.unref === 'function') {
          this.heartbeatTimer.unref();
        }
        resolve({ port: this.port, token: this.token, bridgeFilePath: this.bridgeFilePath });
      });
    });
  }

  stop() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const res of Array.from(this.clients)) {
      try {
        res.end();
      } catch (_err) {
        // Ignore close errors.
      }
    }
    this.clients.clear();
    this.removeBridgeFile();
    if (!this.server) return Promise.resolve();
    const srv = this.server;
    this.server = null;
    this.port = null;
    return new Promise((resolve) => {
      srv.close(() => resolve());
    });
  }
}

module.exports = {
  DEFAULT_BRIDGE_FILE,
  HostHttpBridge,
};
