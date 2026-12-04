'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hakimiHostBridge', {
  getSnapshot() {
    return ipcRenderer.invoke('host:get-snapshot');
  },
  sendDockRect(dockRect) {
    ipcRenderer.send('host:dock-rect', dockRect);
  },
  sendSync(payload) {
    ipcRenderer.send('host:sync', payload);
  },
  sendQuotaSample(sampleKind) {
    ipcRenderer.send('host:quota-sample', sampleKind);
  },
  executeAction(actionId) {
    return ipcRenderer.invoke('host:execute-action', actionId);
  },
  press(pointer, gestureId) {
    ipcRenderer.send('host:press', { pointer, gestureId });
  },
  release(pointer, gestureId) {
    ipcRenderer.send('host:release', { pointer, gestureId });
  },
  cancel(reason) {
    ipcRenderer.send('host:cancel', reason || 'host-cancel');
  },
  shutdownDemo() {
    ipcRenderer.send('host:shutdown-demo');
  },
  onPetEvent(callback) {
    const handler = (_event, msg) => callback(msg);
    ipcRenderer.on('host:pet-event', handler);
    return () => ipcRenderer.removeListener('host:pet-event', handler);
  },
  onIpcLog(callback) {
    const handler = (_event, entry) => callback(entry);
    ipcRenderer.on('host:ipc-log', handler);
    return () => ipcRenderer.removeListener('host:ipc-log', handler);
  },
  onCommandReceived(callback) {
    const handler = (_event, entry) => callback(entry);
    ipcRenderer.on('host:command-received', handler);
    return () => ipcRenderer.removeListener('host:command-received', handler);
  },
  onBoundsChanged(callback) {
    const handler = (_event, bounds) => callback(bounds);
    ipcRenderer.on('host:bounds-changed', handler);
    return () => ipcRenderer.removeListener('host:bounds-changed', handler);
  },
});
