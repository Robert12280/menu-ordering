import { ButtonLink } from "@/ui/button";

export default function PrivacyPage() {
  return (
    <main className="app-page narrow-page">
      <p className="eyebrow">資料與保留期間</p>
      <h1>隱私說明</h1>
      <p>
        房間資料會在鎖定後或最後活動後 24 小時內保留；已鎖定房間從鎖定時間起算，未完成房間則從最後一次活動起算。
      </p>
      <p>系統會在到期後兩小時內完成清理；清理工作可安全重跑，不會延長保留時間。</p>
      <p>
        我們送往 OpenAI 的請求固定使用 <code>store: false</code>。本系統自己的資料庫與儲存空間也依相同 24
        小時生命週期刪除。
      </p>
      <p>
        但 OpenAI 的濫用監控內容在未啟用 Zero Data Retention 時，最多可能保留 30
        天；這不是此服務預設可替你關閉的行為。
      </p>
      <ButtonLink href="/" variant="text">返回首頁</ButtonLink>
    </main>
  );
}
