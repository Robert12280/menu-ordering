import { describe, expect, it } from "vitest";
import { NicknameValidationError, normalizeNickname } from "./nickname";

describe("normalizeNickname", () => {
  it("rejects raw input over 512 UTF-16 code units before trimming", () => {
    expect(() => normalizeNickname(`${" ".repeat(512)}A`)).toThrow(
      "暱稱必須為 1 至 20 個字元",
    );
  });

  it("accepts a visible grapheme at exactly 512 UTF-16 code units", () => {
    const nickname = `A${"\ufe0f".repeat(511)}`;

    expect(normalizeNickname(nickname).display).toBe(nickname);
  });

  it("trims and collapses Unicode whitespace to one ASCII space", () => {
    expect(normalizeNickname("\u3000 小明\t\n同學 \u00a0")).toEqual({
      display: "小明 同學",
      key: "小明 同學",
    });
  });

  it("counts emoji families and combining sequences as grapheme clusters", () => {
    expect(normalizeNickname("👨‍👩‍👧‍👦e\u0301").display).toBe("👨‍👩‍👧‍👦e\u0301");
  });

  it.each([
    ["ZERO WIDTH SPACE", "\u200b"],
    ["ZERO WIDTH JOINER", "\u200d"],
    ["WORD JOINER", "\u2060"],
    ["RIGHT-TO-LEFT OVERRIDE", "\u202e"],
    ["LEFT-TO-RIGHT ISOLATE", "\u2066"],
    ["POP DIRECTIONAL ISOLATE", "\u2069"],
  ])("rejects an invisible or bidi-only %s nickname", (_name, nickname) => {
    expect(() => normalizeNickname(nickname)).toThrow(
      "暱稱必須為 1 至 20 個字元",
    );
  });

  it.each(["Amy\u202e", "小美\u2066", "guest\u061c"])(
    "rejects bidi controls even beside visible text",
    (nickname) => {
      expect(() => normalizeNickname(nickname)).toThrow(
        "暱稱必須為 1 至 20 個字元",
      );
    },
  );

  it("keeps a visible family-emoji ZWJ cluster valid", () => {
    const nickname = "👨‍👩‍👧‍👦".repeat(20);

    expect(normalizeNickname(nickname).display).toBe(nickname);
    expect(() => normalizeNickname(`${nickname}👨‍👩‍👧‍👦`)).toThrow(
      "暱稱必須為 1 至 20 個字元",
    );
  });

  it.each([
    ["consecutive ZWJs", "👨‍‍👩"],
    ["Extend after ZWJ", "👨‍\u0301👩"],
  ])("uses Intl boundaries for %s", (_case, twoGraphemeSequence) => {
    const twentyGraphemes = twoGraphemeSequence.repeat(10);

    expect(normalizeNickname(twentyGraphemes).display).toBe(twentyGraphemes);
    expect(() => normalizeNickname(`${twentyGraphemes}👨`)).toThrow(
      "暱稱必須為 1 至 20 個字元",
    );
  });

  it("uses Intl boundaries for Indic combining sequences", () => {
    const grapheme = "का";
    const twentyGraphemes = grapheme.repeat(20);

    expect(normalizeNickname(twentyGraphemes).display).toBe(twentyGraphemes);
    expect(() => normalizeNickname(`${twentyGraphemes}${grapheme}`)).toThrow(
      "暱稱必須為 1 至 20 個字元",
    );
  });

  it("keeps emoji variation-selector clusters valid", () => {
    const nickname = "✈️".repeat(20);

    expect(normalizeNickname(nickname).display).toBe(nickname);
    expect(() => normalizeNickname(`${nickname}✈️`)).toThrow(
      "暱稱必須為 1 至 20 個字元",
    );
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
