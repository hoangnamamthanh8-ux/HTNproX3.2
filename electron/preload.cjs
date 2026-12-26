const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('htnproxDesktop', {
  isDesktop: true,
  platform: process.platform,
  arch: process.arch,
  sendOsc: (ip, port, bytes) => ipcRenderer.invoke('osc:send', { ip, port, bytes }),
  openWinSoundSettings: () => ipcRenderer.invoke('win:openSoundSettings'),
  openMacAudioMidiSetup: () => ipcRenderer.invoke('mac:openAudioMidiSetup'),
  saveFile: (payload) => ipcRenderer.invoke('dialog:saveFile', payload),
  requestMicPermission: () => ipcRenderer.invoke('app:requestMicPermission'),
  getSystemInfo: () => ipcRenderer.invoke('app:getSystemInfo'),
  onOscRx: (cb) => {
    const handler = (_event, data) => cb(data);
    ipcRenderer.on('osc:rx', handler);
    return () => ipcRenderer.removeListener('osc:rx', handler);
  },
});
