const nicknameSegmenter = new Intl.Segmenter("zh-Hant", {
  granularity: "grapheme",
});

export class NicknameValidationError extends Error {
  constructor() {
    super("暱稱必須為 1 至 20 個字元");
    this.name = "NicknameValidationError";
  }
}

export interface NormalizedNickname {
  display: string;
  key: string;
}

export function normalizeNickname(input: string): NormalizedNickname {
  const display = input.trim().replace(/\s+/gu, " ");
  const length = Array.from(nicknameSegmenter.segment(display)).length;
  if (length < 1 || length > 20) throw new NicknameValidationError();

  return {
    display,
    key: display.normalize("NFKC").toLocaleLowerCase("en-US"),
  };
}
