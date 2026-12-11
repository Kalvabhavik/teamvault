import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const COMPOSITION_URL = 'file://' + path.join(__dirname, 'src/composition.html');
const AUDIO_PATH = path.join(REPO_ROOT, 'docs/marketing/audio/master_mix_60s.wav');

const FORMATS = {
  '16x9': {
    mode: '16:9',
    width: 1920,
    height: 1080,
    output: path.join(REPO_ROOT, 'docs/marketing/team_rag_launch_1080p.mp4'),
  },
  '9x16': {
    mode: '9:16',
    width: 1080,
    height: 1920,
    output: path.join(REPO_ROOT, 'docs/marketing/team_rag_launch_vertical_9x16.mp4'),
  },
};

const TOTAL_FRAMES = 3600;
const FPS = 60;
const WORKERS = 5; // 5 workers * 720 frames = 3600 frames (exact 12s GOP-aligned segments)

function launchChromiumCdp(workerDir, width, height) {
  fs.mkdirSync('/tmp/fakehome', { recursive: true });
  fs.rmSync(workerDir, { recursive: true, force: true });
  fs.mkdirSync(workerDir, { recursive: true });

  const proc = spawn('/usr/bin/chromium', [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--user-data-dir=' + workerDir,
    `--window-size=${width},${height}`,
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

  return { proc, call };
}

async function setupPage(workerDir, width, height, mode) {
  const { proc, call } = launchChromiumCdp(workerDir, width, height);
  // Wait briefly for target creation
  let pageTarget;
  for (let i = 0; i < 30; i++) {
    const { targetInfos } = await call('Target.getTargets', {});
    pageTarget = targetInfos.find((t) => t.type === 'page');
    if (pageTarget) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!pageTarget) throw new Error('Failed to acquire Chromium page target');

  const { sessionId } = await call('Target.attachToTarget', {
    targetId: pageTarget.targetId,
    flatten: true,
  });

  await call('Page.enable', {}, sessionId);
  await call('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  }, sessionId);

  const url = `${COMPOSITION_URL}?mode=${encodeURIComponent(mode)}&frame=0`;
  await call('Page.navigate', { url }, sessionId);

  // Wait for document ready and __ASSETS_READY__
  await call('Runtime.evaluate', {
    expression: '(async () => { while (!window.__ASSETS_READY__) await new Promise(r => setTimeout(r, 20)); await window.__ASSETS_READY__; return true; })()',
    awaitPromise: true,
  }, sessionId);

  return { proc, call, sessionId };
}

function writePipe(stream, buf) {
  return new Promise((resolve, reject) => {
    const ok = stream.write(buf, (err) => (err ? reject(err) : null));
    if (ok) resolve();
    else stream.once('drain', resolve);
  });
}

async function renderSegment(fmtKey, cfg, workerIdx, startFrame, endFrame, segPath) {
  const workerDir = `/tmp/chromium_render_${fmtKey}_${workerIdx}`;
  const { proc, call, sessionId } = await setupPage(workerDir, cfg.width, cfg.height, cfg.mode);

  const ff = spawn('/usr/bin/ffmpeg', [
    '-y',
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-framerate', String(FPS),
    '-i', '-',
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '15',
    '-pix_fmt', 'yuv420p',
    '-g', String(FPS),
    '-keyint_min', String(FPS),
    '-sc_threshold', '0',
    segPath,
  ], { stdio: ['pipe', 'ignore', 'pipe'] });

  let ffErr = '';
  ff.stderr.on('data', (d) => { ffErr += d.toString(); });

  const ffDone = new Promise((resolve, reject) => {
    ff.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg segment ${workerIdx} exited ${code}: ${ffErr.slice(-500)}`));
    });
  });

  try {
    for (let f = startFrame; f < endFrame; f++) {
      await call('Runtime.evaluate', {
        expression: `window.renderFrame(${f})`,
      }, sessionId);
      const { data } = await call('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 96,
      }, sessionId);
      await writePipe(ff.stdin, Buffer.from(data, 'base64'));
      if ((f - startFrame + 1) % 150 === 0) {
        console.log(`[${fmtKey} w${workerIdx}] rendered ${f - startFrame + 1}/${endFrame - startFrame}`);
      }
    }
    ff.stdin.end();
    await ffDone;
  } finally {
    proc.kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 150));
    try { fs.rmSync(workerDir, { recursive: true, force: true }); } catch {}
  }
}

async function renderFormat(fmtKey) {
  const cfg = FORMATS[fmtKey];
  const t0 = Date.now();
  console.log(`Starting ${fmtKey} (${cfg.width}x${cfg.height}) with ${WORKERS} parallel Chromium workers...`);

  const segSize = Math.ceil(TOTAL_FRAMES / WORKERS);
  const segPaths = [];
  const tasks = [];

  for (let w = 0; w < WORKERS; w++) {
    const startFrame = w * segSize;
    const endFrame = Math.min(TOTAL_FRAMES, startFrame + segSize);
    if (startFrame >= endFrame) break;
    const segPath = `/tmp/teamrag_${fmtKey}_seg_${w}.mp4`;
    segPaths.push(segPath);
    tasks.push(renderSegment(fmtKey, cfg, w, startFrame, endFrame, segPath));
  }

  await Promise.all(tasks);

  const concatFile = `/tmp/teamrag_${fmtKey}_concat.txt`;
  fs.writeFileSync(concatFile, segPaths.map((p) => `file '${p}'`).join('\n') + '\n');

  await new Promise((resolve, reject) => {
    const ff = spawn('/usr/bin/ffmpeg', [
      '-y',
      '-f', 'concat',
      '-safe', '0',
      '-i', concatFile,
      '-i', AUDIO_PATH,
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '48000',
      '-ac', '2',
      '-movflags', '+faststart',
      '-shortest',
      cfg.output,
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    ff.stderr.on('data', (d) => { err += d.toString(); });
    ff.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Mux failed (${code}): ${err.slice(-600)}`));
    });
  });

  for (const p of segPaths) fs.rmSync(p, { force: true });
  fs.rmSync(concatFile, { force: true });

  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  const sizeMb = (fs.statSync(cfg.output).size / (1024 * 1024)).toFixed(2);
  console.log(`Completed ${cfg.output} (${sizeMb} MB) in ${elapsed}s`);
}

async function renderSamples(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const sampleTimes = [4, 12, 20, 30, 40, 48, 56];
  for (const fmtKey of ['16x9', '9x16']) {
    const cfg = FORMATS[fmtKey];
    const workerDir = `/tmp/chromium_sample_${fmtKey}`;
    const { proc, call, sessionId } = await setupPage(workerDir, cfg.width, cfg.height, cfg.mode);
    try {
      for (const sec of sampleTimes) {
        const frame = sec * FPS;
        await call('Runtime.evaluate', { expression: `window.renderFrame(${frame})` }, sessionId);
        const { data } = await call('Page.captureScreenshot', { format: 'png' }, sessionId);
        const outPath = path.join(outDir, `sample_${fmtKey}_${String(sec).padStart(2, '0')}s.png`);
        fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
        console.log('Saved sample:', outPath);
      }
    } finally {
      proc.kill('SIGKILL');
      await new Promise((r) => setTimeout(r, 150));
      try { fs.rmSync(workerDir, { recursive: true, force: true }); } catch {}
    }
  }
}

const args = process.argv.slice(2);
const sampleIdx = args.indexOf('--samples');
if (sampleIdx !== -1) {
  const outDir = args[sampleIdx + 1] || '/tmp/teamrag_samples';
  await renderSamples(outDir);
} else {
  const fmtIdx = args.indexOf('--format');
  const fmt = fmtIdx !== -1 ? args[fmtIdx + 1] : 'all';
  if (fmt === '16x9') await renderFormat('16x9');
  else if (fmt === '9x16') await renderFormat('9x16');
  else if (fmt === 'all') {
    await renderFormat('16x9');
    await renderFormat('9x16');
  } else {
    throw new Error(`Unknown format: ${fmt}`);
  }
}
