# HEX COMMAND の音声操作

[ゲーム](https://okuyamashin.github.io/game002/hex-pipe/)を開き、「音声操作」から「マイク開始」を押します。「ゲーム専用」の初回起動時に約47 MBのデータを読み込みます。マイクの使用を許可し、緑のランプが点いたら英語で一つずつ話してください。

- 「Gun Alpha One」「Cannon Bravo Two」「Laser Charlie Three」で設置します。位置は Alpha から Echo、番号は One から Four です。
- 「Upgrade Alpha One」「Sell Delta Four」で強化・売却します。
- 「Start wave」で開始し、「Normal」「Double」「Triple」で速度を変えます。
- 「Pause」で一時停止、「Resume」または「Continue」で再開、「Stop listening」でマイクを停止します。

「ゲーム専用」は、マイク入力を端末内で処理します。ゲームの命令に語彙を絞っているため、会話や環境音を命令と誤認する可能性があります。「例文・声」で「ブラウザ」認識に変更できます。ブラウザ認識では音声が外部に送信される場合があります。

## ローカル起動

このディレクトリで次のコマンドを実行し、[ローカル版](http://127.0.0.1:8765/)を開きます。

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

## 使用ライブラリとモデル

以下のファイルは `voice-assets/` に同梱しています。再取得する場合のみ `python3 setup_voice.py` を実行してください。ダウンロード後に SHA-256 を照合します。

- [vosk-browser 0.0.8](https://github.com/ccoreilly/vosk-browser) — Ciaran O'Reilly、Apache-2.0
- [vosk-model-small-en-us-0.15](https://alphacephei.com/vosk/models) — Copyright 2020 Alpha Cephei Inc、Apache-2.0。ブラウザで読み込むため、配布 ZIP の内容を tar.gz に詰め替えます。
