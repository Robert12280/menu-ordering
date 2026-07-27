import { Button } from "@/ui/button";

export interface SelectedMenuImageView {
  id: string;
  file: File;
  previewUrl: string;
}

export interface MenuImageListProps {
  images: SelectedMenuImageView[];
  disabled: boolean;
  onMove: (index: number, offset: -1 | 1) => void;
  onRemove: (id: string) => void;
}

export function MenuImageList({
  images,
  disabled,
  onMove,
  onRemove,
}: MenuImageListProps) {
  return (
    <ol className="menu-upload-previews">
      {images.map((image, index) => (
        <li key={image.id}>
          {/* A local object URL is safe for a user-selected preview. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={image.previewUrl}
            alt={`${image.file.name} 預覽`}
            width={240}
            height={320}
          />
          <span>{image.file.name}</span>
          <div className="menu-image-actions">
            <Button
              variant="secondary"
              aria-label={`將 ${image.file.name} 往前移`}
              disabled={disabled || index === 0}
              onClick={() => onMove(index, -1)}
            >
              往前
            </Button>
            <Button
              variant="secondary"
              aria-label={`將 ${image.file.name} 往後移`}
              disabled={disabled || index === images.length - 1}
              onClick={() => onMove(index, 1)}
            >
              往後
            </Button>
            <Button
              variant="danger"
              aria-label={`移除 ${image.file.name}`}
              disabled={disabled}
              onClick={() => onRemove(image.id)}
            >
              移除
            </Button>
          </div>
        </li>
      ))}
    </ol>
  );
}
