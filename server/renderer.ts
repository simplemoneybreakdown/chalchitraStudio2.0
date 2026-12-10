import { execFile, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { chromium } from 'playwright-core';
import type { AspectRatio, SceneItem, SystemCapabilities } from '../src/types.ts';
import { getConfiguredKeyCount } from './gemini.ts';

const execFileAsync = promisify(execFile);

const MAC_BROWSER_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

const PLAYWRIGHT_BIN_REL_PATHS = [
  'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
  'chrome-headless-shell-mac-arm64/chrome-headless-shell',
  'chrome-headless-shell-mac-x64/chrome-headless-shell',
  'chrome-linux64/chrome',
  'chrome-linux/chrome',
  'chrome-headless-shell-linux64/chrome-headless-shell',
  'chrome-headless-shell',
];

async function commandExists(cmd: string): Promise<boolean> {
  try {
    await execFileAsync('which', [cmd]);
    return true;
  } catch {
    return false;
  }
}

function findInPlaywrightCaches(): string | null {
  const cacheRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    '/ms-playwright',
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
  ].filter((p): p is string => Boolean(p));

  for (const root of cacheRoots) {
    if (!fs.existsSync(root)) continue;
    try {
      const entries = fs
        .readdirSync(root)
        .filter(
          (name) =>
            name.startsWith('chromium') || name.startsWith('chrome-headless-shell'),
        )
        .sort()
        .reverse();

      for (const entry of entries) {
        const entryPath = path.join(root, entry);
        // Handle direct symlink like /ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell
        const directBin = path.join(entryPath, 'chrome-headless-shell');
        if (fs.existsSync(directBin)) return directBin;

        for (const rel of PLAYWRIGHT_BIN_REL_PATHS) {
          const full = path.join(entryPath, rel);
          if (fs.existsSync(full)) return full;
        }
      }
    } catch {
      // Ignore unreadable cache dirs
    }
  }
  return null;
}

export function findBrowserExecutable(): string | null {
  const envPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CHROME_PATH;
  if (envPath && fs.existsSync(envPath)) return envPath;

  for (const candidate of MAC_BROWSER_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }

  try {
    const pwPath = chromium.executablePath();
    if (pwPath && fs.existsSync(pwPath)) {
      return pwPath;
    }
  } catch {
    // Playwright binary for this exact revision not present
  }

  return findInPlaywrightCaches();
}

export async function detectCapabilities(): Promise<SystemCapabilities> {
  const [ffmpeg, ffprobe] = await Promise.all([
    commandExists('ffmpeg'),
    commandExists('ffprobe'),
  ]);
  const keyCount = getConfiguredKeyCount();
  return {
    hasGeminiKey: keyCount > 0,
    configuredKeyCount: keyCount,
    ffmpeg,
    ffprobe,
    browserPath: findBrowserExecutable(),
  };
}

export async function getAudioDurationSec(wavPath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      wavPath,
    ]);
    const sec = parseFloat(stdout.trim());
    return Number.isFinite(sec) && sec > 0 ? Number(sec.toFixed(2)) : 5;
  } catch {
    return 5;
  }
}

export async function renderMotionStillClip(params: {
  imagePath: string;
  outMp4Path: string;
  durationSec: number;
  aspectRatio: AspectRatio;
  sceneIndex: number;
}): Promise<void> {
  const width = params.aspectRatio === '16:9' ? 1280 : 720;
  const height = params.aspectRatio === '16:9' ? 720 : 1280;
  const fps = 30;
  const totalFrames = Math.max(30, Math.ceil(params.durationSec * fps));

  // Subtle alternating Ken Burns zoom/pan directions
  const zoomExpr =
    params.sceneIndex % 2 === 0
      ? `min(zoom+0.0012,1.15)`
      : `if(lte(zoom,1.0),1.15,max(1.001,zoom-0.0012))`;

  const vf = `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2},zoompan=z='${zoomExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps},format=yuv420p`;

  await execFileAsync('ffmpeg', [
    '-y',
    '-loop',
    '1',
    '-i',
    params.imagePath,
    '-vf',
    vf,
    '-t',
    params.durationSec.toFixed(2),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    params.outMp4Path,
  ]);
}

export async function renderLemoSceneClip(params: {
  htmlCode: string;
  outMp4Path: string;
  durationSec: number;
  aspectRatio: AspectRatio;
}): Promise<void> {
  const width = params.aspectRatio === '16:9' ? 1280 : 720;
  const height = params.aspectRatio === '16:9' ? 720 : 1280;
  const fps = 24;
  const totalFrames = Math.max(24, Math.ceil(params.durationSec * fps));

  const execPath = findBrowserExecutable();
  const launchOpts: Parameters<typeof chromium.launch>[0] = {
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  };
  if (execPath) {
    launchOpts.executablePath = execPath;
  }

  let browser;
  try {
    browser = await chromium.launch(launchOpts);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `No Chromium/Chrome executable found for Lemo-Opuscar local rendering. Install Google Chrome or run "npx playwright install chromium" on your Mac Mini. (${detail})`,
    );
  }

  const pageErrors: string[] = [];
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') pageErrors.push(msg.text());
    });

    await page.setContent(params.htmlCode, { waitUntil: 'load' });
    await page.addStyleTag({
      content: `
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          width: 100% !important;
          height: 100% !important;
          overflow: hidden !important;
          background: #090d16;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        canvas {
          max-width: 100vw !important;
          max-height: 100vh !important;
          width: 100% !important;
          height: 100% !important;
          object-fit: contain !important;
          display: block;
        }
      `,
    });
    await page.evaluate(() => {
      window.dispatchEvent(new Event('resize'));
    });
    if (pageErrors.length > 0) {
      throw new Error(`Scene HTML runtime error: ${pageErrors[0]}`);
    }

    const hasRenderFn = await page.evaluate(
      () => typeof (window as unknown as { render?: unknown }).render === 'function',
    );
    if (!hasRenderFn) {
      throw new Error('Scene HTML does not define window.render(t, duration).');
    }

    await new Promise<void>((resolve, reject) => {
      const ff = spawn('ffmpeg', [
        '-y',
        '-f',
        'image2pipe',
        '-vcodec',
        'png',
        '-r',
        String(fps),
        '-i',
        '-',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-pix_fmt',
        'yuv420p',
        params.outMp4Path,
      ]);

      let stderr = '';
      ff.stderr.on('data', (chunk) => {
        stderr += String(chunk);
      });
      ff.on('error', reject);
      ff.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg Lemo render failed (${code}): ${stderr.slice(-300)}`));
      });

      (async () => {
        try {
          for (let f = 0; f < totalFrames; f++) {
            const t = (f / fps);
            await page.evaluate(
              ({ time, dur }) => {
                (window as unknown as { render: (t: number, d: number) => void }).render(time, dur);
              },
              { time: t, dur: params.durationSec },
            );
            if (pageErrors.length > 0) {
              throw new Error(`Scene render(t) error at ${t.toFixed(2)}s: ${pageErrors[0]}`);
            }
            const png = await page.screenshot({ type: 'png' });
            if (!ff.stdin.write(png)) {
              await new Promise<void>((res) => ff.stdin.once('drain', res));
            }
          }
          ff.stdin.end();
        } catch (err) {
          ff.kill('SIGKILL');
          reject(err);
        }
      })();
    });
  } finally {
    await browser.close();
  }
}

export async function muxScenePreview(params: {
  videoPath: string;
  audioPath: string;
  outMp4Path: string;
  durationSec: number;
}): Promise<void> {
  await execFileAsync('ffmpeg', [
    '-y',
    '-stream_loop',
    '-1',
    '-i',
    params.videoPath,
    '-i',
    params.audioPath,
    '-t',
    params.durationSec.toFixed(2),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-shortest',
    params.outMp4Path,
  ]);
}

function formatSrtTimestamp(seconds: number): string {
  const msTotal = Math.max(0, Math.round(seconds * 1000));
  const hrs = Math.floor(msTotal / 3600000);
  const mins = Math.floor((msTotal % 3600000) / 60000);
  const secs = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function splitCaptionChunks(text: string, maxChars = 46): string[] {
  const words = text.trim().split(/\s+/);
  const chunks: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > maxChars && current) {
      chunks.push(current.trim());
      current = word;
    } else {
      current = (current + ' ' + word).trim();
    }
  }
  if (current) chunks.push(current.trim());
  return chunks.length > 0 ? chunks : [''];
}

export function buildSrtFromScenes(scenes: SceneItem[], outSrtPath: string): void {
  let cursor = 0;
  let cueIndex = 1;
  const lines: string[] = [];

  for (const scene of scenes) {
    const dur = scene.audioDurationSec ?? scene.durationSec;
    const chunks = splitCaptionChunks(scene.narration);
    const totalChars = chunks.reduce((s, c) => s + Math.max(1, c.length), 0);

    let localCursor = cursor;
    for (const chunk of chunks) {
      const share = (Math.max(1, chunk.length) / totalChars) * dur;
      const start = localCursor;
      const end = localCursor + share;
      lines.push(
        `${cueIndex}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${chunk}\n`,
      );
      cueIndex += 1;
      localCursor = end;
    }
    cursor += dur;
  }

  fs.writeFileSync(outSrtPath, lines.join('\n'), 'utf-8');
}

export async function stitchFinalVideo(params: {
  projectDir: string;
  scenes: SceneItem[];
  srtPath: string;
  outMp4Path: string;
  subtitlesEnabled: boolean;
  aspectRatio: AspectRatio;
}): Promise<void> {
  const width = params.aspectRatio === '16:9' ? 1280 : 720;
  const height = params.aspectRatio === '16:9' ? 720 : 1280;
  const normalizedClips: string[] = [];

  // Normalize every scene (video timed to exact audio length + AAC audio)
  for (let i = 0; i < params.scenes.length; i++) {
    const scene = params.scenes[i];
    if (!scene.videoClipFile || !scene.audioFile) {
      throw new Error(`Scene ${i + 1} is missing video clip or voiceover audio.`);
    }
    const vPath = path.join(params.projectDir, scene.videoClipFile);
    const aPath = path.join(params.projectDir, scene.audioFile);
    const dur = scene.audioDurationSec ?? scene.durationSec;
    const normPath = path.join(params.projectDir, `_norm_${i}.mp4`);

    await execFileAsync('ffmpeg', [
      '-y',
      '-stream_loop',
      '-1',
      '-i',
      vPath,
      '-i',
      aPath,
      '-t',
      dur.toFixed(2),
      '-vf',
      `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p`,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-c:a',
      'aac',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-b:a',
      '192k',
      '-shortest',
      normPath,
    ]);
    normalizedClips.push(normPath);
  }

  const concatListPath = path.join(params.projectDir, '_concat.txt');
  fs.writeFileSync(
    concatListPath,
    normalizedClips.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'),
    'utf-8',
  );

  const stitchedRawPath = path.join(params.projectDir, '_stitched_raw.mp4');
  await execFileAsync('ffmpeg', [
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    concatListPath,
    '-c',
    'copy',
    stitchedRawPath,
  ]);

  if (params.subtitlesEnabled && fs.existsSync(params.srtPath)) {
    const escapedSrt = params.srtPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    const marginV = params.aspectRatio === '9:16' ? 90 : 38;
    const fontSize = params.aspectRatio === '9:16' ? 18 : 22;
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      stitchedRawPath,
      '-vf',
      `subtitles='${escapedSrt}':force_style='FontName=Arial,FontSize=${fontSize},PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BackColour=&H80000000,BorderStyle=3,Outline=1,MarginV=${marginV}'`,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-c:a',
      'copy',
      params.outMp4Path,
    ]);
  } else {
    fs.copyFileSync(stitchedRawPath, params.outMp4Path);
  }

  // Clean temp normalization artifacts
  for (const temp of [...normalizedClips, concatListPath, stitchedRawPath]) {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}
