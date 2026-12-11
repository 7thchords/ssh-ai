const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');
process.env.SSH_AI_DATA_DIR = process.env.SSH_AI_DATA_DIR || path.join(root, 'data-test');
process.env.SSH_AI_WEB_DIST = path.join(root, 'web', 'dist');
process.env.SSH_AI_LOG_LEVEL = 'warn';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(win, selector, timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const found = await win.webContents.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    if (found) return true;
    await wait(150);
  }
  return false;
}

async function main() {
  const serverModule = await import(pathToFileURL(path.join(root, 'server', 'dist', 'index.js')).href);
  const started = await serverModule.startServer({ port: 0 });

  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    show: false,
    backgroundColor: '#0a0c10',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  await win.loadURL(`http://127.0.0.1:${started.port}`);
  await waitFor(win, '.composer-box');
  await wait(2500);
  fs.writeFileSync(path.join(root, 'data-test', 'shot-chat.png'), (await win.webContents.capturePage()).toPNG());

  await win.webContents.executeJavaScript(`document.querySelectorAll('.nav-item')[1].click()`);
  await waitFor(win, '.table-card, .empty-state');
  await wait(1500);
  fs.writeFileSync(path.join(root, 'data-test', 'shot-machines.png'), (await win.webContents.capturePage()).toPNG());

  await win.webContents.executeJavaScript(`document.querySelectorAll('.nav-item')[3].click()`);
  await waitFor(win, '.provider-card, .info-card');
  await wait(1500);
  fs.writeFileSync(path.join(root, 'data-test', 'shot-settings.png'), (await win.webContents.capturePage()).toPNG());

  await started.close();
  app.quit();
}

app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(main).catch((error) => {
  console.error(error);
  app.exit(1);
});
