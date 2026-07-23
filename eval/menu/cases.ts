import {
  assertRecognizedMenu,
  type RecognizedMenu,
  type RecognizedOptionGroup,
} from "../../shared/menu/recognition-contract";

export type MenuEvalCaseId =
  | "01"
  | "02"
  | "03"
  | "04"
  | "05"
  | "06"
  | "07"
  | "08"
  | "09"
  | "10"
  | "11"
  | "12"
  | "13"
  | "14"
  | "15"
  | "16"
  | "17"
  | "18"
  | "19"
  | "20"
  | "21"
  | "22"
  | "23"
  | "24"
  | "25"
  | "26"
  | "27"
  | "28"
  | "29"
  | "30";

export type MenuEvalBucket =
  | "vertical"
  | "horizontal"
  | "multi-column"
  | "photographic-noisy"
  | "reflective-rotated"
  | "handwritten-complex-option";

export type MenuEvalLanguageMode =
  | "zh-only"
  | "bilingual"
  | "mixed-english-items-zh-options";

export interface MenuEvalCase {
  id: MenuEvalCaseId;
  bucket: MenuEvalBucket;
  languageMode: MenuEvalLanguageMode;
  title: string;
  menuText: string;
  expected: RecognizedMenu;
  layout: "vertical" | "horizontal" | "multi-column";
  noise: boolean;
  rotationDeg: number;
  reflection: boolean;
  handwrittenNotes: boolean;
}

type ItemInput = {
  name: string;
  description?: string | null;
  basePriceTwd: number;
  optionGroups?: RecognizedOptionGroup[];
};

function item(input: ItemInput) {
  return {
    name: input.name,
    description: input.description ?? null,
    basePriceTwd: input.basePriceTwd,
    optionGroups: input.optionGroups ?? [],
  };
}

function group(
  name: string,
  minSelect: number,
  maxSelect: number,
  options: Array<{ name: string; priceDeltaTwd: number }>,
): RecognizedOptionGroup {
  return { name, minSelect, maxSelect, options };
}

function createMenu(
  categories: Array<{ name: string; items: ReturnType<typeof item>[] }>,
): RecognizedMenu {
  const menu = {
    schemaVersion: 1 as const,
    categories,
    warnings: [],
  };
  assertRecognizedMenu(menu);
  return menu;
}

function menuToText(title: string, menu: RecognizedMenu): string {
  const lines = [title, ""];

  for (const category of menu.categories) {
    lines.push(category.name);
    for (const menuItem of category.items) {
      lines.push(`${menuItem.name} NT$${menuItem.basePriceTwd}`);
      if (menuItem.description) {
        lines.push(`  ${menuItem.description}`);
      }
      for (const optionGroup of menuItem.optionGroups) {
        lines.push(
          `  ${optionGroup.name} (${optionGroup.minSelect}-${optionGroup.maxSelect})`,
        );
        for (const option of optionGroup.options) {
          const delta =
            option.priceDeltaTwd === 0
              ? "NT$0"
              : `+NT$${option.priceDeltaTwd}`;
          lines.push(`    ${option.name} ${delta}`);
        }
      }
    }
    lines.push("");
  }

  return `${lines.join("\n").trim()}\n`;
}

function defineCase(input: Omit<MenuEvalCase, "menuText">): MenuEvalCase {
  return {
    ...input,
    menuText: menuToText(input.title, input.expected),
  };
}

export const MENU_EVAL_CASE_IDS: MenuEvalCaseId[] = [
  "01",
  "02",
  "03",
  "04",
  "05",
  "06",
  "07",
  "08",
  "09",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
  "19",
  "20",
  "21",
  "22",
  "23",
  "24",
  "25",
  "26",
  "27",
  "28",
  "29",
  "30",
];

export const MENU_EVAL_CASES: MenuEvalCase[] = [
  defineCase({
    id: "01",
    bucket: "vertical",
    languageMode: "zh-only",
    title: "晨光早午餐",
    layout: "vertical",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "主餐",
        items: [
          item({ name: "火腿蛋吐司", description: "附紅茶", basePriceTwd: 65 }),
          item({ name: "薯餅蛋餅", description: "手作餅皮", basePriceTwd: 70 }),
          item({ name: "鮪魚三明治", description: "可做熱壓", basePriceTwd: 75 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "02",
    bucket: "vertical",
    languageMode: "zh-only",
    title: "小巷麵館",
    layout: "vertical",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "招牌麵食",
        items: [
          item({ name: "紅燒牛肉麵", description: "粗麵", basePriceTwd: 180 }),
          item({ name: "麻醬乾麵", description: "附清湯", basePriceTwd: 95 }),
          item({ name: "餛飩湯麵", description: "韭黃餛飩", basePriceTwd: 120 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "03",
    bucket: "vertical",
    languageMode: "zh-only",
    title: "市場便當",
    layout: "vertical",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "便當",
        items: [
          item({ name: "雞腿便當", description: "三樣配菜", basePriceTwd: 125 }),
          item({ name: "排骨便當", description: "滷蛋加菜脯", basePriceTwd: 120 }),
          item({ name: "鯖魚便當", description: "季節青菜", basePriceTwd: 135 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "04",
    bucket: "vertical",
    languageMode: "zh-only",
    title: "巷口甜品",
    layout: "vertical",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "甜湯",
        items: [
          item({ name: "紅豆湯", description: "溫熱供應", basePriceTwd: 55 }),
          item({ name: "花生湯", description: "古早味", basePriceTwd: 60 }),
          item({ name: "仙草凍", description: "可加奶球", basePriceTwd: 50 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "05",
    bucket: "vertical",
    languageMode: "zh-only",
    title: "山城小火鍋",
    layout: "vertical",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "鍋物",
        items: [
          item({ name: "原味豬肉鍋", description: "附白飯", basePriceTwd: 220 }),
          item({ name: "麻辣牛肉鍋", description: "小辣固定", basePriceTwd: 250 }),
          item({ name: "鮮蔬豆腐鍋", description: "可做蛋奶素", basePriceTwd: 210 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "06",
    bucket: "horizontal",
    languageMode: "bilingual",
    title: "Harbor Brunch 港灣早午餐",
    layout: "horizontal",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Brunch 早午餐",
        items: [
          item({ name: "Classic Omelet 經典歐姆蛋", description: "with toast 附吐司", basePriceTwd: 180 }),
          item({ name: "Chicken Panini 香煎雞帕尼尼", description: "served hot 熱壓", basePriceTwd: 195 }),
          item({ name: "Fruit Yogurt 水果優格", description: "house granola 自製穀片", basePriceTwd: 150 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "07",
    bucket: "horizontal",
    languageMode: "bilingual",
    title: "Riverside Pasta 河畔義麵",
    layout: "horizontal",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Pasta 義大利麵",
        items: [
          item({ name: "Cream Bacon 奶油培根", description: "spaghetti 直麵", basePriceTwd: 240 }),
          item({ name: "Pesto Chicken 青醬嫩雞", description: "basil rich 羅勒香", basePriceTwd: 250 }),
          item({ name: "Seafood Marinara 海鮮紅醬", description: "shrimp and squid 鮮蝦花枝", basePriceTwd: 280 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "08",
    bucket: "horizontal",
    languageMode: "bilingual",
    title: "Cafe Lume 光影咖啡",
    layout: "horizontal",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Coffee 咖啡",
        items: [
          item({ name: "Latte 拿鐵", description: "single origin blend 單品配方", basePriceTwd: 140 }),
          item({ name: "Americano 美式", description: "hot or iced 冰熱皆可", basePriceTwd: 110 }),
          item({ name: "Mocha 摩卡", description: "dark chocolate 黑巧克力", basePriceTwd: 150 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "09",
    bucket: "horizontal",
    languageMode: "bilingual",
    title: "North Grill 北方炭烤",
    layout: "horizontal",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Grill 炭烤",
        items: [
          item({ name: "Pork Skewer 豬肉串", description: "sweet soy 甜醬", basePriceTwd: 55 }),
          item({ name: "Beef Skewer 牛肉串", description: "pepper salt 胡椒鹽", basePriceTwd: 65 }),
          item({ name: "Corn 香烤玉米", description: "charred glaze 焦香刷醬", basePriceTwd: 70 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "10",
    bucket: "horizontal",
    languageMode: "bilingual",
    title: "Green Bowl 青禾沙拉",
    layout: "horizontal",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Salad 沙拉",
        items: [
          item({ name: "Caesar 凱撒雞肉", description: "romaine and parmesan 蘿蔓起司", basePriceTwd: 210 }),
          item({ name: "Citrus Shrimp 柑橘鮮蝦", description: "orange dressing 柳橙醬", basePriceTwd: 230 }),
          item({ name: "Roasted Pumpkin 烤南瓜", description: "vegan 可全素", basePriceTwd: 190 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "11",
    bucket: "multi-column",
    languageMode: "mixed-english-items-zh-options",
    title: "Tea Craft 調飲單",
    layout: "multi-column",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Drinks 飲品",
        items: [
          item({
            name: "Black Tea",
            description: "阿薩姆茶底",
            basePriceTwd: 45,
            optionGroups: [
              group("甜度", 1, 1, [
                { name: "無糖", priceDeltaTwd: 0 },
                { name: "半糖", priceDeltaTwd: 0 },
                { name: "全糖", priceDeltaTwd: 0 },
              ]),
            ],
          }),
          item({
            name: "Milk Tea",
            description: "奶精經典",
            basePriceTwd: 55,
            optionGroups: [
              group("加料", 0, 2, [
                { name: "珍珠", priceDeltaTwd: 10 },
                { name: "椰果", priceDeltaTwd: 10 },
              ]),
            ],
          }),
          item({
            name: "Lemon Green",
            description: "檸檬現榨",
            basePriceTwd: 60,
            optionGroups: [
              group("冰量", 1, 1, [
                { name: "去冰", priceDeltaTwd: 0 },
                { name: "少冰", priceDeltaTwd: 0 },
                { name: "正常冰", priceDeltaTwd: 0 },
              ]),
            ],
          }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "12",
    bucket: "multi-column",
    languageMode: "mixed-english-items-zh-options",
    title: "Burger Deck 漢堡牌",
    layout: "multi-column",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Burgers 漢堡",
        items: [
          item({
            name: "Cheese Burger",
            description: "牛肉與切達",
            basePriceTwd: 165,
            optionGroups: [
              group("熟度", 1, 1, [
                { name: "五分", priceDeltaTwd: 0 },
                { name: "七分", priceDeltaTwd: 0 },
              ]),
            ],
          }),
          item({
            name: "Chicken Burger",
            description: "酥炸雞腿排",
            basePriceTwd: 155,
            optionGroups: [
              group("醬料", 1, 2, [
                { name: "蜂蜜芥末", priceDeltaTwd: 0 },
                { name: "塔塔醬", priceDeltaTwd: 0 },
              ]),
            ],
          }),
          item({
            name: "Mushroom Burger",
            description: "菇菇雙倍",
            basePriceTwd: 175,
            optionGroups: [
              group("加點", 0, 2, [
                { name: "起司", priceDeltaTwd: 15 },
                { name: "培根", priceDeltaTwd: 20 },
              ]),
            ],
          }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "13",
    bucket: "multi-column",
    languageMode: "mixed-english-items-zh-options",
    title: "Rice Studio 丼飯所",
    layout: "multi-column",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Rice Bowls 丼飯",
        items: [
          item({
            name: "Pork Bowl",
            description: "洋蔥燒肉",
            basePriceTwd: 160,
            optionGroups: [
              group("飯量", 1, 1, [
                { name: "小盛", priceDeltaTwd: 0 },
                { name: "大盛", priceDeltaTwd: 20 },
              ]),
            ],
          }),
          item({
            name: "Curry Bowl",
            description: "濃厚日式咖哩",
            basePriceTwd: 170,
            optionGroups: [
              group("辣度", 1, 1, [
                { name: "不辣", priceDeltaTwd: 0 },
                { name: "小辣", priceDeltaTwd: 0 },
                { name: "中辣", priceDeltaTwd: 0 },
              ]),
            ],
          }),
          item({
            name: "Tofu Bowl",
            description: "豆腐時蔬",
            basePriceTwd: 150,
            optionGroups: [
              group("加點", 0, 1, [{ name: "溫泉蛋", priceDeltaTwd: 20 }]),
            ],
          }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "14",
    bucket: "multi-column",
    languageMode: "mixed-english-items-zh-options",
    title: "Noodle Lab 麵體實驗室",
    layout: "multi-column",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Noodles 麵食",
        items: [
          item({
            name: "Dan Dan Noodle",
            description: "椒麻香",
            basePriceTwd: 145,
            optionGroups: [
              group("麵體", 1, 1, [
                { name: "細麵", priceDeltaTwd: 0 },
                { name: "寬麵", priceDeltaTwd: 0 },
              ]),
            ],
          }),
          item({
            name: "Beef Soup Noodle",
            description: "清燉湯頭",
            basePriceTwd: 185,
            optionGroups: [
              group("加料", 0, 2, [
                { name: "牛筋", priceDeltaTwd: 35 },
                { name: "牛肚", priceDeltaTwd: 35 },
              ]),
            ],
          }),
          item({
            name: "Sesame Cold Noodle",
            description: "夏季限定",
            basePriceTwd: 130,
            optionGroups: [
              group("配菜", 0, 2, [
                { name: "小黃瓜", priceDeltaTwd: 10 },
                { name: "溏心蛋", priceDeltaTwd: 20 },
              ]),
            ],
          }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "15",
    bucket: "multi-column",
    languageMode: "mixed-english-items-zh-options",
    title: "Toast House 吐司屋",
    layout: "multi-column",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Toast 吐司",
        items: [
          item({
            name: "Ham Toast",
            description: "厚片奶油",
            basePriceTwd: 60,
            optionGroups: [
              group("切邊", 1, 1, [
                { name: "保留", priceDeltaTwd: 0 },
                { name: "去邊", priceDeltaTwd: 0 },
              ]),
            ],
          }),
          item({
            name: "Egg Toast",
            description: "半熟蛋",
            basePriceTwd: 55,
            optionGroups: [
              group("醬料", 0, 2, [
                { name: "美乃滋", priceDeltaTwd: 0 },
                { name: "辣醬", priceDeltaTwd: 0 },
              ]),
            ],
          }),
          item({
            name: "Peanut Toast",
            description: "花生顆粒",
            basePriceTwd: 50,
            optionGroups: [
              group("加價", 0, 1, [{ name: "起司", priceDeltaTwd: 15 }]),
            ],
          }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "16",
    bucket: "photographic-noisy",
    languageMode: "zh-only",
    title: "海邊快炒",
    layout: "horizontal",
    noise: true,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "熱炒",
        items: [
          item({ name: "炒蛤蜊", description: "九層塔蒜香", basePriceTwd: 220 }),
          item({ name: "鹽酥中卷", description: "椒鹽下酒", basePriceTwd: 260 }),
          item({ name: "鳳梨蝦球", description: "酸甜醬汁", basePriceTwd: 280 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "17",
    bucket: "photographic-noisy",
    languageMode: "zh-only",
    title: "古早味刨冰",
    layout: "vertical",
    noise: true,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "刨冰",
        items: [
          item({ name: "紅豆牛奶冰", description: "煉乳加倍", basePriceTwd: 85 }),
          item({ name: "芒果雪花冰", description: "季節限定", basePriceTwd: 140 }),
          item({ name: "花生粉圓冰", description: "古早黑糖", basePriceTwd: 90 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "18",
    bucket: "photographic-noisy",
    languageMode: "zh-only",
    title: "山海燒烤",
    layout: "multi-column",
    noise: true,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "串烤",
        items: [
          item({ name: "鹽烤雞翅", description: "兩節一份", basePriceTwd: 90 }),
          item({ name: "醬烤米血", description: "刷特製醬", basePriceTwd: 45 }),
          item({ name: "明太子山藥", description: "炙燒", basePriceTwd: 120 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "19",
    bucket: "photographic-noisy",
    languageMode: "zh-only",
    title: "暖心湯品",
    layout: "vertical",
    noise: true,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "湯品",
        items: [
          item({ name: "剝皮辣椒雞湯", description: "小盅", basePriceTwd: 110 }),
          item({ name: "蓮藕排骨湯", description: "清甜", basePriceTwd: 120 }),
          item({ name: "竹筍蛤蜊湯", description: "每日限量", basePriceTwd: 130 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "20",
    bucket: "photographic-noisy",
    languageMode: "zh-only",
    title: "南方飯桌",
    layout: "horizontal",
    noise: true,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "家常菜",
        items: [
          item({ name: "三杯雞", description: "九層塔足量", basePriceTwd: 260 }),
          item({ name: "客家小炒", description: "豆干魷魚", basePriceTwd: 240 }),
          item({ name: "塔香茄子", description: "白飯良伴", basePriceTwd: 180 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "21",
    bucket: "reflective-rotated",
    languageMode: "bilingual",
    title: "Mirror Cafe 鏡面咖啡",
    layout: "horizontal",
    noise: false,
    rotationDeg: 4,
    reflection: true,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Dessert 甜點",
        items: [
          item({ name: "Basque Cheesecake 巴斯克起司", description: "burnt top 焦香表面", basePriceTwd: 170 }),
          item({ name: "Lemon Tart 檸檬塔", description: "fresh citrus 新鮮檸香", basePriceTwd: 160 }),
          item({ name: "Pudding 布丁", description: "caramel syrup 焦糖醬", basePriceTwd: 120 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "22",
    bucket: "reflective-rotated",
    languageMode: "bilingual",
    title: "Steam Pot 蒸鮮鍋",
    layout: "vertical",
    noise: false,
    rotationDeg: -3,
    reflection: true,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Set 套餐",
        items: [
          item({ name: "Clam Pot 蛤蜊鍋", description: "ginger broth 薑絲湯底", basePriceTwd: 320 }),
          item({ name: "Fish Pot 鮮魚鍋", description: "daily catch 當日鮮魚", basePriceTwd: 360 }),
          item({ name: "Veg Pot 蔬菜鍋", description: "light soup 清爽湯頭", basePriceTwd: 280 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "23",
    bucket: "reflective-rotated",
    languageMode: "bilingual",
    title: "Night Draft 夜釀啤酒",
    layout: "multi-column",
    noise: false,
    rotationDeg: 5,
    reflection: true,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Beer 啤酒",
        items: [
          item({ name: "Amber Ale 琥珀艾爾", description: "malty 麥香", basePriceTwd: 180 }),
          item({ name: "Pale Ale 淡色艾爾", description: "citrus hop 柑橘酒花", basePriceTwd: 180 }),
          item({ name: "Stout 黑啤", description: "coffee note 咖啡尾韻", basePriceTwd: 190 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "24",
    bucket: "reflective-rotated",
    languageMode: "bilingual",
    title: "Fresh Slice 現切水果",
    layout: "horizontal",
    noise: false,
    rotationDeg: -4,
    reflection: true,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Fruit 水果",
        items: [
          item({ name: "Watermelon 西瓜盒", description: "iced 冰鎮", basePriceTwd: 120 }),
          item({ name: "Pineapple 鳳梨盒", description: "sweet 金鑽", basePriceTwd: 130 }),
          item({ name: "Guava 芭樂盒", description: "with plum powder 梅粉", basePriceTwd: 110 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "25",
    bucket: "reflective-rotated",
    languageMode: "bilingual",
    title: "Corner Soup 轉角濃湯",
    layout: "vertical",
    noise: false,
    rotationDeg: 6,
    reflection: true,
    handwrittenNotes: false,
    expected: createMenu([
      {
        name: "Soup 濃湯",
        items: [
          item({ name: "Corn Soup 玉米濃湯", description: "crispy toast 麵包丁", basePriceTwd: 90 }),
          item({ name: "Mushroom Soup 蘑菇濃湯", description: "fresh cream 鮮奶油", basePriceTwd: 95 }),
          item({ name: "Pumpkin Soup 南瓜濃湯", description: "roasted seeds 烤南瓜子", basePriceTwd: 100 }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "26",
    bucket: "handwritten-complex-option",
    languageMode: "mixed-english-items-zh-options",
    title: "Hand Note Burger 手寫漢堡單",
    layout: "vertical",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: true,
    expected: createMenu([
      {
        name: "Special 漢堡",
        items: [
          item({
            name: "Double Beef Burger",
            description: "手寫加註雙起司",
            basePriceTwd: 245,
            optionGroups: [
              group("麵包", 1, 1, [
                { name: "布里歐", priceDeltaTwd: 0 },
                { name: "全麥", priceDeltaTwd: 10 },
              ]),
              group("加點", 0, 2, [
                { name: "起司", priceDeltaTwd: 20 },
                { name: "培根", priceDeltaTwd: 25 },
              ]),
            ],
          }),
          item({
            name: "Fish Burger",
            description: "塔塔醬另放",
            basePriceTwd: 215,
            optionGroups: [
              group("醬料", 1, 2, [
                { name: "塔塔醬", priceDeltaTwd: 0 },
                { name: "辣醬", priceDeltaTwd: 0 },
              ]),
            ],
          }),
          item({
            name: "Veggie Burger",
            description: "可做全素",
            basePriceTwd: 205,
            optionGroups: [
              group("配菜", 0, 2, [
                { name: "薯條", priceDeltaTwd: 35 },
                { name: "沙拉", priceDeltaTwd: 35 },
              ]),
            ],
          }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "27",
    bucket: "handwritten-complex-option",
    languageMode: "mixed-english-items-zh-options",
    title: "Studio Pizza 手寫披薩",
    layout: "horizontal",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: true,
    expected: createMenu([
      {
        name: "Pizza 披薩",
        items: [
          item({
            name: "Margherita",
            description: "番茄羅勒",
            basePriceTwd: 280,
            optionGroups: [
              group("尺寸", 1, 1, [
                { name: "9吋", priceDeltaTwd: 0 },
                { name: "12吋", priceDeltaTwd: 80 },
              ]),
            ],
          }),
          item({
            name: "Pepperoni",
            description: "手寫加辣粉",
            basePriceTwd: 320,
            optionGroups: [
              group("追加", 0, 2, [
                { name: "起司", priceDeltaTwd: 30 },
                { name: "辣椒", priceDeltaTwd: 15 },
              ]),
            ],
          }),
          item({
            name: "Mushroom White",
            description: "白醬蘑菇",
            basePriceTwd: 310,
            optionGroups: [
              group("切片", 1, 1, [
                { name: "6片", priceDeltaTwd: 0 },
                { name: "8片", priceDeltaTwd: 0 },
              ]),
            ],
          }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "28",
    bucket: "handwritten-complex-option",
    languageMode: "mixed-english-items-zh-options",
    title: "Custom Pasta 客製義麵",
    layout: "multi-column",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: true,
    expected: createMenu([
      {
        name: "Pasta 義麵",
        items: [
          item({
            name: "Cream Chicken Pasta",
            description: "手寫去洋蔥可註記",
            basePriceTwd: 265,
            optionGroups: [
              group("麵種", 1, 1, [
                { name: "直麵", priceDeltaTwd: 0 },
                { name: "筆管麵", priceDeltaTwd: 0 },
              ]),
              group("加料", 0, 2, [
                { name: "溏心蛋", priceDeltaTwd: 25 },
                { name: "培根", priceDeltaTwd: 30 },
              ]),
            ],
          }),
          item({
            name: "Pesto Shrimp Pasta",
            description: "青醬鮮蝦",
            basePriceTwd: 295,
            optionGroups: [
              group("辣度", 1, 1, [
                { name: "不辣", priceDeltaTwd: 0 },
                { name: "微辣", priceDeltaTwd: 0 },
              ]),
            ],
          }),
          item({
            name: "Tomato Veg Pasta",
            description: "可全素",
            basePriceTwd: 240,
            optionGroups: [
              group("套餐", 0, 1, [{ name: "附湯", priceDeltaTwd: 40 }]),
            ],
          }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "29",
    bucket: "handwritten-complex-option",
    languageMode: "mixed-english-items-zh-options",
    title: "Bento Lab 手寫便當盒",
    layout: "vertical",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: true,
    expected: createMenu([
      {
        name: "Bento 便當",
        items: [
          item({
            name: "Chicken Bento",
            description: "青菜可換滷蛋",
            basePriceTwd: 150,
            optionGroups: [
              group("主菜份量", 1, 1, [
                { name: "標準", priceDeltaTwd: 0 },
                { name: "加肉", priceDeltaTwd: 30 },
              ]),
            ],
          }),
          item({
            name: "Pork Bento",
            description: "可選兩樣配菜",
            basePriceTwd: 145,
            optionGroups: [
              group("配菜", 2, 2, [
                { name: "高麗菜", priceDeltaTwd: 0 },
                { name: "豆干", priceDeltaTwd: 0 },
                { name: "滷蛋", priceDeltaTwd: 10 },
              ]),
            ],
          }),
          item({
            name: "Tofu Bento",
            description: "蛋奶素可",
            basePriceTwd: 135,
            optionGroups: [
              group("加購", 0, 2, [
                { name: "味噌湯", priceDeltaTwd: 25 },
                { name: "小菜", priceDeltaTwd: 20 },
              ]),
            ],
          }),
        ],
      },
    ]),
  }),
  defineCase({
    id: "30",
    bucket: "handwritten-complex-option",
    languageMode: "mixed-english-items-zh-options",
    title: "Tea Order 手寫飲料單",
    layout: "horizontal",
    noise: false,
    rotationDeg: 0,
    reflection: false,
    handwrittenNotes: true,
    expected: createMenu([
      {
        name: "Tea 飲料",
        items: [
          item({
            name: "Oolong Latte",
            description: "手寫燕麥奶可加價",
            basePriceTwd: 75,
            optionGroups: [
              group("奶類", 1, 1, [
                { name: "鮮奶", priceDeltaTwd: 0 },
                { name: "燕麥奶", priceDeltaTwd: 15 },
              ]),
              group("甜度", 1, 1, [
                { name: "微糖", priceDeltaTwd: 0 },
                { name: "半糖", priceDeltaTwd: 0 },
              ]),
            ],
          }),
          item({
            name: "Brown Sugar Milk",
            description: "波霸固定",
            basePriceTwd: 85,
            optionGroups: [
              group("冰量", 1, 1, [
                { name: "去冰", priceDeltaTwd: 0 },
                { name: "少冰", priceDeltaTwd: 0 },
              ]),
            ],
          }),
          item({
            name: "Grapefruit Green",
            description: "果肉可調整",
            basePriceTwd: 80,
            optionGroups: [
              group("加料", 0, 2, [
                { name: "蘆薈", priceDeltaTwd: 10 },
                { name: "愛玉", priceDeltaTwd: 10 },
              ]),
            ],
          }),
        ],
      },
    ]),
  }),
];
