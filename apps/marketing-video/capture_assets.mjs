import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const ASSETS_DIR = path.join(REPO_ROOT, 'docs/marketing/assets');
const BASE_URL = 'http://localhost:3000';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function launchChromium() {
  const userData = '/tmp/chromium_capture_tv';
  fs.mkdirSync('/tmp/fakehome', { recursive: true });
  fs.rmSync(userData, { recursive: true, force: true });
  fs.mkdirSync(userData, { recursive: true });

  const proc = spawn('/usr/bin/chromium', [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--user-data-dir=' + userData,
    '--window-size=1440,900',
    '--remote-debugging-pipe',
    'about:blank',
  ], {
    env: { ...process.env, HOME: '/tmp/fakehome' },
    stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
  });

  let nextId = 1;
  const pending = new Map();
  let buf = '';
  proc.stdio[4].on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\0')) !== -1) {
      const raw = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      if (!raw) continue;
      const msg = JSON.parse(raw);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      }
    }
  });

  function call(method, params = {}, sessionId = undefined) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      proc.stdio[3].write(JSON.stringify(payload) + '\0');
    });
  }

  return { proc, call, userData };
}

async function main() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  const { proc, call, userData } = launchChromium();
  try {
    let target;
    for (let i = 0; i < 30; i++) {
      const { targetInfos } = await call('Target.getTargets', {});
      target = targetInfos.find((t) => t.type === 'page');
      if (target) break;
      await sleep(100);
    }
    const { sessionId } = await call('Target.attachToTarget', {
      targetId: target.targetId,
      flatten: true,
    });
    await call('Page.enable', {}, sessionId);
    await call('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    }, sessionId);

    async function evalJs(expr) {
      const res = await call('Runtime.evaluate', {
        expression: expr,
        awaitPromise: true,
        returnByValue: true,
      }, sessionId);
      if (res.exceptionDetails) {
        throw new Error(JSON.stringify(res.exceptionDetails));
      }
      return res.result?.value;
    }

    async function go(url) {
      await call('Page.navigate', { url }, sessionId);
      await sleep(1300);
    }

    async function shot(filename) {
      await sleep(350);
      const { data } = await call('Page.captureScreenshot', { format: 'png' }, sessionId);
      const out = path.join(ASSETS_DIR, filename);
      fs.writeFileSync(out, Buffer.from(data, 'base64'));
      console.log('Captured', filename);
    }

    async function loginAs(email, password) {
      await go(`${BASE_URL}/login`);
      await evalJs(`(async () => {
        const resp = await fetch('http://localhost:8000/api/v1/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: ${JSON.stringify(email)}, password: ${JSON.stringify(password)} })
        });
        const data = await resp.json();
        localStorage.removeItem('teamvault_active_team_id');
        localStorage.setItem('teamvault_jwt_token', data.access_token);
        localStorage.setItem('teamvault_appearance_v1', JSON.stringify({ theme: 'stone', fontSize: 'md' }));
        return data.access_token;
      })()`);
    }

    // 1. Login as Alice -> Dashboard Soft Stone, Midnight Dark, Upload, Appearance, MCP modals
    await loginAs('alice@college.edu', 'password123');
    await go(`${BASE_URL}/`);
    await shot('ui_dashboard_feed_stone.png');

    // Upload modal
    await evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const b = btns.find(x => x.textContent?.includes('Upload Document'));
      b?.click();
    })()`);
    await sleep(450);
    await shot('ui_upload_visibility.png');
    await evalJs(`(() => {
      const b = Array.from(document.querySelectorAll('button')).find(x => x.getAttribute('aria-label')?.includes('Close') || x.textContent?.trim() === 'Cancel');
      b?.click();
    })()`);
    await sleep(250);

    // Midnight Dark dashboard
    await evalJs(`localStorage.setItem('teamvault_appearance_v1', JSON.stringify({ theme: 'midnight', fontSize: 'md' })); document.documentElement.setAttribute('data-theme', 'midnight');`);
    await sleep(350);
    await shot('ui_dashboard_feed_midnight.png');

    // Appearance modal (back in Soft Stone or clean open)
    await evalJs(`localStorage.setItem('teamvault_appearance_v1', JSON.stringify({ theme: 'stone', fontSize: 'md' })); document.documentElement.setAttribute('data-theme', 'stone');`);
    await sleep(250);
    await evalJs(`(() => {
      const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent?.includes('Theme & Font'));
      b?.click();
    })()`);
    await shot('ui_appearance_modal.png');
    await evalJs(`(() => {
      const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent?.trim() === 'Done');
      b?.click();
    })()`);

    // Chat Workspace: Streaming Soft Stone + Warm Paper + Connect MCP tabs
    await go(`${BASE_URL}/chat`);
    await evalJs(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const starter = btns.find(x => x.textContent?.includes('Course & Project Grading'));
      starter?.click();
    })()`);
    await sleep(2600);
    await shot('ui_chat_streaming_stone.png');

    await evalJs(`document.documentElement.setAttribute('data-theme', 'paper');`);
    await shot('ui_chat_paper.png');
    await evalJs(`document.documentElement.setAttribute('data-theme', 'stone');`);

    // Connect MCP Modal (Remote + Stdio)
    await evalJs(`(() => {
      const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent?.includes('Connect MCP'));
      b?.click();
    })()`);
    await shot('ui_mcp_remote.png');
    await evalJs(`(() => {
      const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent?.includes('Claude Desktop'));
      b?.click();
    })()`);
    await shot('ui_mcp_stdio.png');
    await evalJs(`(() => {
      const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent?.trim() === 'Done');
      b?.click();
    })()`);

    // 2. Bob flow: Ask private grading rubric -> Locked card -> Alice approves -> Approved re-run
    await loginAs('bob@college.edu', 'password123');
    await go(`${BASE_URL}/chat`);
    await evalJs(`(() => {
      const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent?.includes('Test Zero-Leakage'));
      b?.click();
    })()`);
    await sleep(2600);
    await shot('ui_locked_request_card.png');

    // Bob clicks Request Access
    await evalJs(`(() => {
      const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent?.includes('Request Access'));
      b?.click();
    })()`);
    await sleep(900);

    // Alice opens /requests inbox & captures
    await loginAs('alice@college.edu', 'password123');
    await go(`${BASE_URL}/requests`);
    await shot('ui_approvals_inbox.png');

    // Alice clicks Approve Permanently
    await evalJs(`(() => {
      const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent?.includes('Approve'));
      b?.click();
    })()`);
    await sleep(1200);

    // Bob re-runs on /chat and waits explicitly until unlocked DIST-2026-WAIVER answer finishes rendering
    await loginAs('bob@college.edu', 'password123');
    await go(`${BASE_URL}/chat`);
    await evalJs(`(async () => {
      for (let i = 0; i < 20; i++) {
        const newBtn = Array.from(document.querySelectorAll('button')).find(x => x.textContent?.includes('New Chat'));
        const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent?.includes('Test Zero-Leakage'));
        if (b) { b.click(); break; }
        if (newBtn) { newBtn.click(); }
        await new Promise(r => setTimeout(r, 250));
      }
    })()`);
    await evalJs(`(async () => {
      for (let i = 0; i < 40; i++) {
        const txt = document.body.innerText || '';
        if (txt.includes('DIST-2026-WAIVER') && txt.includes('Regenerate')) return true;
        await new Promise(r => setTimeout(r, 250));
      }
      return false;
    })()`);
    await shot('ui_approved_rerun_answer.png');
  } finally {
    proc.kill('SIGKILL');
    fs.rmSync(userData, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
