import { _electron } from 'playwright-core';
import electron from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
export async function launch({ home, files = [], env = {}, size = [1280, 800] }) {
  const app = await _electron.launch({ executablePath: process.env.VESPEREEL_APP || electron, args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--force-device-scale-factor=1', ...(process.env.NETLOG ? [`--log-net-log=${process.env.NETLOG}`] : []), ...(process.env.VESPEREEL_APP ? [] : [root]), ...files], env: { ...process.env, VESPEREEL_HOME: home, ...env }, timeout: 60000 });
  const page = await app.firstWindow(); const problems = [];
  page.on('pageerror', (e) => problems.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(...s), size);
  await page.waitForFunction(() => window.vespereelTest, null, { timeout: 40000 });
  return { app, page, problems };
}
