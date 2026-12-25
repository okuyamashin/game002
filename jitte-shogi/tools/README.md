`build-kifu.js` が棋譜の検査・開始局面選び・基準の勝率の測定をまとめて行い、`../kifu.js` を書き出します。
AI (`../engine.js` の `LEVELS` や評価) を変えたら `node jitte-shogi/tools/build-kifu.js --all` で測り直してください。

`og.html` は共有カード (`../og.png`) の元です。1200×630 のヘッドレス Chrome で開いて撮ります。
