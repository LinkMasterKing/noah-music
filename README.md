# Noah Music

播放你電腦裡的音樂。選一個資料夾，歌曲、專輯、歌手、類型、歌詞、播放紀錄都在本機整理好，不上傳任何檔案。可以安裝成 App（PWA），離線也能用。

## 功能

- 媒體庫：歌曲、專輯、歌手、類型、資料夾、播放清單，依播放紀錄產生首頁推薦與合輯
- 播放頁：擠壓／滑動等換歌動畫、同步歌詞、待播清單、條紋玻璃／微光／星塵等動態背景
- 等化器（10 段＋自動防破音）、速度與音調、交叉淡入淡出、睡眠計時
- 原生解碼不了的格式（APE、WMA…）改用 ffmpeg.wasm 轉檔播放
- Material You 配色：跟著專輯封面，或自選固定顏色

## 使用

開啟網站後按「選擇音樂資料夾」。用 Chrome 或 Edge 會記住資料夾，下次開啟自動重新掃描。網址列右側的安裝圖示（或設定頁的「安裝 Noah Music」）可以把它裝成 App；裝好之後，在檔案總管對音訊檔按右鍵也能選「用 Noah Music 開啟」。

## 開發

```
src/        原始碼（tags / core / library / player / ui 各一支 JS，外加 shell.html 版面與樣式）
public/     PWA 檔案：manifest、service worker、圖示
tools/      build.py 內嵌成單一 HTML；pwa.py 產出 docs/
docs/       建置結果，GitHub Pages 從這裡發布
```

改完 `src/` 後執行：

```
python3 tools/pwa.py
```

本機預覽：`python3 -m http.server -d docs 8000`，開 http://localhost:8000 。
