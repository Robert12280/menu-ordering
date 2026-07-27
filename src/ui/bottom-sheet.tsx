"use client";

import { DialogSurface, type DialogProps } from "./dialog";

export type BottomSheetProps = DialogProps;

export function BottomSheet(props: BottomSheetProps) {
  return <DialogSurface {...props} className="bottom-sheet" />;
}
