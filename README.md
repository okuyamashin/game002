# game002

ブラウザで動く小さなデモ置き場です。どれもビルド不要の HTML 1 枚で、ブラウザで開けばそのまま動きます。

トップページ [`index.html`](index.html) から各デモに飛べます。

## デモ一覧

### ワイヤーフレーム・シェイプトウィーン (`wire-tween/`)

細い線だけで描いた立体（正四面体、正八面体、立方体、正二十面体、正十二面体、ジオデシック球）が、線分を組み替えながら次の形へなめらかに変形します。Canvas 2D で描画しています。

- [`wire-tween/index.html`](wire-tween/index.html): 本体。ドラッグで回転、クリックかスペースキーで次の形へ。
- [`wire-tween/bench.html`](wire-tween/bench.html): 負荷テスト。線の本数を増やしながら Canvas 2D と WebGL の fps を比べます。

### 鈴鹿ワイヤーフレーム・オンボード (`suzuka-wire/`)

鈴鹿サーキットをワイヤーフレームで再現し、オンボード視点で周回するデモです。three.js (r128, cdnjs から読み込み) を使っています。

- [`suzuka-wire/index.html`](suzuka-wire/index.html): 本体。マシン (F1 / GT500 / 市販車)、視点 (オンボード / 後方 / 俯瞰)、再生速度、音量を切り替えられます。高低差とバンクは 4 倍に強調して表示し、路面は半透明の面で描いています。ドラッグで回転、ホイールかピンチで拡大。
- **プレイモード (ワンボタン)**: モードを「プレイ」にすると、ボタン 1 つで走れます。押している間はアクセル、離すとブレーキ。ハンドル操作はなく、コースアウトもしません。
  - 路面の赤いゲートで離し、緑のゲートで押します。画面下のレーンにも同じタイミングが流れてきて、PERFECT / GREAT / GOOD / MISS とコンボで判定します。
  - コーナーに速すぎる速度で入るとスリップして減速するだけです (速すぎるほど大きく減速)。
  - 右上に理想ラップ (観戦モードと同じ速度モデル) との差を表示します。合図どおりに操作するとほぼ理想ラップ (+0.5 秒前後) になります。
  - 音: Web Audio で合成したエンジン音 (速度・ギア・アクセルに連動) と判定音・スリップ音。外部ファイルは使いません。音量スライダーとミュートつき (設定はブラウザに保存)。
  - 操作: Space / ↑ / Z キー、画面の「アクセル」ボタン、または画面タップ。P か Esc で一時停止。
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

## シェア画像 (OGP)

X などで URL を貼ったときに出るカード画像を各ページに設定しています (`og:image` と `twitter:card=summary_large_image`)。画像は 1200×630 の PNG です。

- トップ: [`og.png`](og.png)
- 鈴鹿: [`suzuka-wire/og.png`](suzuka-wire/og.png)
- シェイプトウィーン (負荷テストも共用): [`wire-tween/og.png`](wire-tween/og.png)

メタタグの URL は `https://okuyamashin.github.io/game002/` を前提にした絶対 URL です。公開先を変えたときは各 HTML の `og:url` / `og:image` / `twitter:image` も直してください (鈴鹿は `tpl.html` を直して `build.py`)。

## 開き方

- ファイルをダウンロードして、各 `index.html` をブラウザで開くだけで動きます (鈴鹿はネット接続が必要です。three.js を CDN から読み込むため)。
- GitHub Pages を有効にすれば (Settings → Pages → Branch: `main` / root)、`https://okuyamashin.github.io/game002/` で公開できます。
