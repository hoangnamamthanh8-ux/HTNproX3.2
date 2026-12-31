const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, systemPreferences } = require('electron');
const dgram = require('dgram');
const fs = require('fs');
const os = require('os');
const { exec } = require('child_process');
const path = require('path');

if (process.platform === 'win32') {
  app.setAppUserModelId('com.htnprox.x32console');
  // Windows 7 (NT 6.1) / 8 (NT 6.2) / 8.1 (NT 6.3) driver compatibility
  if (/^6\.[1-3]\./.test(os.release())) {
    app.commandLine.appendSwitch('disable-gpu-sandbox');
    app.commandLine.appendSwitch('ignore-gpu-blocklist');
  }
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch(
  'enable-features',
  'WebAudioAllowAutoplay,WebAudioBypassOutputBuffering',
);
// Smooth GPU fallback & lower memory pressure on older Windows/macOS machines
if ((os.cpus() || []).length <= 4 || os.totalmem() <= 5 * 1024 * 1024 * 1024) {
  app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');
}

let udpSocket = null;
function getUdpSocket() {
  if (!udpSocket) {
    udpSocket = dgram.createSocket('udp4');
    udpSocket.on('error', () => {});
    udpSocket.on('listening', () => {
      try {
        udpSocket.setBroadcast(true);
      } catch {
        // ignore if broadcast cannot be enabled
      }
    });
    udpSocket.on('message', (msg, rinfo) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('osc:rx', {
          ip: rinfo.address,
          port: rinfo.port,
          bytes: Array.from(msg),
        });
      }
    });
  }
  return udpSocket;
}

let mainWindow = null;

function createAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about', label: 'Về HTNproX X32 Console' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit', label: 'Thoát HTNproX X32' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [isMac ? { role: 'close', label: 'Đóng cửa sổ' } : { role: 'quit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload', label: 'Tải lại' },
        { role: 'forceReload', label: 'Tải lại hoàn toàn' },
        { role: 'toggleDevTools', label: 'Công cụ nhà phát triển' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Toàn màn hình' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [{ type: 'separator' }, { role: 'front' }]
          : [{ role: 'close' }]),
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function ensureMacAudioPermissions() {
  if (process.platform === 'darwin' && systemPreferences && systemPreferences.askForMediaAccess) {
    try {
      const status = systemPreferences.getMediaAccessStatus('microphone');
      if (status !== 'granted') {
        await systemPreferences.askForMediaAccess('microphone');
      }
    } catch {
      // Ignore if running in headless environment
    }
  }

  const allowedPermissions = new Set([
    'media',
    'mediaKeySystem',
    'audioCapture',
    'speaker-selection',
    'midi',
    'midiSysex',
    'usb',
    'hid',
    'clipboard-read',
    'clipboard-sanitized-write',
  ]);

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return allowedPermissions.has(permission);
  });

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowedPermissions.has(permission));
  });
}

function resolveAppIconPath() {
  const preferredName = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'build', preferredName) : '',
    process.resourcesPath ? path.join(process.resourcesPath, 'build', 'icon.png') : '',
    path.join(__dirname, '..', 'build', preferredName),
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(__dirname, '..', 'dist', 'assets', 'aistudio', 'htnpro_logo_text_cutout_45f3f0f1.png'),
    path.join(__dirname, '..', 'public', 'assets', 'aistudio', 'htnpro_logo_text_cutout_45f3f0f1.png'),
  ].filter(Boolean);
  return candidates.find((p) => {
    try {
      return fs.existsSync(p) && fs.statSync(p).size > 0;
    } catch {
      return false;
    }
  });
}

function loadAppIcon() {
  const iconPath = resolveAppIconPath();
  if (!iconPath) return undefined;
  try {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) return img;
  } catch {
    // Fallback to raw path below
  }
  return iconPath;
}

function createWindow() {
  const appIcon = loadAppIcon();
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#070a0f',
    icon: appIcon,
    title: 'HTNproX X32 Vintage Console 32CH',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 12 } : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  if (process.platform === 'darwin' && app.dock && appIcon) {
    try {
      app.dock.setIcon(appIcon);
    } catch {
      // Ignore if Dock icon cannot be set in current session
    }
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    ipcMain.handle('osc:send', (_event, payload) => {
      return new Promise((resolve) => {
        try {
          const { ip, port, bytes } = payload || {};
          if (!ip || !port || !bytes) {
            resolve({ ok: false, error: 'Missing OSC target' });
            return;
          }
          const buf = Buffer.from(bytes);
          getUdpSocket().send(buf, 0, buf.length, Number(port) || 10023, String(ip), (err) => {
            resolve(err ? { ok: false, error: err.message } : { ok: true });
          });
        } catch (err) {
          resolve({ ok: false, error: String(err) });
        }
      });
    });

    ipcMain.handle('win:openSoundSettings', () => {
      return new Promise((resolve) => {
        if (process.platform === 'win32') {
          exec('control mmsys.cpl sounds', (err) => {
            resolve(err ? { ok: false, error: err.message } : { ok: true });
          });
          return;
        }
        if (process.platform === 'darwin') {
          exec('open -a "Audio MIDI Setup"', (err) => {
            resolve(err ? { ok: false, error: err.message } : { ok: true });
          });
          return;
        }
        resolve({ ok: false, error: 'Unsupported platform' });
      });
    });

    ipcMain.handle('mac:openAudioMidiSetup', () => {
      return new Promise((resolve) => {
        if (process.platform !== 'darwin') {
          resolve({ ok: false, error: 'Only available on macOS' });
          return;
        }
        exec('open -a "Audio MIDI Setup"', (err) => {
          resolve(err ? { ok: false, error: err.message } : { ok: true });
        });
      });
    });

    ipcMain.handle('dialog:saveFile', async (_event, payload) => {
      try {
        const { defaultName, contentBase64, textContent, filters } = payload || {};
        if (!defaultName || (!contentBase64 && typeof textContent !== 'string')) {
          return { ok: false, canceled: false, error: 'Missing file data' };
        }
        const safeName = path.basename(String(defaultName));
        const res = await dialog.showSaveDialog(mainWindow || undefined, {
          defaultPath: path.join(app.getPath('documents'), safeName),
          filters: Array.isArray(filters) ? filters : undefined,
        });
        if (res.canceled || !res.filePath) {
          return { ok: false, canceled: true };
        }
        if (contentBase64) {
          await fs.promises.writeFile(res.filePath, Buffer.from(String(contentBase64), 'base64'));
        } else {
          await fs.promises.writeFile(res.filePath, String(textContent), 'utf8');
        }
        return { ok: true, canceled: false, filePath: res.filePath };
      } catch (err) {
        return { ok: false, canceled: false, error: String(err) };
      }
    });

    ipcMain.handle('app:requestMicPermission', async () => {
      if (process.platform === 'darwin' && systemPreferences && systemPreferences.askForMediaAccess) {
        try {
          let status = systemPreferences.getMediaAccessStatus('microphone');
          if (status !== 'granted') {
            const granted = await systemPreferences.askForMediaAccess('microphone');
            status = granted ? 'granted' : systemPreferences.getMediaAccessStatus('microphone');
          }
          return { granted: status === 'granted', status, platform: process.platform };
        } catch (err) {
          return { granted: false, status: 'error', platform: process.platform, error: String(err) };
        }
      }
      // Windows/Linux: Electron session permission handlers auto-approve media/audioCapture
      return { granted: true, status: 'granted', platform: process.platform };
    });

    ipcMain.handle('app:getSystemInfo', () => {
      const cpuCores = Math.max(1, (os.cpus() || []).length);
      const totalMemGb = Math.max(1, Math.round(os.totalmem() / (1024 * 1024 * 1024)));
      return {
        platform: process.platform,
        arch: process.arch,
        release: os.release(),
        electronVersion: process.versions.electron || '',
        cpuCores,
        totalMemGb,
        isLowSpec: cpuCores <= 4 || totalMemGb <= 4,
      };
    });

    createAppMenu();
    await ensureMacAudioPermissions();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('will-quit', () => {
    if (udpSocket) {
      try {
        udpSocket.close();
      } catch {
        // ignore close error
      }
      udpSocket = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
