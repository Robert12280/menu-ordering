"use client";

import { DialogSurface, type DialogProps } from "./dialog";

export interface BottomSheetProps extends DialogProps {}

export function BottomSheet(props: BottomSheetProps) {
  return <DialogSurface {...props} className="bottom-sheet" />;
}
