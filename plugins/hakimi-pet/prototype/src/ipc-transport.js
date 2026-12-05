'use strict';

const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { MESSAGE_TYPES } = require('./protocol');

const MAX_LINE_BYTES = 64 * 1024;

function generateSessionToken() {
  return crypto.randomBytes(16).toString('hex');
}

function buildLocalIpcPath(sessionId = null, platform = process.platform) {
  const rawId = sessionId || `${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const safeId = String(rawId).replace(/[^a-zA-Z0-9_-]/g, '');
  if (platform === 'win32') {
    return `\\\\.\\pipe\\hakimi-pet-proto-${safeId}`;
  }
  return path.join(os.tmpdir(), `hakimi-pet-proto-${safeId}.sock`);
}

function isLocalIpcPath(targetPath, platform = process.platform) {
  if (typeof targetPath !== 'string' || targetPath.length === 0) {
    return false;
  }
  if (platform === 'win32') {
    return targetPath.startsWith('\\\\.\\pipe\\');
  }
  return path.isAbsolute(targetPath) && !targetPath.includes(':');
}

function attachNdjsonReader(socket, onMessage, onError) {
  let buffer = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => {
    buffer += chunk;
    if (Buffer.byteLength(buffer, 'utf8') > MAX_LINE_BYTES * 2) {
      onError(new Error('ipc-buffer-overflow'));
      socket.destroy();
      return;
    }
    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      if (line.length > 0) {
        if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) {
          onError(new Error('ipc-line-too-large'));
        } else {
          try {
            const parsed = JSON.parse(line);
            onMessage(parsed);
          } catch (err) {
            onError(new Error(`ipc-invalid-json:${err.message}`));
          }
        }
      }
      newlineIndex = buffer.indexOf('\n');
    }
  });
}

function writeNdjson(socket, payload) {
  if (!socket || socket.destroyed || !socket.writable) {
    return false;
  }
  socket.write(`${JSON.stringify(payload)}\n`, 'utf8');
  return true;
}

class LocalIpcServer extends EventEmitter {
  constructor(options = {}) {
    super();
    this.ipcPath = options.ipcPath || buildLocalIpcPath(options.sessionId);
    if (!isLocalIpcPath(this.ipcPath)) {
      throw new Error(`refusing non-local ipcPath: ${this.ipcPath}`);
    }
    this.sessionToken = options.sessionToken || generateSessionToken();
    this.hostPid = options.hostPid || process.pid;
    this.getInitialSync = typeof options.getInitialSync === 'function' ? options.getInitialSync : null;
    this.server = null;
    this.activeSocket = null;
    this.closed = false;
  }

  start() {
    return new Promise((resolve, reject) => {
      if (process.platform !== 'win32' && fs.existsSync(this.ipcPath)) {
        try {
          fs.unlinkSync(this.ipcPath);
        } catch (_err) {
          // Ignore cleanup errors for stale unix sockets.
        }
      }

      const server = net.createServer((socket) => {
        this.handleConnection(socket);
      });

      const onStartupError = (err) => {
        server.close();
        reject(err);
      };

      server.once('error', onStartupError);
      server.listen(this.ipcPath, () => {
        server.removeListener('error', onStartupError);
        server.on('error', (err) => this.emit('error', err));
        this.server = server;
        resolve({
          ipcPath: this.ipcPath,
          sessionToken: this.sessionToken,
          hostPid: this.hostPid,
        });
      });
    });
  }

  handleConnection(socket) {
    let authenticated = false;

    attachNdjsonReader(
      socket,
      (msg) => {
        if (!authenticated) {
          if (
            !msg ||
            msg.type !== MESSAGE_TYPES.HANDSHAKE_HELLO ||
            msg.sessionToken !== this.sessionToken
          ) {
            this.emit('auth-rejected', { reason: 'invalid-session-token' });
            socket.end();
            return;
          }
          authenticated = true;
          // Enforce single active pet client connection.
          if (this.activeSocket && this.activeSocket !== socket && !this.activeSocket.destroyed) {
            this.activeSocket.end();
          }
          this.activeSocket = socket;
          const initial = this.getInitialSync ? this.getInitialSync() : null;
          writeNdjson(socket, {
            type: MESSAGE_TYPES.HANDSHAKE_ACK,
            ok: true,
            hostPid: this.hostPid,
            initial,
            ts: Date.now(),
          });
          this.emit('client-connected', { petPid: msg.petPid || null });
          return;
        }
        this.emit('message', msg);
      },
      (err) => {
        this.emit('protocol-error', err);
      }
    );

    socket.on('close', () => {
      if (this.activeSocket === socket) {
        this.activeSocket = null;
        this.emit('client-disconnected');
      }
    });

    socket.on('error', (err) => {
      this.emit('socket-error', err);
    });
  }

  send(payload) {
    return writeNdjson(this.activeSocket, payload);
  }

  shutdown(reason = 'host-shutdown') {
    if (this.closed) {
      return Promise.resolve();
    }
    this.closed = true;
    return new Promise((resolve) => {
      if (this.activeSocket && !this.activeSocket.destroyed) {
        writeNdjson(this.activeSocket, {
          type: MESSAGE_TYPES.HOST_SHUTDOWN,
          reason,
          ts: Date.now(),
        });
        this.activeSocket.end();
        this.activeSocket = null;
      }
      if (!this.server) {
        resolve();
        return;
      }
      this.server.close(() => {
        if (process.platform !== 'win32' && fs.existsSync(this.ipcPath)) {
          try {
            fs.unlinkSync(this.ipcPath);
          } catch (_err) {
            // Ignore cleanup failure.
          }
        }
        this.server = null;
        resolve();
      });
    });
  }
}

class LocalIpcClient extends EventEmitter {
  constructor(options = {}) {
    super();
    this.ipcPath = options.ipcPath;
    if (!isLocalIpcPath(this.ipcPath)) {
      throw new Error(`refusing non-local ipcPath: ${this.ipcPath}`);
    }
    this.sessionToken = options.sessionToken || '';
    this.petPid = options.petPid || process.pid;
    this.socket = null;
    this.handshakeComplete = false;
    this.closedBySelf = false;
    this.shutdownNotified = false;
  }

  connect(timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.close();
          reject(new Error('ipc-handshake-timeout'));
        }
      }, timeoutMs);

      const finishReject = (err) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(err);
        }
      };

      const finishResolve = (ack) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve(ack);
        }
      };

      const socket = net.createConnection(this.ipcPath);
      this.socket = socket;

      socket.once('connect', () => {
        writeNdjson(socket, {
          type: MESSAGE_TYPES.HANDSHAKE_HELLO,
          sessionToken: this.sessionToken,
          petPid: this.petPid,
          ts: Date.now(),
        });
      });

      attachNdjsonReader(
        socket,
        (msg) => {
          if (!this.handshakeComplete) {
            if (msg && msg.type === MESSAGE_TYPES.HANDSHAKE_ACK && msg.ok === true) {
              this.handshakeComplete = true;
              this.emit('ready', msg);
              finishResolve(msg);
              return;
            }
            finishReject(new Error('ipc-handshake-rejected'));
            return;
          }
          if (msg && msg.type === MESSAGE_TYPES.HOST_SHUTDOWN) {
            this.shutdownNotified = true;
            this.emit('host-shutdown', msg.reason || 'host-shutdown');
            return;
          }
          this.emit('message', msg);
        },
        (err) => {
          this.emit('protocol-error', err);
        }
      );

      socket.on('error', (err) => {
        if (!settled) {
          finishReject(err);
        } else {
          this.emit('error', err);
        }
      });

      socket.on('close', () => {
        if (!settled) {
          finishReject(new Error('ipc-closed-before-ack'));
          return;
        }
        if (!this.closedBySelf && !this.shutdownNotified) {
          this.emit('host-disconnect', 'ipc-disconnect');
        }
      });
    });
  }

  send(payload) {
    if (!this.handshakeComplete) {
      return false;
    }
    return writeNdjson(this.socket, payload);
  }

  close() {
    this.closedBySelf = true;
    if (this.socket && !this.socket.destroyed) {
      this.socket.end();
      this.socket.destroy();
    }
    this.socket = null;
  }
}

module.exports = {
  MAX_LINE_BYTES,
  generateSessionToken,
  buildLocalIpcPath,
  isLocalIpcPath,
  LocalIpcServer,
  LocalIpcClient,
};
