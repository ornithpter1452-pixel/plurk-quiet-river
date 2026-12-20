# Plurk Quiet River

Plurk Quiet River 是一款 Chrome 擴充功能，在自己的噗浪河道加入「互相關注」開關，讓使用者專注瀏覽好友及互關帳號的近況，無須變更原有的社交關係。

## Features

- 一鍵切換好友、互關及自己的原創噗文，排除單向關注的其他帳號、轉噗與匿名噗。
- 保留噗浪原生橫向排版、時間軸、貼文互動及無限捲動。
- 自動同步好友、粉絲及關注名單，並於 Chrome 本機保存。
- 不需要額外申請 API Key 或 OAuth 授權。
- 篩選模式可隨時關閉，恢復完整河道。
- 超過伺服器保留範圍（約 10 天）時，可按需從互關朋友的個人河道讀取更早的噗（每次 20 天，有請求上限與暫停）。
- 進階管理：河道排除名單（只隱藏噗文，不改變社交關係）、追蹤管理（完整關注名單、互關／單向統計、批次解除追蹤）。


## Problem & Solution

噗浪採用動態橫向河道，直接以 CSS 隱藏貼文容易留下空白，而且會影響原生分頁。若篩選後的噗文數量不足以形成可捲動區域，下一批資料也可能無法自動載入。

本專案保留網站原有的資料取得與排版流程，只在資料進入原生渲染器之前加入作者篩選，並於需要時觸發原生後續載入。

| 技術挑戰 | 解決方式 |
| --- | --- |
| 名單由 JavaScript 動態渲染，靜態 HTML 缺少資料 | 以背景分頁載入原生名單頁，讀取渲染後的 DOM |
| CSS 隱藏造成河道空白 | 在 `PlurkTimeline._addPlurks()` 階段篩選貼文，由原生引擎重新排列 |
| 篩選後貼文太少，無法觸發無限捲動 | 檢查河道可捲動寬度，利用原生載入機制有限補載 |
| 篩選開關依賴重新整理 | 觸發原生篩選標籤，利用既有資料池重新排版 |
| 初始化時名單尚未就緒 | 等待本機名單並設定逾時，避免阻塞原生河道 |

## Architecture

基於 Chrome Manifest V3，將名單管理、資料篩選及原生河道控制分離。

```mermaid
flowchart TD
    A["噗浪原生好友 / 粉絲 / 關注頁面"] --> B["Background service worker + DOM reader"]
    B --> C["Chrome 本機儲存<br/>帳號與名單"]
    P["Popup 設定介面"] <--> C
    C --> D["Content script / ISOLATED world"]
    D -->|"同頁 DOM event：允許的作者 ID"| E["Timeline hook / MAIN world"]
    F["噗浪原生 API 或快取資料池"] --> E
    E --> G["PlurkTimeline._addPlurks()"]
    G --> H["原生 TimelineHolder / 橫向排版"]
```

| 模組 | 職責 |
| --- | --- |
| `manifest.json` | 擴充功能設定、網站範圍及注入時機 |
| `popup.*` | 帳號設定、名單狀態、更新與清除 |
| `background.js` | 本機狀態管理、名單同步 |
| `native-tabs.js`、`native.js`、`reader.js` | 背景分頁及原生名單 DOM 讀取 |
| `core.js` | 帳號辨識、ID 正規化及互關集合 |
| `content.js`、`bridge.js` | 河道操作及跨執行環境的資料交接 |
| `timeline-hook.js` | 原生渲染入口包裝、重排、補載及較早互關噗 |
| `api-sync.js` | 透過噗浪名單頁使用的請求讀取好友、粉絲 |
| `advanced.js` | 進階管理畫面 |
| `follow-recorder.js`、`recorder-relay.js` | 學習原生解除追蹤請求的格式 |

### 1. Relationship filtering

以穩定的使用者 ID 建立允許顯示的作者集合：

```text
Allowed = Friends ∪ (Fans ∩ Following) ∪ {Self}
```

透過 `Set` 進行成員判斷，配合 `owner_id`、`replurker_id` 及匿名標記篩選。以下為簡化邏輯：

```js
function isVisible(plurk, allowedIds) {
    return allowedIds.has(String(plurk.owner_id))
        && plurk.replurker_id == null
        && !plurk.anonymous;
}
```

### 2. Native timeline integration

噗浪原生河道透過 `addPlurks()` 管理加入佇列與 jQuery Deferred，再由 `_addPlurks()` 建立資料模型、交給原生 holder 排版。

擴充功能以 `document_start` 在 MAIN world 安裝方法包裝，於 `_addPlurks()` 前篩選傳入的貼文集合，保留原方法的 context、callback 與 Deferred。分頁游標、網路請求及貼文元件仍由噗浪管理。

### 3. Bounded pagination & re-rendering

```mermaid
flowchart TD
    A["切換互相關注"] --> B["觸發目前原生篩選標籤重排"]
    B --> C["取得原生資料批次"]
    C --> D["依作者 ID 篩選"]
    D --> E["原生排版完成"]
    E --> F{"可捲動寬度足夠？"}
    F -->|"是"| G["等待正常捲動"]
    F -->|"否"| H{"已到末端或達補載上限？"}
    H -->|"是"| I["停止補載，必要時提供載入更多"]
    H -->|"否"| J["呼叫原生 onScrollEnd(2)"]
    J --> C
```

v0.9.0 起採用有限自動補載策略（目前每輪最多 12 批），到達上限時交由使用者決定是否繼續。名單最多等待 8 秒。

噗浪綜合河道只完整保留最近約 10 天。到達分界點時自動補載停止並顯示提示；按「讀取更早的互關噗」後，插件以名單內每個人的個人河道合併成依時間排序的批次，回應原生的「載入較舊」請求，排版仍由噗浪處理。每次 20 天，最多 2 個同時請求、間隔 0.5 秒，達上限或伺服器回 429 時暫停並倒數。

### 4. Advanced management

**河道排除名單**：`Visible = Allowed − Excluded`，自己的噗不可排除。依帳號、以使用者 ID 存在 `chrome.storage.local` 的 `excluded`，與名單狀態分開，因此更新或清除名單都不影響；切換帳號各自獨立。排除會套用到互相關注河道、自動補載、較早互關噗及即時新噗；正常河道不受影響。

**追蹤管理**
- `lists.following` 只是「粉絲中 `is_following` 為 true」的子集合，不能用來算單向。完整關注名單在自己的河道分頁呼叫 `/Friends/getFollowingByOffset`（已由「關注中」名單頁查證，與好友／粉絲端點同格式）；結果必須包含所有已知的互關帳號才採用，否則改讀原生「關注中」名單頁（有總數可驗證）。只有完整讀取才顯示統計；讀到部分會顯示「只讀到 x / y」。
- 名單顯示頭像與暱稱：好友、粉絲來自 API 回應，關注中名單來自原生名單頁；載入失敗時改顯示帳號首字。
- `互相關注 = 關注 ∩ (粉絲 ∪ 好友)`，`單向 = 其餘`。好友會標示且不可勾選。
- 解除追蹤使用噗浪網頁本身的請求（由網頁實際操作查證）：`POST /v2/user/{id}/follow`，JSON `{"scope":"none"}`，沿用登入狀態、無 token 欄位。官方 API 的 `FriendsFans/setFollowing` 需要 OAuth，因此不使用。
- 備援：若該請求回 404/405（噗浪改版），可按「學習解除追蹤方式」並在噗浪手動取消追蹤一位帳號，插件記錄原生請求格式；只接受「恰好一個欄位是名單內帳號 ID、其餘皆為短常數」的請求。
- 批次解除追蹤在背景執行（關閉 Popup 不中斷）：每次 3 位同時送出、可取消；遇到 429 或連續 3 筆失敗即停止。成功的帳號會從關注與互關名單移除，河道篩選同步更新；失敗者保留原狀。關注名單須在 30 分鐘內讀取。切換篩選時優先利用原生標籤（例如 `#all_plurks`）重排現有資料池，不需整頁重新整理。

## Testing

1. `chrome://extensions` 重新載入，河道按 F5。
2. 排除名單：進階管理 → 勾選一位互關 → 回河道開「互相關注」，該帳號的噗消失；取消勾選即恢復。按「更新名單」或「清除」後回來，勾選仍在。
3. 追蹤管理：先開著自己的河道，按「讀取完整關注名單」，統計應與噗浪「關注中」人數相符（若 API 不可用，會改開背景分頁讀取）。
4. 批次：先選 1 位**測試用**單向帳號 → 解除追蹤 → 確認，進度逐筆更新；完成後到該帳號頁面確認已取消追蹤，再試多位。

## Privacy & Compatibility

- 帳號與名單保存在 Chrome 本機，不使用第三方伺服器、追蹤服務或 OAuth 憑證。
- 不讀取密碼或 Cookie 值，不代替使用者發噗、回應或按讚，也不改變好友關係。
- 唯一會修改帳號的功能是「解除追蹤」，只在使用者勾選並二次確認後執行。
- 進階管理的頭像直接從噗浪自己的頭像伺服器（`avatars.plurk.com`）載入，不帶 referrer；網址依噗浪 API 的規則由 `has_profile_image` 與 `avatar` 版本號組成，只保存網址。
- 僅在同頁的擴充功能與網站執行環境間傳遞篩選所需的作者 ID；該頁自身程式可觀察這類 DOM 事件。

本專案為非官方擴充功能，使用噗浪的內部 JavaScript 方法，網站更新可能造成相容性問題。



參考：[Plurk API 2.0 文件](https://www.plurk.com/API/2/)｜[第三方文件鏡像](https://blog.init.engineer/Plurk-API-Docs/build/)
