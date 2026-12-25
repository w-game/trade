# 給接手的 AI：這個 repo 只放「上線用的成品」

- `index.html` 和所有 `.js` 都是壓過的成品（沒有註解、函式裡的變數名被縮短）。**不要直接改這些檔**，改了下次發版會被蓋掉。
- 看得懂的原始碼放在私有的後端 repo，分支 `game-src`（`index.html`、`pixel.js`、`meta.js`、`lobby.js`、`s3.js`、`lp.js`、`fate.js`、`cup.js`、完整的 README、`tools/build_public.mjs`）。
- 改版流程：在 `game-src` 改 → `node tools/build_public.mjs <原始碼資料夾> <這個 repo 的資料夾>` → 本機測過 → 兩邊各自 commit、push。
- `version.json`、`data/`、`img/`、`fonts/`、`tools/`（每天自動補關卡用的）直接在這個 repo 改就好。
- 拿不到私有 repo 的話先停下來問旺來，不要拿壓過的檔案硬改。
- 2026-12-26 這個 repo 的舊紀錄清掉了，從一個全新的 commit 重新開始。**以前抓下來的舊資料夾不要再推上來**（會把舊紀錄帶回來），請重新 clone。發版只推 `main`，不要開分支放看得懂的原始碼。
