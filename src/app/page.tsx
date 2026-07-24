import Link from "next/link";

export default function HomePage() {
  return (
    <main className="page-shell">
      <p className="eyebrow">臨時聚餐點餐房</p>
      <h1>一起點餐，不再漏單</h1>
      <p>拍下紙本菜單，校對後分享給同桌朋友。</p>
      <Link className="primary-action" href="/rooms/new">
        拍攝或上傳菜單
      </Link>
      <Link className="secondary-action" href="/join">
        輸入房間代碼
      </Link>
      <Link className="privacy-action" href="/privacy">
        隱私說明
      </Link>
    </main>
  );
}
