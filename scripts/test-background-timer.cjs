const { app, BrowserWindow } = require('electron');

app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 800,
    height: 600,
    show: true,
    webPreferences: { backgroundThrottling: false },
  });

  await win.loadURL(
    'data:text/html,<html><body><script>window.ticks=0;setInterval(()=>{window.ticks++},30)</script></body></html>',
  );
  await wait(800);

  const before = await win.webContents.executeJavaScript('window.ticks');
  win.minimize();
  await wait(3000);
  const during = await win.webContents.executeJavaScript('window.ticks');
  win.restore();

  console.log(JSON.stringify({ before, during, delta: during - before }));
  app.quit();
});
