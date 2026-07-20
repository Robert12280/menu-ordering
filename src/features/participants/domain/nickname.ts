const nicknameSegmenter = new Intl.Segmenter("zh-Hant", {
  granularity: "grapheme",
});
const bidiControlPattern = /\p{Bidi_Control}/u;
const visibleCodePointPattern =
  /[^\p{White_Space}\p{Control}\p{Default_Ignorable_Code_Point}]/u;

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
  if (input.length > 512) {
    throw new NicknameValidationError();
  }

  const display = input.trim().replace(/\s+/gu, " ");
  const graphemes = Array.from(nicknameSegmenter.segment(display));
  const hasInvalidGrapheme = graphemes.some(
    ({ segment }) =>
      segment !== " " && !visibleCodePointPattern.test(segment),
  );
  if (
    graphemes.length < 1 ||
    graphemes.length > 20 ||
    bidiControlPattern.test(display) ||
    hasInvalidGrapheme
  ) {
    throw new NicknameValidationError();
  }

  return {
    display,
    key: display.normalize("NFKC").toLocaleLowerCase("en-US"),
  };
}
