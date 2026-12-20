# Meta App Review 重送錄影腳本 v3（端對端發布）

> 目標權限：pages_manage_posts、instagram_content_publish
> 審查人員要求：在 App 內寫好並發布貼文 → 打開 Facebook／Instagram 客戶端 → 看到同一篇貼文，文案與素材一致。
> 建議總長：4〜6 分鐘｜1080p｜可分兩支影片（FB 一支、IG 一支），各自上傳到對應權限。

---

## 拍攝前準備

1. **準備一份測試素材**：一支短直式影片，或一張圖片。檔名例：`review-demo.mp4`。
2. **準備一句好辨識的文案**，FB 和 IG 用同一句，方便審查人員核對：
   `PuffinPuff App Review demo – 2026-12-xx #puffinpuff`
3. **先在 PuffinPuff 移除 Meta 帳號**，讓錄影能從頭拍到登入流程。
4. 瀏覽器先登出 Facebook，或換成無痕視窗當預設瀏覽器，這樣才會出現完整的登入和授權畫面。
5. 手機準備好 FB 和 IG App，登入測試的粉專和 IG 商業帳號。用手機螢幕錄影，或用 Instagram／Facebook 網頁版也可以。
6. 確認 Named Tunnel 已啟用（IG 發布需要）。
7. 加字幕的方式：錄完在剪輯軟體加上英文字幕，或錄影時在畫面上方放一個寫著字幕的記事本視窗。

---

## 鏡頭表

| # | 畫面（要拍什麼） | 英文字幕（照貼） | 秒數 |
|---|---|---|---|
| 1 | 開場：PuffinPuff 主畫面 | `PuffinPuff is a desktop app that lets a creator publish one video/image to their own Facebook Page and Instagram Business account.` | 6 |
| 2 | 說明介面語言 | `The app UI is in Traditional Chinese. English captions explain each step.` | 4 |
| 3 | 進「帳號」頁，指向 Facebook／Instagram 卡片的「連結」按鈕 | `Step 1: Connect a Meta account. Click "連結 / Connect".` | 5 |
| 4 | 瀏覽器跳出 Facebook 登入頁，輸入帳號密碼（密碼可遮掉） | `Meta Login: the user signs in with Facebook.` | 8 |
| 5 | 授權畫面：選粉專、選 IG 帳號，**權限清單要展開讓人看到** | `The user chooses which Page and Instagram account to share, and grants pages_manage_posts and instagram_content_publish.` | 10 |
| 6 | 按「繼續／允許」，回到 App，帳號卡片顯示粉專名稱和 @IG 帳號 | `Login complete. The Page and the Instagram account now appear in the app.` | 6 |
| 7 | 進「發布」頁，選素材檔 `review-demo.mp4` | `Step 2: Choose the media file to publish.` | 5 |
| 8 | 貼上文案 | `Type the caption: "PuffinPuff App Review demo – 2026-12-xx #puffinpuff"` | 6 |
| 9 | 勾選 Facebook 粉專 | `Select the Facebook Page as a destination (uses pages_manage_posts).` | 4 |
| 10 | 勾選 IG 帳號（選單會顯示暱稱） | `Select the Instagram Business account (uses instagram_content_publish).` | 4 |
| 11 | 按「發布」，畫面停在進度條 | `Click "發布 / Publish". The app uploads the media through the Graph API.` | 依實際 |
| 12 | 兩個平台都顯示成功和貼文連結 | `Published successfully to Facebook and Instagram.` | 5 |
| 13 | **切到 Facebook（手機 App 或網頁），打開該粉專** | `Step 3: Open the Facebook app and go to the Page.` | 6 |
| 14 | 點開最新貼文，畫面停 5 秒，對準文案和影片 | `The same post is live on the Page. Caption and media match what was submitted.` | 8 |
| 15 | **切到 Instagram App，打開該 IG 帳號個人頁** | `Step 4: Open the Instagram app and go to the linked account.` | 6 |
| 16 | 點開最新貼文／Reels，畫面停 5 秒，對準文案 | `The same post is live on Instagram. Caption and media match what was submitted.` | 8 |
| 17 | 回到 PuffinPuff 結尾 | `End of demo. The app only publishes content the user creates and chooses, to accounts the user owns.` | 5 |

---

## 錄影注意事項

- 第 5、14、16 鏡是審查重點，**每一鏡至少停 5 秒**，不要快轉。
- 文案在 App 裡和在 FB／IG 上都要清楚看得到同一句。
- 密碼、Token、client secret 一律不要入鏡（可以打馬賽克）。
- 如果要分兩支影片：FB 片拍 1〜14 + 17；IG 片拍 1〜12 + 15〜17。

---

## 重送時「使用情形說明」要補的一句（英文，貼到兩個權限的說明欄）

> The screencast shows the full flow: Meta Login and permission grant, composing a caption and selecting media inside PuffinPuff, publishing, and then opening the Facebook / Instagram client to show the same post live on the linked Page / Instagram account with matching caption and media. The app UI is in Traditional Chinese; English captions are added to explain each step.

---

## 錄完之後

把影片檔丟給我，我抽影格檢查第 5、14、16 鏡有沒有拍到位，沒問題再上傳到 Meta 重送。
