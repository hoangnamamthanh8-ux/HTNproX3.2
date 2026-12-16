const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('htnproxDesktop', {
  isDesktop: true,
  platform: process.platform,
  sendOsc: (ip, port, bytes) => ipcRenderer.invoke('osc:send', { ip, port, bytes }),
  onOscRx: (cb) => {
    const handler = (_event, data) => cb(data);
    ipcRenderer.on('osc:rx', handler);
    return () => ipcRenderer.removeListener('osc:rx', handler);
  },
});
