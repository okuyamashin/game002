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

- [`suzuka-wire/index.html`](suzuka-wire/index.html): 本体。マシン (F1 / GT500 / 市販車)、視点 (オンボード / 後方 / 俯瞰)、再生速度、起伏強調を切り替えられます。ドラッグで回転、ホイールかピンチで拡大。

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

## 開き方

- ファイルをダウンロードして、各 `index.html` をブラウザで開くだけで動きます (鈴鹿はネット接続が必要です。three.js を CDN から読み込むため)。
- GitHub Pages を有効にすれば (Settings → Pages → Branch: `main` / root)、`https://okuyamashin.github.io/game002/` で公開できます。
