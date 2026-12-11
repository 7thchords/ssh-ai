const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');
const dataDir = path.join(root, 'data-ui-test');
const base = () => `http://127.0.0.1:${global.port}`;

process.env.SSH_AI_DATA_DIR = dataDir;
process.env.SSH_AI_WEB_DIST = path.join(root, 'web', 'dist');
process.env.SSH_AI_LOG_LEVEL = 'warn';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(win, selector, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const found = await win.webContents.executeJavaScript(
      `Boolean(document.querySelector(${JSON.stringify(selector)}))`,
    );
    if (found) return true;
    await wait(150);
  }
  return false;
}

async function js(win, code) {
  return win.webContents.executeJavaScript(code);
}

async function seed() {
  const post = async (url, body) => {
    const response = await fetch(`${base()}${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
    return response.json();
  };

  const credential = await post('/api/credentials', {
    name: 'mock-ro',
    username: 'tester',
    authType: 'password',
    secret: 'test',
  });
  const machine = await post('/api/machines', {
    name: 'mock-01',
    host: '127.0.0.1',
    port: 2222,
    credentialRoId: credential.id,
  });
  const provider = await post('/api/providers', {
    name: 'Mock LLM',
    kind: 'custom',
    baseUrl: 'http://127.0.0.1:4010/v1',
    model: 'mock',
    isDefault: true,
    supportsTools: true,
  });
  return { machine, provider };
}

async function main() {
  if (fs.existsSync(dataDir)) fs.rmSync(dataDir, { recursive: true, force: true });

  const serverModule = await import(pathToFileURL(path.join(root, 'server', 'dist', 'index.js')).href);
  const started = await serverModule.startServer({ port: 0 });
  global.port = started.port;
  await seed();

  const win = new BrowserWindow({
    width: 1440,
    height: 920,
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
  await js(win, `document.querySelectorAll('.nav-item')[0].click()`);
  await wait(500);

  // 1. Draft survives module switching.
  await js(
    win,
    `(() => {
      const ta = document.querySelector('.composer-box textarea');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(ta, '跨模块草稿');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    })()`,
  );
  await js(win, `document.querySelectorAll('.nav-item')[1].click()`);
  await wait(500);
  await js(win, `document.querySelectorAll('.nav-item')[0].click()`);
  await wait(500);
  const draft = await js(win, `document.querySelector('.composer-box textarea').value`);
  if (draft !== '跨模块草稿') throw new Error(`draft lost: ${draft}`);

  // 2. Send a message and wait for a completed turn.
  await js(
    win,
    `(() => {
      const ta = document.querySelector('.composer-box textarea');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(ta, '看看这台机器的负载');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    })()`,
  );
  await wait(200);
  await js(win, `document.querySelector('.composer-box .btn.primary').click()`);
  if (!(await waitFor(win, '.msg.assistant .turn-check:not(:disabled)', 20000))) {
    throw new Error('turn checkbox did not appear');
  }

  // Context also survives module switching.
  const beforeSwitch = await js(win, `document.querySelectorAll('.msg.user').length + ':' + document.querySelectorAll('.msg.assistant').length`);
  await js(win, `document.querySelectorAll('.nav-item')[1].click()`);
  await wait(500);
  await js(win, `document.querySelectorAll('.nav-item')[0].click()`);
  await wait(500);
  const afterSwitch = await js(win, `document.querySelectorAll('.msg.user').length + ':' + document.querySelectorAll('.msg.assistant').length`);
  if (beforeSwitch !== afterSwitch) throw new Error(`context lost: ${beforeSwitch} -> ${afterSwitch}`);

  // 3. Select the turn and summarize.
  await js(win, `document.querySelector('.msg.assistant .turn-check').click()`);
  const checkState = await js(
    win,
    `(() => {
      const el = document.querySelector('.msg.assistant .turn-check');
      const style = getComputedStyle(el);
      return { checked: el.checked, background: style.backgroundImage };
    })()`,
  );
  if (!checkState.checked || !String(checkState.background).includes('svg')) {
    throw new Error(`checkbox not visibly checked: ${JSON.stringify(checkState)}`);
  }
  if (!(await waitFor(win, '.selection-bar', 3000))) throw new Error('selection bar missing');
  await wait(400);
  fs.writeFileSync(path.join(dataDir, 'ui-1a-selected.png'), (await win.webContents.capturePage()).toPNG());
  await js(win, `document.querySelector('.selection-bar .btn.primary').click()`);
  if (!(await waitFor(win, '.banner.ok', 15000))) {
    const text = await js(win, `document.body.innerText`);
    throw new Error(`summary failed: ${text.slice(0, 1000)}`);
  }
  fs.writeFileSync(path.join(dataDir, 'ui-1-chat.png'), (await win.webContents.capturePage()).toPNG());

  // 4. Issues list.
  await js(win, `document.querySelectorAll('.nav-item')[4].click()`);
  if (!(await waitFor(win, '.issues-table', 8000))) throw new Error('issues table missing');
  fs.writeFileSync(path.join(dataDir, 'ui-2-issues.png'), (await win.webContents.capturePage()).toPNG());

  // 5. Details -> records -> back.
  await js(win, `document.querySelector('.issues-table tbody tr .col-action .btn').click()`);
  if (!(await waitFor(win, '.records-page .turn-card', 8000))) throw new Error('focus record missing');
  fs.writeFileSync(path.join(dataDir, 'ui-3-record-detail.png'), (await win.webContents.capturePage()).toPNG());
  await js(win, `document.querySelector('.page-head-actions .btn').click()`);
  if (!(await waitFor(win, '.issues-table', 8000))) throw new Error('back to issues failed');

  // 6. Records module.
  await js(win, `document.querySelectorAll('.nav-item')[5].click()`);
  if (!(await waitFor(win, '.records-layout .turn-card', 8000))) throw new Error('records page missing');
  fs.writeFileSync(path.join(dataDir, 'ui-4-records.png'), (await win.webContents.capturePage()).toPNG());

  // 7. History loading.
  await js(win, `document.querySelectorAll('.nav-item')[0].click()`);
  await wait(400);
  await js(win, `document.querySelector('.history-bar .btn').click()`);
  await wait(1500);
  const userCount = await js(win, `document.querySelectorAll('.msg.user').length`);
  if (userCount !== 1) throw new Error(`history duplicated current turn: users=${userCount}`);

  // 8. Selecting an already summarized turn must show the duplicate modal.
  await js(win, `document.querySelector('.msg.assistant .turn-check').click()`);
  await wait(300);
  await js(win, `document.querySelector('.selection-bar .btn.primary').click()`);
  if (!(await waitFor(win, '.already-list', 8000))) throw new Error('duplicate modal missing');
  const duplicateText = await js(win, `document.body.innerText`);
  if (!duplicateText.includes('所选对话已有汇总')) throw new Error('duplicate message missing');
  fs.writeFileSync(path.join(dataDir, 'ui-6-duplicate.png'), (await win.webContents.capturePage()).toPNG());
  await js(win, `document.querySelector('.modal-foot .btn').click()`);

  // 9. Delete the summary, then it must be possible to re-summarize the same turn.
  await js(win, `document.querySelectorAll('.nav-item')[4].click()`);
  if (!(await waitFor(win, '.issues-table', 8000))) throw new Error('issues table missing before delete');
  await js(win, `document.querySelector('.issues-table tbody tr .col-action .btn.ghost').click()`);
  if (!(await waitFor(win, '.modal-foot .btn.danger', 3000))) throw new Error('delete modal missing');
  await js(win, `document.querySelector('.modal-foot .btn.danger').click()`);
  if (!(await waitFor(win, '.empty-card', 8000))) throw new Error('issue delete failed');

  // 10. Reload = app restart: current chat must be empty, history still loadable.
  await win.webContents.reload();
  await waitFor(win, '.composer-box');
  await wait(500);
  const afterRestart = await js(win, `document.querySelectorAll('.msg.user').length`);
  if (afterRestart !== 0) throw new Error(`chat not reset after restart: ${afterRestart}`);
  await js(win, `document.querySelector('.history-bar .btn').click()`);
  await wait(1500);
  const historyAfterRestart = await js(win, `document.querySelectorAll('.msg.user').length`);
  if (historyAfterRestart < 1) throw new Error('history not loadable after restart');
  fs.writeFileSync(path.join(dataDir, 'ui-7-restart-history.png'), (await win.webContents.capturePage()).toPNG());

  const archiveRoot = path.join(dataDir, 'archive');
  const folders = fs.readdirSync(archiveRoot);
  if (folders.length !== 1) throw new Error('archive folder missing');
  const files = fs.readdirSync(path.join(archiveRoot, folders[0])).filter((name) => name.endsWith('.json'));
  if (files.length < 2) throw new Error('archive day file missing');

  console.log('UI OK: draft, context, chat, selection, summary, issues, detail/back, records, history, duplicate, delete, restart, archive');
  await started.close();
  app.quit();
}

app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(main).catch((error) => {
  console.error(error);
  app.exit(1);
});
