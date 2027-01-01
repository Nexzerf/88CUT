const { app, BrowserWindow, Menu, Tray, dialog, nativeImage, shell } = require('electron');
const { execFileSync, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

let mainWindow = null;
let splashWindow = null;
let tray = null;
let controlServer = null;
let isQuitting = false;
let webChild = null;
let workerChild = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function getRuntimeRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'app-runtime');
  }
  return path.join(__dirname, 'resources');
}

function getStorageRoot() {
  const custom = process.env.STORAGE_ROOT;
  if (custom) return path.resolve(custom);
  return path.join(app.getPath('documents'), '88CUT');
}

function getLogFilePath(storageRoot) {
  const logDir = path.join(storageRoot, 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  return path.join(logDir, 'desktop.log');
}

function appendLog(logPath, line) {
  try {
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${line}\n`, 'utf8');
  } catch {
    // ignore logging failure
  }
}

function findAvailablePort(preferredPort) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.on('error', () => {
      const fallback = net.createServer();
      fallback.unref();
      fallback.listen(0, '127.0.0.1', () => {
        const addr = fallback.address();
        const port = typeof addr === 'object' && addr ? addr.port : preferredPort + 10;
        fallback.close(() => resolve(port));
      });
    });
    server.listen(preferredPort, '127.0.0.1', () => {
      server.close(() => resolve(preferredPort));
    });
  });
}

function waitForHttpReady(url, timeoutMs = 45000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (Date.now() - start > timeoutMs) {
        return reject(new Error(`Timed out waiting for ${url}`));
      }
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else {
          setTimeout(poll, 350);
        }
      });
      req.on('error', () => setTimeout(poll, 350));
      req.setTimeout(2000, () => {
        req.destroy();
        setTimeout(poll, 350);
      });
    };
    poll();
  });
}

function killProcessTree(child) {
  if (!child || !child.pid || child.killed) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
}

function spawnManaged(name, cmd, args, options, logPath) {
  appendLog(logPath, `Starting ${name}: ${cmd} ${args.join(' ')}`);
  const child = spawn(cmd, args, {
    ...options,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (d) => appendLog(logPath, `[${name}] ${d.toString().trimEnd()}`));
  child.stderr?.on('data', (d) => appendLog(logPath, `[${name}:err] ${d.toString().trimEnd()}`));
  child.on('exit', (code) => appendLog(logPath, `[${name}] exited with code ${code}`));
  return child;
}

function buildSharedEnv(storageRoot, webPort, workerPort, controlUrl, controlToken) {
  const runtimeRoot = getRuntimeRoot();
  const runtimeBinDir = path.join(runtimeRoot, 'runtime');
  const pathSep = process.platform === 'win32' ? ';' : ':';
  const mergedPath = fs.existsSync(runtimeBinDir)
    ? `${runtimeBinDir}${pathSep}${process.env.PATH || ''}`
    : process.env.PATH || '';

  return {
    ...process.env,
    PATH: mergedPath,
    PORT: String(webPort),
    HOSTNAME: '127.0.0.1',
    NODE_ENV: 'production',
    STORAGE_ROOT: storageRoot,
    AI_WORKER_HOST: '127.0.0.1',
    AI_WORKER_PORT: String(workerPort),
    AI_WORKER_URL: `http://127.0.0.1:${workerPort}`,
    DESKTOP_CONTROL_URL: controlUrl,
    DESKTOP_CONTROL_TOKEN: controlToken,
  };
}

function startAiWorker(storageRoot, workerPort, sharedEnv, logPath) {
  if (workerChild) {
    killProcessTree(workerChild);
    workerChild = null;
  }

  const runtimeRoot = getRuntimeRoot();
  const customVenvPy =
    process.platform === 'win32'
      ? path.join(storageRoot, 'ai-worker-venv', 'Scripts', 'python.exe')
      : path.join(storageRoot, 'ai-worker-venv', 'bin', 'python');
  const bundledWorkerExe = path.join(
    runtimeRoot,
    'ai-worker-bin',
    process.platform === 'win32' ? '88cut-ai-worker.exe' : '88cut-ai-worker',
  );
  const workerSourceDir = path.join(runtimeRoot, 'ai-worker');

  if (fs.existsSync(customVenvPy) && fs.existsSync(workerSourceDir)) {
    workerChild = spawnManaged(
      'ai-worker',
      customVenvPy,
      ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(workerPort)],
      { cwd: workerSourceDir, env: sharedEnv },
      logPath,
    );
  } else if (fs.existsSync(bundledWorkerExe)) {
    workerChild = spawnManaged(
      'ai-worker',
      bundledWorkerExe,
      [],
      { cwd: path.dirname(bundledWorkerExe), env: sharedEnv },
      logPath,
    );
  } else if (fs.existsSync(workerSourceDir)) {
    const sysPy = process.platform === 'win32' ? 'python' : 'python3';
    workerChild = spawnManaged(
      'ai-worker',
      sysPy,
      ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(workerPort)],
      { cwd: workerSourceDir, env: sharedEnv },
      logPath,
    );
  } else {
    appendLog(logPath, 'AI worker bundle not found; running Studio in standalone mode.');
  }
}

function startWebServer(sharedEnv, logPath) {
  const runtimeRoot = getRuntimeRoot();
  const runtimeBinDir = path.join(runtimeRoot, 'runtime');
  const manifestPath = path.join(runtimeRoot, 'manifest.json');
  let serverRelDir = '.';
  if (fs.existsSync(manifestPath)) {
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (m.serverRelDir) serverRelDir = m.serverRelDir;
    } catch {
      // default '.'
    }
  }

  const webServerDir = path.join(runtimeRoot, 'web', serverRelDir);
  const serverJs = path.join(webServerDir, 'server.js');
  if (!fs.existsSync(serverJs)) {
    throw new Error(`Bundled Next.js server.js not found at ${serverJs}`);
  }

  const bundledNode = path.join(
    runtimeBinDir,
    process.platform === 'win32' ? 'node.exe' : 'node',
  );
  const nodeBin = fs.existsSync(bundledNode) ? bundledNode : 'node';

  webChild = spawnManaged('web', nodeBin, [serverJs], { cwd: webServerDir, env: sharedEnv }, logPath);
}

function startControlServer(controlToken, onRestartWorker) {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      if (req.method === 'POST' && req.url === '/restart-worker') {
        const token = req.headers['x-control-token'];
        if (token !== controlToken) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
          return;
        }
        try {
          await onRestartWorker();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }),
          );
        }
        return;
      }
      res.writeHead(404);
      res.end();
    });
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      controlServer = srv;
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

function createSplash() {
  splashWindow = new BrowserWindow({
    width: 380,
    height: 220,
    frame: false,
    resizable: false,
    center: true,
    backgroundColor: '#0D0D0F',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  void splashWindow.loadFile(path.join(__dirname, 'splash.html'));
}

function createTray(storageRoot) {
  const iconPath = path.join(__dirname, 'build', 'icon.png');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('88CUT — Personal AI Auto-Editor & Watch Folder');

  const menu = Menu.buildFromTemplate([
    {
      label: 'Open 88CUT Studio',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Open Watch Folder (Inbox)',
      click: () => void shell.openPath(path.join(storageRoot, 'inbox')),
    },
    {
      label: 'Open Renders Folder',
      click: () => void shell.openPath(path.join(storageRoot, 'renders')),
    },
    { type: 'separator' },
    {
      label: 'Quit 88CUT',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createMainWindow(studioUrl) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 700,
    show: false,
    title: '88CUT Studio',
    backgroundColor: '#0D0D0F',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
      splashWindow = null;
    }
    mainWindow?.show();
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting && tray) {
      e.preventDefault();
      mainWindow?.hide();
    }
  });

  void mainWindow.loadURL(studioUrl);
}

app.whenReady().then(async () => {
  const storageRoot = getStorageRoot();
  fs.mkdirSync(path.join(storageRoot, 'inbox', 'camt-cmu'), { recursive: true });
  fs.mkdirSync(path.join(storageRoot, 'inbox', '88cut-viral-clean'), { recursive: true });
  fs.mkdirSync(path.join(storageRoot, 'renders'), { recursive: true });
  const logPath = getLogFilePath(storageRoot);

  createSplash();

  try {
    const webPort = await findAvailablePort(3000);
    const workerPort = await findAvailablePort(8001);
    const controlToken = crypto.randomBytes(16).toString('hex');

    let sharedEnv = null;
    const controlUrl = await startControlServer(controlToken, async () => {
      if (!sharedEnv) throw new Error('Desktop environment not initialized');
      appendLog(logPath, 'Hot-swapping AI Worker via desktop control endpoint...');
      startAiWorker(storageRoot, workerPort, sharedEnv, logPath);
      await waitForHttpReady(`http://127.0.0.1:${workerPort}/health`, 35000);
    });

    sharedEnv = buildSharedEnv(storageRoot, webPort, workerPort, controlUrl, controlToken);
    startAiWorker(storageRoot, workerPort, sharedEnv, logPath);
    startWebServer(sharedEnv, logPath);

    const studioUrl = `http://127.0.0.1:${webPort}`;
    await waitForHttpReady(`${studioUrl}/api/system/health`, 60000);

    createTray(storageRoot);
    createMainWindow(studioUrl);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    appendLog(logPath, `Startup failed: ${message}`);
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
    dialog.showErrorBox(
      '88CUT Failed to Start',
      `${message}\n\nCheck logs at:\n${logPath}`,
    );
    isQuitting = true;
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  if (controlServer) {
    try {
      controlServer.close();
    } catch {
      // ignore
    }
  }
  killProcessTree(workerChild);
  killProcessTree(webChild);
});

app.on('window-all-closed', () => {
  if (isQuitting) {
    app.quit();
  }
});
