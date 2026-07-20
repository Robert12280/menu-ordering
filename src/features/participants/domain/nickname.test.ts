import { describe, expect, it } from "vitest";
import { NicknameValidationError, normalizeNickname } from "./nickname";

describe("normalizeNickname", () => {
  it("trims and collapses Unicode whitespace to one ASCII space", () => {
    expect(normalizeNickname("\u3000 小明\t\n同學 \u00a0")).toEqual({
      display: "小明 同學",
      key: "小明 同學",
    });
  });

  it("counts emoji families and combining sequences as grapheme clusters", () => {
    expect(normalizeNickname("👨‍👩‍👧‍👦e\u0301").display).toBe("👨‍👩‍👧‍👦e\u0301");
  });

  it("accepts exactly twenty graphemes", () => {
    const nickname = "🍜".repeat(20);

    expect(normalizeNickname(nickname).display).toBe(nickname);
  });

  it.each(["", " \t\n ", "🍜".repeat(21)])(
    "rejects a nickname outside the 1-20 grapheme boundary",
    (nickname) => {
      expect(() => normalizeNickname(nickname)).toThrow(
        new NicknameValidationError(),
      );
      expect(() => normalizeNickname(nickname)).toThrow(
        "暱稱必須為 1 至 20 個字元",
      );
    },
  );

  it("uses NFKC and English lowercase for the collision key", () => {
    expect(normalizeNickname("Ａｍｙ").key).toBe("amy");
    expect(normalizeNickname("Amy").key).toBe("amy");
    expect(normalizeNickname("amy").key).toBe("amy");
  });
});
