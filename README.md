# SiSHUB 訂單採購系統 (Sales & Procurement System)

網頁版的報價單 / 採購單系統，取代原本的桌面版 `app.py`。

- **前端**：純 HTML / JavaScript，部署在 GitHub Pages（不需要 build）
- **資料庫與登入**：Supabase（產品、訂單、單號、設定都存在雲端，多人多裝置共用）
- **Word 輸出**：在瀏覽器產生 `.docx`，版面與原系統相同

## 功能

| 頁面 | 說明 |
|---|---|
| 📋 報價單 | 選產品、調整數量/單價/備註，USD 為英文版，RMB / NTD 為中文版。不顯示成本。 |
| 📦 採購單 | 以 RMB 成本計價，顯示成本彙總、預估售價（USD）與毛利率。 |
| 🗂 訂單紀錄 | 所有已開立的單據，可改狀態（已開立/已確認/已完成/已取消）、重新下載 Word、複製成新單、匯出 CSV。 |
| 🏷 產品 | 產品清單；管理員可新增 / 編輯 / 刪除、匯入或匯出 Excel（成本報價表格式）。 |
| ⚙ 設定 | （管理員）公司資訊、Logo、簽名人、匯率、使用者權限。 |

單號為每日流水號：報價單 `Q2026-12-12-001`、採購單 `B2026-12-12-001`（台北時間），由資料庫產生，多人同時開單也不會重號。

## 帳號與權限

1. 第一位在系統「建立帳號」並登入的人，自動成為 **管理員**。
2. 其他同事：自己先「建立帳號」（並到信箱點確認信），再由管理員在 **設定 → 使用者** 加入他的 Email。
3. 沒被加入的帳號登入後只會看到「帳號尚未授權」，讀不到任何資料。

資料權限由 Supabase Row Level Security 控制；網頁中的 publishable key 是公開金鑰，本身不能讀取任何資料。

## 檔案

```
index.html          主頁面
css/style.css       樣式
js/app.js           登入、頁籤
js/builder.js       報價單 / 採購單編輯
js/history.js       訂單紀錄
js/admin.js         產品、設定、使用者
js/docx-export.js   Word 產生
js/config.js        Supabase 連線設定
supabase/schema.sql 資料庫結構（備份用）
```

## 本機測試

```
python -m http.server 8765
```
然後開 http://localhost:8765
