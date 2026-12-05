// Frame-by-frame music-video export (optional). Smoother than the in-page webm recorder.
// Usage:
//   npm i -D playwright && npx playwright install chromium
//   node suzuka-wire/record.mjs --audio song.wav [--cues cues.txt] [--fps 30] [--car f1|gt|road] [--out suzuka-mv.mp4] [--debug]
// Needs ffmpeg. cues.txt is the page's cue sheet pasted as text (default: the built-in sheet).
// Output: 1920x1080 with only the lyric line and corner name on screen (add --debug to keep the full HUD).
import { chromium } from 'playwright';
import { readFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const fps = +arg('fps', 30), car = arg('car', 'f1'), out = arg('out', 'suzuka-mv.mp4'), audio = arg('audio'), cuesFile = arg('cues');
const debug = process.argv.includes('--debug');
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, '.frames'); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);

const MV_CSS = `
body.clean #lyr{display:block!important;bottom:84px;width:1500px}
body.clean #lyn,body.clean #lyx{display:none}
body.clean #lyt{font:800 50px/1.2 'Inter Display','Inter','Noto Sans',sans-serif;text-shadow:0 0 18px #000,0 0 6px #000,0 0 2px #000}
body.clean #spd{display:block!important;right:56px;bottom:52px;left:auto;top:auto}
body.clean #spd .n,body.clean #spd .v,body.clean #spd .u{display:none}
  body.clean #spd .c{font:700 26px 'Inter Display','Inter','Noto Sans',sans-serif;letter-spacing:.04em;text-transform:uppercase;opacity:.85}`;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto(pathToFileURL(path.join(here, 'index.html')).href);
await page.waitForFunction(() => window.SUZUKA);
await page.evaluate(([car, cues, css]) => {
  document.querySelector(`#car button[data-v="${car}"]`).click();
  document.querySelector('#mode button[data-v="video"]').click();
  if (cues) { document.getElementById('vcue').value = cues; document.getElementById('vapply').click(); }
  if (css) { const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st); }
  if (css !== null) { SUZUKA.clean(true); document.body.classList.add('rec'); dispatchEvent(new Event('resize')); }
}, [car, cuesFile ? readFileSync(cuesFile, 'utf8') : null, debug ? null : MV_CSS]);
let dur = await page.evaluate(() => SUZUKA.duration());
if (audio) dur = +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', audio]).toString();
const n = Math.ceil(dur * fps);
for (let f = 0; f < n; f++) {
  await page.evaluate(t => SUZUKA.seek(t), f / fps);
  await page.screenshot({ path: path.join(dir, String(f).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 92 });
  if (f % fps === 0) process.stdout.write(`\r${(f / fps).toFixed(0)} / ${dur.toFixed(0)} s`);
}
await browser.close();
const ff = ['-y', '-framerate', String(fps), '-i', path.join(dir, '%05d.jpg')];
if (audio) ff.push('-i', audio, '-shortest', '-c:a', 'aac', '-b:a', '256k');
ff.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-movflags', '+faststart', out);
execFileSync('ffmpeg', ff, { stdio: 'inherit' });
console.log('\nWrote', out);
