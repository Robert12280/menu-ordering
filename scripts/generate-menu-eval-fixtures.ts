import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import {
  MENU_EVAL_CASES,
  type MenuEvalBucket,
  type MenuEvalLanguageMode,
} from "../eval/menu/cases";

const WIDTH = 1800;
const HEIGHT = 2400;
const GENERATED_DIR = path.resolve("eval/menu/generated");
const EXPECTED_DIR = path.resolve("eval/menu/expected");

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function createRng(seed: string) {
  const hash = createHash("sha256").update(seed).digest();
  let state = hash.readUInt32LE(0) ^ hash.readUInt32LE(4) ^ hash.readUInt32LE(8);

  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0xffffffff;
  };
}

function countLines(text: string): number {
  return text.split("\n").length;
}

function createBaseSvg(menuCase: (typeof MENU_EVAL_CASES)[number]): string {
  const background =
    menuCase.bucket === "photographic-noisy"
      ? "linear-gradient(180deg, #f3e2c7 0%, #fff9ef 45%, #e7d3b4 100%)"
      : menuCase.bucket === "reflective-rotated"
        ? "linear-gradient(180deg, #ffffff 0%, #f0f6fb 100%)"
        : "linear-gradient(180deg, #fffdf6 0%, #f8f3e6 100%)";
  const lines = menuCase.menuText.trimEnd().split("\n");
  const titleColor = menuCase.languageMode === "zh-only" ? "#4d2d18" : "#173a63";
  const bodyColor = "#2f2218";
  const noteColor = "#7e4e2d";

  if (menuCase.layout === "multi-column") {
    const middle = Math.ceil(lines.length / 2);
    const leftLines = lines.slice(0, middle);
    const rightLines = lines.slice(middle);
    return `
      <svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
        <defs>
          <style>
            .title { font: 700 54px "Noto Sans CJK TC", "PingFang TC", sans-serif; fill: ${titleColor}; }
            .body { font: 400 34px "Noto Sans CJK TC", "PingFang TC", sans-serif; fill: ${bodyColor}; }
            .note { font: italic 600 30px "Kaiti TC", "DFKai-SB", serif; fill: ${noteColor}; }
          </style>
        </defs>
        <rect width="100%" height="100%" fill="${background}" />
        <rect x="90" y="90" width="${WIDTH - 180}" height="${HEIGHT - 180}" rx="28" fill="rgba(255,255,255,0.84)" />
        <text x="150" y="180" class="title">${escapeXml(menuCase.title)}</text>
        ${leftLines
          .map(
            (line, index) =>
              `<text x="150" y="${280 + index * 56}" class="${
                index === 0 ? "title" : "body"
              }">${escapeXml(line || " ")}</text>`,
          )
          .join("")}
        ${rightLines
          .map(
            (line, index) =>
              `<text x="960" y="${280 + index * 56}" class="body">${escapeXml(
                line || " ",
              )}</text>`,
          )
          .join("")}
        ${
          menuCase.handwrittenNotes
            ? `<text x="1200" y="2150" class="note" transform="rotate(-6 1200 2150)">手寫備註: 可客製</text>`
            : ""
        }
      </svg>
    `.trim();
  }

  const lineGap = menuCase.layout === "horizontal" ? 52 : 58;
  const startY = menuCase.layout === "horizontal" ? 320 : 240;
  const titleSize = menuCase.layout === "horizontal" ? 50 : 56;

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
      <defs>
        <style>
          .title { font: 700 ${titleSize}px "Noto Sans CJK TC", "PingFang TC", sans-serif; fill: ${titleColor}; }
          .body { font: 400 36px "Noto Sans CJK TC", "PingFang TC", sans-serif; fill: ${bodyColor}; }
          .note { font: italic 600 30px "Kaiti TC", "DFKai-SB", serif; fill: ${noteColor}; }
        </style>
      </defs>
      <rect width="100%" height="100%" fill="${background}" />
      <rect x="110" y="110" width="${WIDTH - 220}" height="${HEIGHT - 220}" rx="28" fill="rgba(255,255,255,0.88)" />
      ${lines
        .map(
          (line, index) =>
            `<text x="170" y="${startY + index * lineGap}" class="${
              index === 0 ? "title" : "body"
            }">${escapeXml(line || " ")}</text>`,
        )
        .join("")}
      ${
        menuCase.handwrittenNotes
          ? `<text x="1220" y="2140" class="note" transform="rotate(-8 1220 2140)">手寫: 今日限量</text>`
          : ""
      }
    </svg>
  `.trim();
}

function createNoiseLayer(seed: string): Buffer {
  const rng = createRng(`${seed}:noise`);
  const pixels = Buffer.alloc(WIDTH * HEIGHT * 4);

  for (let index = 0; index < pixels.length; index += 4) {
    const value = Math.floor(rng() * 50);
    pixels[index] = value;
    pixels[index + 1] = value;
    pixels[index + 2] = value;
    pixels[index + 3] = Math.floor(18 + rng() * 22);
  }

  return pixels;
}

function createReflectionSvg(seed: string): Buffer {
  const rng = createRng(`${seed}:reflection`);
  const x1 = Math.floor(200 + rng() * 400);
  const x2 = Math.floor(1100 + rng() * 300);
  const y1 = Math.floor(100 + rng() * 250);
  const y2 = Math.floor(900 + rng() * 300);

  return Buffer.from(
    `
      <svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
        <defs>
          <linearGradient id="shine" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="rgba(255,255,255,0)" />
            <stop offset="50%" stop-color="rgba(255,255,255,0.18)" />
            <stop offset="100%" stop-color="rgba(255,255,255,0)" />
          </linearGradient>
        </defs>
        <ellipse cx="${x1}" cy="${y1}" rx="260" ry="120" fill="url(#shine)" />
        <ellipse cx="${x2}" cy="${y2}" rx="420" ry="180" fill="url(#shine)" />
      </svg>
    `.trim(),
  );
}

async function removeStaleGeneratedPngs() {
  await mkdir(GENERATED_DIR, { recursive: true });
  const entries = await readdir(GENERATED_DIR, { withFileTypes: true });

  for (const entry of entries) {
    const targetPath = path.resolve(GENERATED_DIR, entry.name);
    if (!targetPath.startsWith(`${GENERATED_DIR}${path.sep}`)) {
      throw new Error(`Refusing to delete outside generated dir: ${targetPath}`);
    }
    if (entry.isDirectory()) {
      throw new Error(`Unexpected subdirectory in generated dir: ${entry.name}`);
    }
    if (entry.isFile() && entry.name.endsWith(".png")) {
      await rm(targetPath);
    }
  }
}

function validateCaseDistribution() {
  if (MENU_EVAL_CASES.length !== 30) {
    throw new Error(`Expected 30 cases, received ${MENU_EVAL_CASES.length}`);
  }

  const uniqueIds = new Set(MENU_EVAL_CASES.map((menuCase) => menuCase.id));
  if (uniqueIds.size !== MENU_EVAL_CASES.length) {
    throw new Error("Menu eval case IDs must be unique");
  }

  const bucketCounts = new Map<MenuEvalBucket, number>();
  const languageCounts = new Map<MenuEvalLanguageMode, number>();

  for (const menuCase of MENU_EVAL_CASES) {
    bucketCounts.set(menuCase.bucket, (bucketCounts.get(menuCase.bucket) ?? 0) + 1);
    languageCounts.set(
      menuCase.languageMode,
      (languageCounts.get(menuCase.languageMode) ?? 0) + 1,
    );
    const itemCount = menuCase.expected.categories.reduce(
      (sum, category) => sum + category.items.length,
      0,
    );
    if (itemCount < 3) {
      throw new Error(`Case ${menuCase.id} has fewer than three items`);
    }
  }

  for (const bucket of [
    "vertical",
    "horizontal",
    "multi-column",
    "photographic-noisy",
    "reflective-rotated",
    "handwritten-complex-option",
  ] satisfies MenuEvalBucket[]) {
    if ((bucketCounts.get(bucket) ?? 0) !== 5) {
      throw new Error(`Bucket ${bucket} must contain exactly 5 cases`);
    }
  }

  for (const languageMode of [
    "zh-only",
    "bilingual",
    "mixed-english-items-zh-options",
  ] satisfies MenuEvalLanguageMode[]) {
    if ((languageCounts.get(languageMode) ?? 0) !== 10) {
      throw new Error(`Language mode ${languageMode} must contain exactly 10 cases`);
    }
  }
}

async function renderCase(menuCase: (typeof MENU_EVAL_CASES)[number]) {
  const base = sharp(Buffer.from(createBaseSvg(menuCase))).resize(WIDTH, HEIGHT);
  const composites: OverlayOptions[] = [];

  if (menuCase.noise) {
    composites.push({
      input: createNoiseLayer(menuCase.id),
      raw: {
        width: WIDTH,
        height: HEIGHT,
        channels: 4,
      },
      blend: "overlay",
    });
  }

  if (menuCase.reflection) {
    composites.push({
      input: createReflectionSvg(menuCase.id),
      blend: "screen",
    });
  }

  let image = base.composite(composites);
  if (menuCase.rotationDeg !== 0) {
    image = image.rotate(menuCase.rotationDeg, {
      background: { r: 248, g: 244, b: 232, alpha: 1 },
    });
  }

  return image.png().toBuffer();
}

async function writeExpectedJson(menuCase: (typeof MENU_EVAL_CASES)[number]) {
  const outputPath = path.join(EXPECTED_DIR, `${menuCase.id}.json`);
  await writeFile(outputPath, `${JSON.stringify(menuCase.expected, null, 2)}\n`);
}

async function writePng(menuCase: (typeof MENU_EVAL_CASES)[number]) {
  const buffer = await renderCase(menuCase);
  const outputPath = path.join(GENERATED_DIR, `${menuCase.id}.png`);
  await writeFile(outputPath, buffer);

  const pngMetadata = await sharp(buffer).metadata();
  const fileStats = await stat(outputPath);
  if (pngMetadata.format !== "png" || fileStats.size <= 0) {
    throw new Error(`Generated PNG for case ${menuCase.id} is invalid`);
  }
}

async function main() {
  validateCaseDistribution();
  await mkdir(EXPECTED_DIR, { recursive: true });
  await removeStaleGeneratedPngs();

  for (const menuCase of MENU_EVAL_CASES) {
    await writeExpectedJson(menuCase);
    await writePng(menuCase);
  }

  const sampleHash = createHash("sha256");
  const firstPng = await readFile(path.join(GENERATED_DIR, "01.png"));
  sampleHash.update(firstPng);

  process.stdout.write(
    `Generated ${MENU_EVAL_CASES.length} menu fixtures (${countLines(
      MENU_EVAL_CASES[0]!.menuText,
    )} lines in case 01, sample sha256 ${sampleHash.digest("hex").slice(0, 12)})\n`,
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
