const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');
process.env.SSH_AI_DATA_DIR = path.join(root, 'data-test');
process.env.SSH_AI_WEB_DIST = path.join(root, 'web', 'dist');
process.env.SSH_AI_LOG_LEVEL = 'warn';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function post(base, url, body) {
  const response = await fetch(base + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
  return response.json();
}

async function waitFor(win, selector, timeoutMs = 25000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const found = await win.webContents.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    if (found) return true;
    await wait(200);
  }
  throw new Error(`timeout waiting for ${selector}`);
}

async function main() {
  const serverModule = await import(pathToFileURL(path.join(root, 'server', 'dist', 'index.js')).href);
  const started = await serverModule.startServer({ port: 0 });
  const base = `http://127.0.0.1:${started.port}`;

  const machines = await (await fetch(`${base}/api/machines`)).json();
  if (machines.length === 0) {
    const credential = await post(base, '/api/credentials', {
      username: 'tester',
      authType: 'password',
      secret: 'test',
    });
    await post(base, '/api/machines', {
      name: 'mock-01',
      host: '127.0.0.1',
      port: 2222,
      credentialRoId: credential.id,
      credentialRwId: credential.id,
    });
    await post(base, '/api/providers', {
      name: 'Mock LLM',
      kind: 'custom',
      baseUrl: 'http://127.0.0.1:4010/v1',
      model: 'mock',
      temperature: 0.2,
      supportsTools: true,
      isDefault: true,
    });
  }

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

  await win.loadURL(base);
  await waitFor(win, '.composer-box');
  await wait(1500);

  await win.webContents.executeJavaScript(`
    (() => {
      const ta = document.querySelector('.composer-box textarea');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(ta, '看看这台机器的负载');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()
  `);
  await wait(300);
  await win.webContents.executeJavaScript(`document.querySelector('.composer-side .btn.primary').click()`);

  await waitFor(win, '.thinking');
  await waitFor(win, '.messages > .msg.assistant');
  await wait(3500);

  const collapsed = await win.webContents.executeJavaScript(`!document.querySelector('.thinking-body')`);
  console.log('thinking collapsed by default:', collapsed);
  fs.writeFileSync(path.join(root, 'data-test', 'thinking-collapsed.png'), (await win.webContents.capturePage()).toPNG());

  await win.webContents.executeJavaScript(`document.querySelector('.thinking-head').click()`);
  await wait(900);
  fs.writeFileSync(path.join(root, 'data-test', 'thinking-expanded.png'), (await win.webContents.capturePage()).toPNG());

  await win.webContents.executeJavaScript(`document.querySelector('.thinking-body .tool-card .tool-head').click()`);
  await wait(700);
  fs.writeFileSync(path.join(root, 'data-test', 'thinking-tool-expanded.png'), (await win.webContents.capturePage()).toPNG());

  await started.close();
  app.quit();
}

app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(main).catch((error) => {
  console.error(error);
  app.exit(1);
});
