const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');
process.env.SSH_AI_DATA_DIR = process.env.SSH_AI_DATA_DIR || path.join(root, 'data-test');
process.env.SSH_AI_WEB_DIST = path.join(root, 'web', 'dist');
process.env.SSH_AI_LOG_LEVEL = 'warn';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(win, selector, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const found = await win.webContents.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    if (found) return true;
    await wait(200);
  }
  return false;
}

async function setComposer(win, text) {
  await win.webContents.executeJavaScript(`
    (() => {
      const ta = document.querySelector('.composer-box textarea');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(ta, ${JSON.stringify(text)});
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()
  `);
  await wait(250);
}

async function click(win, selector) {
  return win.webContents.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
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
  await wait(1500);

  // 1. read-only run
  await setComposer(win, '看看这台机器的负载');
  await click(win, '.composer-side .btn.primary');
  await waitFor(win, '.modal', 5000);
  await wait(300);
  await click(win, '.modal-foot .btn.primary');
  await waitFor(win, '.msg.assistant', 15000);
  await waitFor(win, '.tool-card', 15000);
  await wait(2500);
  fs.writeFileSync(path.join(root, 'data-test', 'shot-chat-run.png'), (await win.webContents.capturePage()).toPNG());

  // 2. read-write run with approval (fresh conversation for a clean shot)
  await click(win, '.chat-head-right .btn.ghost.small');
  await wait(600);
  await click(win, '.segmented button:nth-child(2)');
  await wait(300);
  await setComposer(win, '帮我写文件到 /tmp/mock-test');
  await click(win, '.composer-side .btn.primary');
  await waitFor(win, '.modal', 5000);
  await wait(300);
  await click(win, '.modal-foot .btn.primary');
  await waitFor(win, '.approval-card, .tool-approval', 15000);
  await wait(500);
  await win.webContents.executeJavaScript(`document.querySelector('.tool-approval')?.scrollIntoView({ block: 'center' })`);
  await wait(1200);
  fs.writeFileSync(path.join(root, 'data-test', 'shot-chat-approval.png'), (await win.webContents.capturePage()).toPNG());
  await click(win, '.tool-approval .btn.primary');
  await wait(3000);
  fs.writeFileSync(path.join(root, 'data-test', 'shot-chat-rw.png'), (await win.webContents.capturePage()).toPNG());

  await started.close();
  app.quit();
}

app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(main).catch((error) => {
  console.error(error);
  app.exit(1);
});
