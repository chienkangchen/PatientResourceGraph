# 病人資源關聯圖 - 功能說明

## V2 架構（Context-first）

### 檔案結構
`index.html` 依序載入下列腳本（`app.js` 必須最後載入，因為它會啟動 SMART 流程）：

| 檔案 | 職責 |
| --- | --- |
| `js/utils.js` | HTML escape、複製到剪貼簿、Toast 等共用工具 |
| `js/store.js` | `ResourceStore`（byKey / byType / fullUrl / contained / 正反向 Reference 索引）、`LoadStatus`、臨床五大類對照 `CLINICAL_CATEGORIES` |
| `js/reference.js` | 擷取 Reference 欄位路徑並分類為 resolved / contained / missing / external / identifier |
| `js/drawer.js` | 統一 Resource Detail Drawer：`openResourceDrawer(key)`（目前提供 Summary、JSON 頁籤） |
| `js/views.js` | 主畫面切換（病人總覽 / 關聯圖）與資料完整度標籤 |
| `js/overview.js` | P0 Patient Overview |
| `js/patient-switcher.js` | Header 病人切換鈕與搜尋對話框（ID / 姓名 / Identifier、最近查看的病人、重新授權） |
| `app.js` | 資料載入流程（`loadPatient(patientId)`）與既有的關聯圖 |

### 啟動方式與病人切換
- `launch.html` 網址帶 `launch` 參數時為 **EHR launch**，scope 為 `openid fhirUser patient/*.read`，只能檢視 EHR 指定的病人。
- 沒有 `launch` 參數時為 **Provider standalone launch**，scope 為 `openid fhirUser user/*.read launch/patient`；`iss` 預設為內部 SMART launcher，可用 `?iss=` 覆寫。
- 擁有 `user/` 或 `system/` scope 時，可在 App 內以 ID、姓名、Identifier（可輸入 `system|value`）搜尋並切換病人；只有 `patient/` scope 時改提供「重新選擇病人（重新授權）」。
- 未取得病人 context 時會直接開啟病人搜尋；重新整理頁面會沿用目前切換的病人。

### 資料載入
- 優先使用 `Patient/$everything`，自行逐頁處理並保留 Bundle `fullUrl`，上限 20 頁。
- 失敗時改為逐一查詢 Resource Type（每次最多 6 個並行，每個 type 上限 10 頁），並記錄是無權存取（401/403）、伺服器不支援（400/404/405/422）還是載入失敗。
- 達到分頁上限或有載入失敗時，總覽頁與上方標籤都會提示「資料可能不完整」。
- 沒有病人搜尋參數的類型（Organization、Practitioner、Location、Medication 等）會在載入後依 Reference 補抓一層（上限 300 筆），並記錄「不存在」與「無權存取」。
- 總覽頁的「Resource Type 一覽」列出病人實際擁有的每種 Resource Type、筆數與 `meta.profile` 分布；「查看各 Resource Type 查詢結果」列出有資料、查無資料、伺服器不支援、無權存取、依 Reference 補抓的類型。

## 資源篩選動態更新功能

### 功能描述
當用戶在關聯圖中**點擊某個節點**時，右側的**資源篩選面板**會動態更新，只顯示與該節點相關的資源類型。無關的資源篩選項會被完全隱藏。

### 工作流程

#### 1. **選中節點前** 
- 篩選面板顯示所有可用的資源類型
- 常用資源類型預設勾選，其他資源類型不勾選
- 所有複選框都是**啟用狀態**，用戶可以自由選擇

#### 2. **選中節點時**
- 關聯圖會隱藏所有與該節點無關的節點和邊
- 右側**資源篩選面板**自動更新：
  - 🎯 **只顯示**與該節點相關的資源類型
  - 隱藏所有無關的資源類型（完全移除，不佔用空間）
  - 用戶**只能看到該節點擁有的資源**進行篩選
  - 用戶可以在相關資源類型間進行篩選，改變該節點所顯示的資源

#### 3. **取消選中節點時**
- 所有節點和邊恢復可見
- 篩選面板恢復原始狀態：
  - 顯示所有資源類型
  - 常用資源預設勾選
  - 用戶可以再次自由選擇篩選條件

### 使用場景
1. **快速查看特定資源**：點擊診斷節點，立即看到該診斷相關的觀察結果和其他資源
2. **簡化篩選**：自動隱藏無關的資源類型，面板只顯示相關的選項
3. **醫事人員工作流**：快速定位特定患者的特定醫療事件及其相關的所有資源

### 技術實現

#### 主要函數
- `updateFiltersForNode(nodeId, connectedNodeIds)`：當節點被選中時調用
  - 收集連接節點的所有資源類型
  - 動態生成僅包含相關資源類型的篩選面板
  - 所有相關資源預設勾選

- `updateVisibilityForSelectedNode()`：當篩選複選框改變時調用（僅在節點選中狀態下）
  - 根據勾選的篩選項顯示/隱藏連接的節點
  - 不會顯示未勾選的資源類型的節點

- `restoreFullFilters()`：當節點被取消選中時調用
  - 完全恢復 `renderFilters()` 的初始狀態

#### 修復的 Bug
- ✅ **節點顯示 Bug**：選中節點時不再被 `updateVisibility()` 覆蓋，確保只顯示相關節點
- ✅ **篩選項顯示**：無關的篩選項完全隱藏，不再只是禁用

### 相關代碼位置
- [app.js - updateFiltersForNode](./app.js#L639)
- [app.js - updateVisibilityForSelectedNode](./app.js#L687)
- [app.js - restoreFullFilters](./app.js#L681)
- [app.js - selectNode 事件](./app.js#L838)
- [app.js - deselectNode 事件](./app.js#L891)
