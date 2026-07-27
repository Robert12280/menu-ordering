import { MenuUploadForm } from "@/features/menu/ui/menu-upload-form";

export default function NewRoomPage() {
  return (
    <main className="app-page narrow-page">
      <p className="eyebrow">建立點餐房</p>
      <h1>上傳菜單照片</h1>
      <p>可依閱讀順序排列最多 8 張，送出前會在瀏覽器移除中繼資料並縮圖；辨識會在您等待期間持續進行。</p>
      <MenuUploadForm />
    </main>
  );
}
