'use strict';

function defaultPidAliveProbe(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err && err.code === 'EPERM') {
      return true;
    }
    return false;
  }
}

// Ensures the independent pet process/window never lingers as an orphan
// when the host exits normally, drops IPC, or terminates abruptly.
class HostLifecycleGuard {
  constructor(options = {}) {
    this.hostPid = Number.isInteger(options.hostPid) ? options.hostPid : null;
    this.pollIntervalMs = options.pollIntervalMs || 500;
    this.isPidAlive =
      typeof options.isPidAlive === 'function' ? options.isPidAlive : defaultPidAliveProbe;
    this.onReclaim = typeof options.onReclaim === 'function' ? options.onReclaim : () => {};
    this.timer = null;
    this.reclaimed = false;
    this.reclaimReason = null;
  }

  start() {
    if (this.reclaimed || this.timer || this.hostPid === null) {
      return;
    }
    this.timer = setInterval(() => {
      this.checkHostPid();
    }, this.pollIntervalMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  checkHostPid() {
    if (this.reclaimed || this.hostPid === null) {
      return false;
    }
    if (!this.isPidAlive(this.hostPid)) {
      return this.triggerReclaim('host-pid-exit');
    }
    return false;
  }

  attachIpcClient(client) {
    if (!client || typeof client.on !== 'function') {
      return;
    }
    client.on('host-shutdown', (reason) => {
      this.triggerReclaim(reason || 'host-shutdown');
    });
    client.on('host-disconnect', (reason) => {
      this.triggerReclaim(reason || 'ipc-disconnect');
    });
  }

  triggerReclaim(reason = 'host-exit') {
    if (this.reclaimed) {
      return false;
    }
    this.reclaimed = true;
    this.reclaimReason = reason;
    this.stop();
    this.onReclaim(reason);
    return true;
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

module.exports = {
  defaultPidAliveProbe,
  HostLifecycleGuard,
};
