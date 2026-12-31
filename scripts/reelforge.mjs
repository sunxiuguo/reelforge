#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  closeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { qaVideoFile } from './qa_frames.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const enginePath = resolve(rootDir, 'cli/engine.mjs');

if (!existsSync(enginePath)) {
  console.error('ReelForge engine bundle not found. Run `npm run build:engine` first.');
  process.exit(1);
}

const engine = await import(enginePath);

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const DEFAULT_FONT_CANDIDATES = [
  '/usr/share/fonts/opentype/cantarell/Cantarell-ExtraBold.otf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
];

const DEFAULT_CHROME_CANDIDATES = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    } else {
      positionals.push(token);
    }
  }
  return { command: positionals[0], args: positionals.slice(1), flags };
}

function loadAndValidateSpec(specPath, allowLocalhost) {
  const abs = resolve(specPath);
  const raw = JSON.parse(readFileSync(abs, 'utf8'));
  const result = engine.validateSpec(raw, { allowLocalhost });
  if (!result.ok || !result.spec) {
    console.error(`Invalid ReelForge spec (${abs}):`);
    for (const err of result.errors) {
      console.error(`  - [${err.path}] ${err.message}`);
    }
    process.exit(1);
  }
  return result.spec;
}

function ensureInsideDir(baseDir, childName, mustExist = false) {
  const resolvedBase = existsSync(baseDir) ? realpathSync(baseDir) : resolve(baseDir);
  const candidate = resolve(resolvedBase, childName);
  const rel = relative(resolvedBase, candidate);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`Refusing path outside target directory: ${childName}`);
  }
  if (mustExist) {
    if (!existsSync(candidate)) {
      throw new Error(`Expected file does not exist: ${candidate}`);
    }
    const lstat = lstatSync(candidate);
    if (lstat.isSymbolicLink() || !lstat.isFile()) {
      throw new Error(`Refusing symlink or non-regular file: ${candidate}`);
    }
    const realTarget = realpathSync(candidate);
    const realRel = relative(resolvedBase, realTarget);
    if (realRel.startsWith('..') || isAbsolute(realRel)) {
      throw new Error(`Symlink escape detected for: ${childName}`);
    }
    return realTarget;
  }
  return candidate;
}

function assertValidPngFile(filePath) {
  const st = statSync(filePath);
  if (!st.isFile() || st.size < 32) {
    throw new Error(`Invalid PNG asset size: ${filePath}`);
  }
  const fd = openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(8);
    readSync(fd, header, 0, 8, 0);
    if (!header.equals(PNG_MAGIC)) {
      throw new Error(`File is not a valid PNG (bad magic header): ${filePath}`);
    }
  } finally {
    closeSync(fd);
  }
}

async function assertDnsPublic(rawUrl, allowLocalhost) {
  const check = engine.validatePublicUrl(rawUrl, { allowLocalhost });
  if (!check.ok) {
    return check;
  }
  const parsed = new URL(check.normalized);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  try {
    const records = await lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { ok: false, reason: `DNS returned no records for ${host}` };
    }
    for (const rec of records) {
      if (engine.isPrivateOrReservedIpAddress(rec.address, allowLocalhost)) {
        return {
          ok: false,
          reason: `Host "${host}" resolved to non-public IP ${rec.address} (SSRF blocked)`,
        };
      }
    }
    return { ok: true, normalized: check.normalized };
  } catch (err) {
    return { ok: false, reason: `DNS resolution failed for "${host}": ${err.message}` };
  }
}

function detectFont(explicitFont) {
  let chosen = explicitFont;
  if (chosen) {
    if (!existsSync(chosen)) {
      throw new Error(`Specified font not found: ${chosen}`);
    }
  } else {
    chosen = DEFAULT_FONT_CANDIDATES.find((c) => existsSync(c));
  }
  if (!chosen) {
    throw new Error('No bold TrueType/OpenType font found. Pass --font /path/to/font.ttf');
  }
  // If path contains spaces (e.g. macOS "Arial Bold.ttf"), stage into a safe temp path
  if (/^[A-Za-z0-9_./-]+$/.test(chosen)) {
    return { fontPath: chosen, cleanup: () => {} };
  }
  const stageDir = mkdtempSync(join(tmpdir(), 'reelforge-font-'));
  const ext = chosen.toLowerCase().endsWith('.otf') ? '.otf' : '.ttf';
  const staged = join(stageDir, `font${ext}`);
  copyFileSync(chosen, staged);
  return {
    fontPath: staged,
    cleanup: () => rmSync(stageDir, { recursive: true, force: true }),
  };
}

function detectChrome(explicitChrome) {
  if (explicitChrome) return explicitChrome;
  for (const candidate of DEFAULT_CHROME_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

async function runAction(page, action, events, sceneId) {
  if (action.type === 'wait') {
    await page.waitForTimeout(action.ms);
    return;
  }
  if (action.type === 'scroll') {
    if (action.selector) {
      const loc = page.locator(action.selector).first();
      await loc.evaluate((el, y) => {
        el.scrollTo({ top: y, behavior: 'instant' });
      }, action.y);
    } else {
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), action.y);
    }
    events.push({ sceneId, type: 'scroll', y: action.y, ts: Date.now() });
    return;
  }

  let locator = page.locator(action.selector);
  if (action.text) {
    locator = locator.filter({ hasText: action.text });
  }
  const target = locator.first();
  await target.waitFor({ state: 'visible', timeout: 12000 });
  const box = await target.boundingBox();

  if (action.type === 'click') {
    await target.click({ timeout: 10000 });
    events.push({
      sceneId,
      type: 'click',
      selector: action.selector,
      text: action.text ?? null,
      box,
      ts: Date.now(),
    });
  } else if (action.type === 'hover') {
    await target.hover({ timeout: 10000 });
    events.push({
      sceneId,
      type: 'hover',
      selector: action.selector,
      box,
      ts: Date.now(),
    });
  } else if (action.type === 'type') {
    await target.fill(action.value, { timeout: 10000 });
    events.push({
      sceneId,
      type: 'type',
      selector: action.selector,
      ts: Date.now(),
    });
  }
}

async function cmdCapture(specPath, flags) {
  const allowLocalhost = Boolean(flags['allow-localhost']);
  const spec = loadAndValidateSpec(specPath, allowLocalhost);
  const outDir = resolve(String(flags.out || `.reelforge-work/${spec.project.slug}/assets`));
  mkdirSync(dirname(outDir), { recursive: true });
  // Stage capture into fresh directory so partial failures never leave mixed stale assets
  const stagingDir = mkdtempSync(join(dirname(outDir), `.reelforge-capture-`));

  // Pre-verify DNS resolution for every scene URL before launching browser
  for (const scene of spec.scenes) {
    const dnsCheck = await assertDnsPublic(scene.url, allowLocalhost);
    if (!dnsCheck.ok) {
      rmSync(stagingDir, { recursive: true, force: true });
      throw new Error(`Scene "${scene.id}" URL blocked: ${dnsCheck.reason}`);
    }
  }

  let playwright;
  try {
    playwright = await import('playwright-core');
  } catch {
    rmSync(stagingDir, { recursive: true, force: true });
    console.error('playwright-core is not installed. Run `npm install playwright-core`.');
    process.exit(1);
  }

  const cdpUrl = typeof flags.cdp === 'string' ? flags.cdp : null;
  let browser;
  let ownBrowser = false;

  if (cdpUrl) {
    const cdpCheck = new URL(cdpUrl);
    if (!['127.0.0.1', 'localhost'].includes(cdpCheck.hostname)) {
      rmSync(stagingDir, { recursive: true, force: true });
      throw new Error('For security, --cdp may only connect to localhost/127.0.0.1');
    }
    browser = await playwright.chromium.connectOverCDP(cdpUrl);
  } else {
    const executablePath = detectChrome(
      typeof flags['chrome-path'] === 'string' ? flags['chrome-path'] : undefined,
    );
    const disableSandbox = process.getuid?.() === 0 || process.env.REELFORGE_NO_SANDBOX === '1';
    browser = await playwright.chromium.launch({
      headless: true,
      executablePath,
      chromiumSandbox: !disableSandbox,
      args: ['--disable-dev-shm-usage'],
    });
    ownBrowser = true;
  }

  const capturedScenes = [];
  const events = [];

  try {
    for (let i = 0; i < spec.scenes.length; i += 1) {
      const scene = spec.scenes[i];
      const context = await browser.newContext({
        viewport: { width: scene.viewport.width, height: scene.viewport.height },
        deviceScaleFactor: 2,
        serviceWorkers: 'block',
      });

      // Context-level SSRF & DNS guard covering subresources, frames, and popups
      await context.route('**/*', async (route) => {
        const reqUrl = route.request().url();
        if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
          await route.continue();
          return;
        }
        const check = await assertDnsPublic(reqUrl, allowLocalhost);
        if (!check.ok) {
          await route.abort('blockedbyclient');
          return;
        }
        await route.continue();
      });

      try {
        const page = await context.newPage();
        console.log(`[capture ${i + 1}/${spec.scenes.length}] ${scene.id} -> ${scene.url}`);
        await page.goto(scene.url, { waitUntil: 'networkidle', timeout: 30000 });
        // Post-navigation check guards against server-side 30x redirects to non-public hosts
        const finalCheck = await assertDnsPublic(page.url(), allowLocalhost);
        if (!finalCheck.ok) {
          throw new Error(`Post-redirect URL blocked for scene "${scene.id}": ${finalCheck.reason}`);
        }
        await page.evaluate(() => document.fonts?.ready).catch(() => {});

        for (const action of scene.actions) {
          await runAction(page, action, events, scene.id);
        }

        const filename = `scene-${i + 1}-${scene.id}.png`;
        const filePath = ensureInsideDir(stagingDir, filename);
        await page.screenshot({ path: filePath, type: 'png' });
        assertValidPngFile(filePath);
        capturedScenes.push({
          sceneId: scene.id,
          file: filename,
          width: scene.viewport.width * 2,
          height: scene.viewport.height * 2,
        });
      } finally {
        await context.close();
      }
    }

    const manifestPath = ensureInsideDir(stagingDir, 'capture-manifest.json');
    writeFileSync(
      manifestPath,
      JSON.stringify(
        {
          schemaVersion: '1.0',
          project: spec.project.slug,
          capturedAt: new Date().toISOString(),
          scenes: capturedScenes,
          events,
        },
        null,
        2,
      ),
    );

    rmSync(outDir, { recursive: true, force: true });
    renameSync(stagingDir, outDir);
    console.log(`Captured ${capturedScenes.length} real UI scenes -> ${join(outDir, 'capture-manifest.json')}`);
  } catch (err) {
    rmSync(stagingDir, { recursive: true, force: true });
    throw err;
  } finally {
    if (ownBrowser && browser) {
      await browser.close();
    } else if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

function cmdRender(specPath, flags) {
  const allowLocalhost = Boolean(flags['allow-localhost']);
  const spec = loadAndValidateSpec(specPath, allowLocalhost);
  const assetsDir = resolve(String(flags.assets || `.reelforge-work/${spec.project.slug}/assets`));
  const outDir = resolve(String(flags.out || `.reelforge-work/${spec.project.slug}/out`));
  mkdirSync(outDir, { recursive: true });

  const manifestPath = ensureInsideDir(assetsDir, 'capture-manifest.json', true);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!manifest || !Array.isArray(manifest.scenes)) {
    throw new Error('Malformed capture-manifest.json: missing scenes array');
  }

  const inputs = spec.scenes.map((scene) => {
    const match = manifest.scenes.find((entry) => entry && entry.sceneId === scene.id);
    if (!match || typeof match.file !== 'string') {
      throw new Error(`Missing captured asset for scene "${scene.id}"`);
    }
    const imgPath = ensureInsideDir(assetsDir, match.file, true);
    assertValidPngFile(imgPath);
    return { sceneId: scene.id, imagePath: imgPath };
  });

  const ratiosRaw = typeof flags.ratios === 'string' ? flags.ratios.split(',') : spec.ratios;
  if (ratiosRaw.length === 0) {
    throw new Error('At least one aspect ratio is required');
  }
  for (const r of ratiosRaw) {
    if (!engine.VALID_RATIOS.has(r)) {
      throw new Error(`Unsupported aspect ratio "${r}". Allowed: 16:9, 9:16, 1:1, 4:5`);
    }
  }

  const encoder = flags.gpu === 'nvenc' ? 'nvenc' : 'cpu';
  const scaleFactor = flags.scale ? Number(flags.scale) : 1;
  const { fontPath, cleanup: cleanupFont } = detectFont(
    typeof flags.font === 'string' ? flags.font : undefined,
  );
  const audioPath = typeof flags.audio === 'string' ? resolve(flags.audio) : undefined;
  if (audioPath && !statSync(audioPath).isFile()) {
    cleanupFont();
    throw new Error(`Audio input is not a regular file: ${audioPath}`);
  }

  const summary = [];
  try {
    for (const ratio of ratiosRaw) {
      const ratioTag = ratio.replace(':', 'x');
      const mp4Path = ensureInsideDir(outDir, `${spec.project.slug}-${ratioTag}.mp4`);
      const plan = engine.buildFfmpegRenderPlan(spec, inputs, {
        ratio,
        encoder,
        fontPath,
        outputPath: mp4Path,
        audioPath,
        scaleFactor,
      });

      console.log(`[render ${ratio}] ${plan.width}x${plan.height}@${plan.fps}fps (${encoder}) -> ${mp4Path}`);
      const t0 = Date.now();
      execFileSync(plan.executable, plan.args, { stdio: 'inherit' });
      const elapsedSec = Number(((Date.now() - t0) / 1000).toFixed(2));

      const sheetPath = flags['contact-sheet']
        ? ensureInsideDir(outDir, `${spec.project.slug}-${ratioTag}-qa.png`)
        : undefined;
      const qa = qaVideoFile(mp4Path, sheetPath);
      if (!qa.passed) {
        throw new Error(`QA failed for ${mp4Path}: ${JSON.stringify(qa)}`);
      }
      summary.push({ ratio, mp4Path, elapsedSec, qa });

      if (flags.gif && ratio === '16:9') {
        const gifPath = ensureInsideDir(outDir, `${spec.project.slug}-readme.gif`);
        const gifWidth = flags['gif-width'] ? Number(flags['gif-width']) : 720;
        const gifFps = flags['gif-fps'] ? Number(flags['gif-fps']) : 10;
        const gifArgs = engine.buildGifExportArgs(mp4Path, gifPath, gifWidth, gifFps);
        console.log(`[render gif] ${gifWidth}px@${gifFps}fps -> ${gifPath}`);
        execFileSync('ffmpeg', gifArgs, { stdio: 'inherit' });
        summary.push({ ratio: 'gif', gifPath });
      }
    }
  } finally {
    cleanupFont();
  }

  console.log(JSON.stringify({ ok: true, project: spec.project.slug, outputs: summary }, null, 2));
}

function cmdValidate(specPath, flags) {
  const allowLocalhost = Boolean(flags['allow-localhost']);
  const spec = loadAndValidateSpec(specPath, allowLocalhost);
  const invariants = engine.auditSpecInvariants(spec);
  const timeline = engine.buildTimeline(spec);
  console.log(
    JSON.stringify(
      {
        ok: true,
        project: spec.project.slug,
        scenes: spec.scenes.length,
        totalDurationSec: timeline.totalDurationSec,
        ratios: spec.ratios,
        invariants,
      },
      null,
      2,
    ),
  );
  if (invariants.some((inv) => !inv.passed)) {
    process.exitCode = 2;
  }
}

function cmdColabExport(specPath, flags) {
  const allowLocalhost = Boolean(flags['allow-localhost']);
  const spec = loadAndValidateSpec(specPath, allowLocalhost);
  const outPath = resolve(String(flags.out || `${spec.project.slug}-reelforge-gpu.ipynb`));
  mkdirSync(dirname(outPath), { recursive: true });
  const notebook = engine.generateColabNotebook(spec);
  writeFileSync(outPath, JSON.stringify(notebook, null, 2));
  console.log(`Exported Google Colab GPU notebook -> ${outPath}`);
}

const { command, args, flags } = parseArgs(process.argv.slice(2));

if (!command || command === 'help' || flags.help) {
  console.log(`ReelForge CLI — Declarative SaaS Launch Video & 4-Ratio Ad Engine

Usage:
  reelforge validate <spec.json> [--allow-localhost]
  reelforge capture  <spec.json> --out <assetsDir> [--cdp http://127.0.0.1:9333] [--chrome-path <path>]
  reelforge render   <spec.json> --assets <assetsDir> --out <outDir> [--ratios 16:9,9:16] [--gpu cpu|nvenc] [--scale 1] [--gif] [--contact-sheet]
  reelforge colab-export <spec.json> --out <notebook.ipynb>
`);
  process.exit(0);
}

const specPath = args[0];
if (!specPath) {
  console.error(`Missing <spec.json> argument for command "${command}"`);
  process.exit(1);
}

if (command === 'validate') {
  cmdValidate(specPath, flags);
} else if (command === 'capture') {
  await cmdCapture(specPath, flags);
} else if (command === 'render') {
  cmdRender(specPath, flags);
} else if (command === 'colab-export') {
  cmdColabExport(specPath, flags);
} else {
  console.error(`Unknown command: ${command}`);
  process.exit(1);
}
