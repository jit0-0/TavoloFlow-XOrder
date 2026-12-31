import type { Names } from "@/lib/language";

// Starting points for a new option group, with the names already written in the supported menu languages.
// A template only fills the form: once saved, the group is the restaurant's own and nothing refers back
// here. Prices start at zero and allergens unchecked, because only the owner knows the recipe.
export type OptionTemplate = {
  key: "size" | "sugar" | "ice" | "toppings" | "spice";
  names: Names;
  minSelect: number;
  maxSelect: number;
  options: Names[];
};

const names = (
  nameZh: string,
  nameIt: string,
  nameEn: string,
  nameNe: string,
): Names => ({
  nameZh,
  nameIt,
  nameEn,
  nameNe,
});

export const optionTemplates: OptionTemplate[] = [
  {
    key: "size",
    names: names("杯型", "Formato", "Size", "आकार"),
    minSelect: 1,
    maxSelect: 1,
    options: [names("中杯", "Media", "Regular", "मध्यम"), names("大杯", "Grande", "Large", "ठूलो")],
  },
  {
    key: "sugar",
    names: names("甜度", "Zucchero", "Sugar", "चिनीको मात्रा"),
    minSelect: 1,
    maxSelect: 1,
    options: [
      names("无糖 0%", "Senza zucchero 0%", "No sugar 0%", "चिनी नभएको ०%"),
      names("微糖 30%", "Poco zucchero 30%", "Light sugar 30%", "कम चिनी ३०%"),
      names("半糖 50%", "Metà zucchero 50%", "Half sugar 50%", "आधा चिनी ५०%"),
      names("少糖 70%", "Meno zucchero 70%", "Less sugar 70%", "अलि कम चिनी ७०%"),
      names("正常糖 100%", "Zucchero normale 100%", "Regular sugar 100%", "सामान्य चिनी १००%"),
    ],
  },
  {
    // Ice and temperature share one group, so a guest can never pick a hot drink with extra ice.
    key: "ice",
    names: names("冰量 / 温度", "Ghiaccio e temperatura", "Ice and temperature", "बरफ / तापक्रम"),
    minSelect: 1,
    maxSelect: 1,
    options: [
      names("正常冰", "Ghiaccio normale", "Regular ice", "सामान्य बरफ"),
      names("少冰", "Poco ghiaccio", "Less ice", "कम बरफ"),
      names("去冰", "Senza ghiaccio", "No ice", "बरफ बिना"),
      names("温", "Tiepido", "Warm", "मनतातो"),
      names("热", "Caldo", "Hot", "तातो"),
    ],
  },
  {
    key: "toppings",
    names: names("小料", "Topping", "Toppings", "थप सामग्री"),
    minSelect: 0,
    maxSelect: 3,
    options: [
      names("珍珠", "Perle di tapioca", "Tapioca pearls", "टपिओका"),
      names("椰果", "Gelatina di cocco", "Coconut jelly", "नरिवल जेली"),
      names("草莓爆爆珠", "Popping boba alla fragola", "Strawberry popping boba", "स्ट्रबेरी बबल"),
      names("布丁", "Budino", "Pudding", "पुडिङ"),
      names("仙草", "Grass jelly", "Grass jelly", "जामुन जेली"),
      names("芋圆", "Palline di taro", "Taro balls", "तरुलका डल्ला"),
      names("奶盖", "Schiuma al formaggio", "Cheese foam", "चिज फोम"),
    ],
  },
  {
    key: "spice",
    names: names("辣度", "Piccantezza", "Spice level", "पिरोपन"),
    minSelect: 1,
    maxSelect: 1,
    options: [
      names("不辣", "Non piccante", "Not spicy", "पिरो छैन"),
      names("微辣", "Poco piccante", "Mild", "हल्का पिरो"),
      names("中辣", "Piccante", "Medium", "मध्यम पिरो"),
      names("特辣", "Molto piccante", "Extra hot", "धेरै पिरो"),
    ],
  },
];
