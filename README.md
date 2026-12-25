# game002

ブラウザで遊べるゲームとデモを公開しています。

トップページ [`index.html`](index.html) から各デモに飛べます。

## デモ一覧

### 十手将棋 — 名局を10手だけ預かる (`jitte-shogi/`)

幕末の棋聖・天野宗歩とその対戦相手の将棋から、おまかせまたは一覧で1局選び、**実際に勝った側**を持って途中から 10 手だけ指します。続きは 100 組の AI が終局まで指し、その勝率があなたの成績になる将棋です。

- 収録は100局。難易度は、実戦と同じ手順で 10 手ずつ進めてから AI に託したときの勝率で決めています (高いほどやさしい)。
- 託す相手は「ド素人」「初級者」「中級者」。最善手よりも、誰が指しても勝てる形を残すのがコツです。
- 結果のマスを押すと、その対局を形勢グラフつきで再生できます。結果画面の URL を開き直すと、同じ 100 局が再現されます。
- 将棋のルールと AI は自作 (`engine.js`) で、計算はすべてブラウザ内の Web Worker で行います。`localhost` などウェブサーバー経由で開いてください。
- `node jitte-shogi/tools/build-kifu.js` は、棋譜が全手合法か確かめ、開始局面と基準の勝率を決めて `kifu.js` を書き出します (数分かかります)。
- 棋譜の参照元は[名将会ブログ「天野宗歩研究」](https://sazaemon0.hatenablog.com/archive/category/%E5%A4%A9%E9%87%8E%E5%AE%97%E6%AD%A9%E7%A0%94%E7%A9%B6)です。使っているのは対局者・年・指し手だけです。

[ゲームを開く](https://okuyamashin.github.io/game002/jitte-shogi/) · [くわしい説明](jitte-shogi/README.md)

### WIRE SLASH — 指でなぞって斬る (`slash/`)

Web カメラに映った手を MediaPipe Hands (ブラウザ内で動く手の認識) で追いかけ、人差し指の先を刃にして、下から飛んでくるワイヤーフレームの立体を斬ります。

- 指をすばやく動かしたときだけ斬れます。両手を同時に使えます。
- 立体を落とす、または赤いトゲの玉を斬るとライフが 1 減ります (ライフ 3)。ひと振りで 3 個以上斬るとコンボボーナス。
- START / RETRY は指を円の上に 0.8 秒置くと押せます (クリックでも可)。
- カメラなしでもマウス・タッチで遊べます。
- 認識モデルは CDN (jsDelivr と Google のストレージ) から読み込むのでネット接続が必要です。カメラを使うので HTTPS か `localhost` で開いてください。映像は端末の外に送りません。

[ゲームを開く](https://okuyamashin.github.io/game002/slash/)

### HEX COMMAND — タワーディフェンス (`hex-pipe/`)

5つの六角形を結ぶ経路にタワーを配置し、5ウェーブを防ぎます。マウスやタッチのほか、英語の音声やテキストでも操作できます。

[ゲームを開く](https://okuyamashin.github.io/game002/hex-pipe/) · [音声操作とローカル起動](hex-pipe/README.md)

### ワイヤーフレーム・シェイプトウィーン (`wire-tween/`)

細い線だけで描いた立体（正四面体、正八面体、立方体、正二十面体、正十二面体、ジオデシック球）が、線分を組み替えながら次の形へなめらかに変形します。Canvas 2D で描画しています。

- [`wire-tween/index.html`](wire-tween/index.html): 本体。ドラッグで回転、クリックかスペースキーで次の形へ。
- [`wire-tween/bench.html`](wire-tween/bench.html): 負荷テスト。線の本数を増やしながら Canvas 2D と WebGL の fps を比べます。

### 鈴鹿ワイヤーフレーム・オンボード (`suzuka-wire/`)

🎬 MV「ONE LAP, ONE BEAT — SUZUKA」: https://youtu.be/GZ8CTLEZZz0

鈴鹿サーキットをワイヤーフレームで再現し、オンボード視点で周回するデモです。three.js (r128, cdnjs から読み込み) を使っています。

- [`suzuka-wire/index.html`](suzuka-wire/index.html): 本体。マシン (F1 / GT500 / Road car)、視点 (Onboard / Chase / Aerial)、再生速度、音量を切り替えられます。高低差とバンクは 4 倍に強調して表示し、路面は半透明の面で描いています。ドラッグで回転、ホイールかピンチで拡大。
- **プレイモード (ワンボタン)**: モードを「Play」にすると、ボタン 1 つで走れます。押している間はアクセル、離すとブレーキ。ハンドル操作はなく、コースアウトもしません。
  - 路面の赤いゲートで離し、緑のゲートで押します。画面下のレーンにも同じタイミングが流れてきて、PERFECT / GREAT / GOOD / MISS とコンボで判定します。
  - コーナーに速すぎる速度で入るとスリップして減速するだけです (速すぎるほど大きく減速)。
  - 右上に理想ラップ (観戦モードと同じ速度モデル) との差を表示します。合図どおりに操作するとほぼ理想ラップ (+0.5 秒前後) になります。
  - 音: Web Audio で合成したエンジン音 (速度・ギア・アクセルに連動) と判定音・スリップ音。外部ファイルは使いません。音量スライダーとミュートつき (設定はブラウザに保存)。
  - 操作: Space / ↑ / Z キー、画面の「THROTTLE」ボタン、または画面タップ。P か Esc で一時停止。
  - コードはブレーキボタンを足した 2 ボタン操作 (離す = 惰性) にも対応できる形にしてあります (`BUTTONS` 定数)。

> **注意: 近似モデルです。** コースレイアウトは各コーナーの角度と半径から組み立てた近似で、全長を 5,807 m に合わせています。標高 (高低差 約 30 m) と路面バンク角は公開情報をもとにした推定値、速度はコーナー半径と横 G・加減速の上限から計算したモデルで、実測データではありません。

#### 作り方

`index.html` は `tpl.html` の `__TRACK__` を `track.json` の中身で置き換えて作っています。見た目や動きを直したときは `tpl.html` を編集してから次を実行します。

```sh
cd suzuka-wire
python3 build.py
```

コース形状そのものを作り直すときは (numpy と matplotlib が必要です):

```sh
cd suzuka-wire
python3 f3.py      # gen.py / tune.py のコーナー定義から周回が閉じるよう解いて pts2.npy, meta2.json を出力
python3 export.py  # 全長を 5,807 m に合わせ、標高とバンクを付けて track.json を出力
python3 build.py   # tpl.html + track.json → index.html
```

### 動画モード (歌に合わせて1周)

モードを「Video」にすると、曲の秒数とコース上の位置を対応させて1周を再生します (エンジン音なし)。

- 画面の文字は英語です (英語圏向け)。
- 「Song」で音声ファイルを選ぶと、その再生位置に合わせて走ります。
- キュー表は `秒 区間名  # 歌詞` を1行ずつ書きます。区間名は英語 (`Start` `Turn1` `Esses` `Degner1` `HairpinBrake` `Spoon` `130R` `Chicane` `FinalCorner` `Finish` など。日本語名の古いキュー表もそのまま読めます)。区間名を `-` にすると歌詞だけの行です。キューとキューの間は、理想走行の緩急を保ったまま時間だけ伸び縮みさせます。`End` の秒数で止まります。
- 曲を流しながら **K** を押すと、次の行の秒数がその時点に書き換わります (行をクリックするとそこから)。耳で合わせるとき用です。
- **H** で HUD を隠し、「Record (webm)」でキャンバスと曲をまとめて録画します (1920×1080)。claude.ai のアーティファクト内ではダウンロードできないので、GitHub Pages かローカルで開いてください。
- コマ送りでカクつきなく書き出したいときは [`suzuka-wire/record.mjs`](suzuka-wire/record.mjs) (Playwright + ffmpeg) を使います。歌詞とコーナー名だけを重ねた MV 用の見た目で 1920×1080 の mp4 (曲入り) を書き出します。
  ```sh
  node suzuka-wire/record.mjs --audio song.wav --out suzuka-mv.mp4 [--cues cues.txt] [--car f1] [--fps 30]
  ```

### YouTube 用素材 (`suzuka-wire/youtube/`)

MV をアップするときのサムネイル (`thumbnail.png`, 1280×720)、タイトルと説明文 (`youtube.md`)、英語字幕 (`suzuka-one-lap-mv.en.srt`) です。動画本体と音源はリポジトリに入れていません。

### ゴルフ場の実データ・ホール分析 (`golf/`)

OpenStreetMap のコース形状と国土地理院の標高から、小野グランドカントリークラブ (兵庫県、36 ホール) を 3D で再現し、ホールごとの距離・高低差・ドッグレッグ・バンカー・グリーンの傾きを分析します。ホールに沿って飛ぶこともできます。詳しくは [`golf/README.md`](golf/README.md)。

- [`golf/index.html`](golf/index.html): 本体。

## シェア画像 (OGP)

X などで URL を貼ったときに出るカード画像を各ページに設定しています (`og:image` と `twitter:card=summary_large_image`)。画像は 1200×630 の PNG です。

- トップ: [`og.png`](og.png)
- 鈴鹿: [`suzuka-wire/og.png`](suzuka-wire/og.png)
- シェイプトウィーン (負荷テストも共用): [`wire-tween/og.png`](wire-tween/og.png)

メタタグの URL は `https://okuyamashin.github.io/game002/` を前提にした絶対 URL です。公開先を変えたときは各 HTML の `og:url` / `og:image` / `twitter:image` も直してください (鈴鹿は `tpl.html` を直して `build.py`)。

## 開き方

- ファイルをダウンロードして、各 `index.html` をブラウザで開くだけで動きます (鈴鹿はネット接続が必要です。three.js を CDN から読み込むため)。
- GitHub Pages を有効にすれば (Settings → Pages → Branch: `main` / root)、`https://okuyamashin.github.io/game002/` で公開できます。
