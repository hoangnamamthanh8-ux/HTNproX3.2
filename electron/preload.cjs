const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('htnproxDesktop', {
  isDesktop: true,
  platform: process.platform,
  sendOsc: (ip, port, bytes) => ipcRenderer.invoke('osc:send', { ip, port, bytes }),
});
