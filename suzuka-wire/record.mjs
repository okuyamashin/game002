// コマ送りで動画を書き出すスクリプト (任意)。ブラウザの録画ボタンより確実にカクつきなく出せます。
// 使い方:
//   npm i -D playwright && npx playwright install chromium
//   node suzuka-wire/record.mjs --audio song.wav [--cues cues.txt] [--fps 30] [--car f1|gt|road] [--out lap.mp4]
// 必要: ffmpeg。cues.txt はページの「キュー表」をそのまま貼り付けたテキスト。
import { chromium } from 'playwright';
import { readFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const fps = +arg('fps', 30), car = arg('car', 'f1'), out = arg('out', 'suzuka-lap.mp4'), audio = arg('audio'), cuesFile = arg('cues');
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, '.frames'); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto(pathToFileURL(path.join(here, 'index.html')).href);
await page.waitForFunction(() => window.SUZUKA);
await page.evaluate(([car, cues]) => {
  document.querySelector(`#car button[data-v="${car}"]`).click();
  document.querySelector('#mode button[data-v="video"]').click();
  if (cues) { document.getElementById('vcue').value = cues; document.getElementById('vapply').click(); }
  SUZUKA.clean(true);
}, [car, cuesFile ? readFileSync(cuesFile, 'utf8') : null]);
const dur = await page.evaluate(() => SUZUKA.duration());
const n = Math.ceil(dur * fps);
for (let f = 0; f < n; f++) {
  await page.evaluate(t => SUZUKA.seek(t), f / fps);
  await page.locator('#gl').screenshot({ path: path.join(dir, String(f).padStart(5, '0') + '.png') });
  if (f % fps === 0) process.stdout.write(`\r${(f / fps).toFixed(0)} / ${dur.toFixed(0)} 秒`);
}
await browser.close();
const ff = ['-y', '-framerate', String(fps), '-i', path.join(dir, '%05d.png')];
if (audio) ff.push('-i', audio, '-shortest', '-c:a', 'aac', '-b:a', '256k');
ff.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', out);
execFileSync('ffmpeg', ff, { stdio: 'inherit' });
console.log('\n書き出し:', out);
