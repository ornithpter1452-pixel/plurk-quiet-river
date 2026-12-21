# Plurk Quiet River 隱私權政策 / Privacy Policy

**生效日期 / Effective date：2026-12-20**  

[繁體中文](#隱私權政策) | [English](#privacy-policy)

## 隱私權政策

Plurk Quiet River 不設伺服器、不做追蹤或分析：所有資料只在你的瀏覽器內處理與保存，唯一會連線的對象是噗浪本身。以下內容可直接貼到公開頁面，作為商店要求的隱私權政策網址。

生效日期：2026 年 12 月 20 日

### 1. 適用範圍

本政策說明 Chrome 擴充功能「Plurk Quiet River」（以下稱「本插件」）如何處理資料。本插件為非官方工具，與噗浪公司無關。

### 2. 本插件會讀取的資料

|   |   |   |
|---|---|---|
|資料|來源|用途|
|你輸入的噗浪帳號名稱|設定畫面|辨認哪一條是你自己的河道|
|你的噗浪使用者 ID|噗浪頁面或名單回應|讀取你的名單、確認登入帳號一致|
|好友、粉絲、關注中名單：使用者 ID、帳號、暱稱、頭像網址、是否回追|噗浪名單頁使用的請求（`/Friends/get…ByOffset`）|計算好友與互相關注、顯示進階管理名單|
|河道上的噗文資料|噗浪河道本身|在頁面內判斷作者是否在名單中，只用來決定顯示或隱藏|
|名單內使用者的個人河道|噗浪的河道請求|你按「讀取更早的互關噗」或使用自訂河道時，合併顯示這些人的噗|
|自訂河道：名稱、成員的使用者 ID、帳號、暱稱、頭像網址|你在進階管理中建立|切換河道時只顯示你挑選的成員的噗|
|河道排除名單：使用者 ID 與帳號|你在進階管理中勾選|在互相關注河道隱藏這些帳號的噗|
|匯出的設定檔：河道排除名單與自訂河道|你按「匯出設定」時產生，下載到你的電腦|換電腦或重裝插件後重新匯入|

噗文內容不會被保存或傳送。

### 3. 資料保存位置

- 帳號、名單、河道排除名單、自訂河道、解除追蹤的執行結果：保存在瀏覽器的擴充功能本機儲存空間（`chrome.storage.local`）。
- 河道篩選的開關、目前選擇的閱讀模式與讀取暫停時間：保存在噗浪分頁的 sessionStorage，關閉分頁即清除。
- 本插件沒有自己的伺服器，任何資料都不會上傳到開發者或第三方。

你在進階管理按「匯出設定」時，河道排除名單與自訂河道會存成一個 JSON 檔，直接下載到你的電腦；「匯入設定」也只在瀏覽器內讀取你選的檔案。檔案由你自行保管，本插件不會上傳或另存副本，也只有插件自己的頁面能執行匯出與匯入。

### 4. 網路連線

- 本插件只連線到 `www.plurk.com`，並沿用你在瀏覽器中已登入的狀態，不使用 API 金鑰或 OAuth。
- 進階管理的頭像圖片直接從噗浪的頭像伺服器 `avatars.plurk.com` 載入，不附帶來源網址（referrer）。
- 名單讀取失敗時，本插件會暫時在背景開啟噗浪名單頁讀取，完成後自動關閉。
- 本插件不使用任何分析、廣告或追蹤服務。

### 5. 本插件不會做的事

- 不讀取密碼、Cookie 內容或私訊。
- 不代替你發噗、回應、按讚或分享。
- 不改變好友關係，也不封鎖任何人。
- 不出售、出租或轉讓任何資料，也不將資料用於本插件功能以外的目的。

### 6. 會修改帳號的功能：解除追蹤

解除追蹤是唯一會修改你噗浪帳號的功能。只有在你於進階管理中勾選帳號並按下確認後，本插件才會透過噗浪網頁本身使用的請求取消追蹤。插件無法自動復原，好友關係不受影響。

### 7. 同一頁面內的資料交換

為了在噗浪原生河道中篩選，本插件會在同一個噗浪分頁內，以頁面事件把允許顯示的使用者 ID 交給河道程式。這些事件只存在於該分頁，噗浪頁面本身的程式理論上可以看到，但不會離開你的瀏覽器。

### 8. 你的控制權

- 在設定畫面按「清除」可刪除已同步的名單。
- 在河道排除名單取消勾選即可移除排除設定；自訂河道可在進階管理中刪除；也可隨時匯出設定檔備份，或匯入到另一台電腦。
- 移除本插件時，瀏覽器會一併刪除它保存的所有本機資料。

### 9. 政策變更

本政策若有變更，會更新本頁並修改生效日期。


### 10. 聯絡方式

如有任何隱私權相關疑問，請聯絡： **ornithpter1452@gmail.com**.

---

## Privacy Policy

Plurk Quiet River does not operate its own servers or use advertising, tracking, or analytics services. Data is processed and stored within your browser. The extension's network connections are used only to interact with Plurk services.

### 1. Scope

This policy explains how the Plurk Quiet River Chrome extension (the “extension”) handles data. It is an unofficial tool and is not affiliated with Plurk.

### 2. Data accessed by the extension

| Data | Source | Purpose |
| --- | --- | --- |
| Plurk username entered by you | Extension settings | Identify your own timeline |
| Your Plurk user ID | Plurk pages or list responses | Retrieve lists and verify the signed-in account |
| Friends, fans, and following lists (user IDs, usernames, display names, avatar URLs, and follow-back status) | Requests used by Plurk's list pages (`/Friends/get…ByOffset`) | Identify friends and mutual follows and display advanced management lists |
| Timeline post data | Plurk timeline | Determine whether authors meet the filtering criteria and show or hide posts |
| Individual timelines of users on the lists | Plurk timeline requests | Merge and display older posts when you request older mutual-follow posts |

The extension does not persistently store post content or transmit it to the developer or third parties. Debug records contain only post IDs, author IDs, and timestamps in page memory and disappear when the page is refreshed.

### 3. Data storage

- Account information, lists, timeline exclusions, and unfollow operation results are stored in the browser's local extension storage (`chrome.storage.local`).
- The mutual-follow filter state and loading pause time are stored in the Plurk tab's `sessionStorage` and cleared when the tab is closed.
- The extension has no servers of its own and does not upload data to the developer or third parties.

### 4. Network connections

- The extension connects to `www.plurk.com` using your existing signed-in browser session. It does not use API keys or OAuth.
- Avatars in advanced management are loaded directly from Plurk's avatar server, `avatars.plurk.com`, without a referrer.
- If list retrieval fails, the extension temporarily opens a Plurk list page in a background tab and closes it automatically after retrieval.
- The extension does not use analytics, advertising, or tracking services.

### 5. What the extension does not do

- Read passwords, cookie contents, or private messages.
- Publish posts, reply, like, or share on your behalf.
- Modify friendships or block users.
- Sell, rent, or transfer data, or use it for purposes unrelated to the extension's functionality.

### 6. Account-modifying functionality: unfollowing

Unfollowing is the only extension feature that modifies social relationships on your Plurk account. The extension sends unfollow requests using the same requests used by Plurk's website only after you select accounts and confirm the action in advanced management.

The extension cannot automatically undo this action. Friendships are unaffected.

### 7. Data exchange within a page

To filter Plurk's native timeline, the extension passes the user IDs permitted by the filter to the timeline script through page events within the same Plurk tab.

These events exist within that tab and may be accessible to scripts running on the Plurk page. The extension does not use these events to transmit data to external servers.

### 8. Your controls

- Select “Clear” in the extension settings to delete synchronized lists.
- Uncheck an account in the timeline exclusion list to remove its exclusion setting.
- Uninstalling the extension removes its local extension storage. Plurk tab session data is cleared when the tab is closed.

### 9. Changes to this policy

Any changes to this policy will be published on this page with an updated effective date.

### 10. Contact

For privacy-related questions, please contact **ornithpter1452@gmail.com**.
