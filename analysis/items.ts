import { readFileSync } from "node:fs";

export interface ItemInfo {
  itemId: number;
  name: string;
  quality: number;
  classId: number;
  className: string;
  subclassId: number;
  subclassName: string;
  bonding: number;
  stack: number;
  vendorCopper: number;
  requiredLevel: number;
  itemLevel: number;
}

const CLASS_NAMES: Record<number, string> = {
  0: "Consumable",
  1: "Container",
  2: "Weapon",
  3: "Gem",
  4: "Armor",
  5: "Reagent",
  6: "Projectile",
  7: "Trade Goods",
  8: "Generic",
  9: "Recipe",
  10: "Money",
  11: "Quiver",
  12: "Quest",
  13: "Key",
  14: "Permanent",
  15: "Miscellaneous",
  16: "Glyph",
};

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") field += char;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  const header = rows[0] ?? [];
  return rows.slice(1).filter((cells) => cells.some((cell) => cell !== "")).map((cells) => {
    const record: Record<string, string> = {};
    header.forEach((name, index) => {
      record[name] = cells[index] ?? "";
    });
    return record;
  });
}

export function loadItems(sparsePath: string, itemPath: string, subclassPath: string): Map<number, ItemInfo> {
  const classes = new Map<number, [number, number]>();
  for (const row of parseCsv(readFileSync(itemPath, "utf8"))) {
    classes.set(Number(row.ID), [Number(row.ClassID), Number(row.SubclassID)]);
  }
  const subclasses = new Map<string, string>();
  for (const row of parseCsv(readFileSync(subclassPath, "utf8"))) {
    const classId = Number(row.ClassID);
    const subclassId = Number(row.SubClassID);
    if (!Number.isFinite(classId) || !Number.isFinite(subclassId) || subclassId < 0) continue;
    const name = (row.DisplayName_lang || "").replace(" (OBSOLETE)", "").trim();
    if (name) subclasses.set(`${classId}:${subclassId}`, name);
  }
  const items = new Map<number, ItemInfo>();
  for (const row of parseCsv(readFileSync(sparsePath, "utf8"))) {
    const itemId = Number(row.ID);
    const name = row.Display_lang || "";
    if (!name) continue;
    const [classId, subclassId] = classes.get(itemId) ?? [-1, -1];
    items.set(itemId, {
      itemId,
      name,
      quality: Number(row.OverallQualityID || 0),
      classId,
      className: CLASS_NAMES[classId] ?? "Unknown",
      subclassId,
      subclassName: subclasses.get(`${classId}:${subclassId}`) ?? "",
      bonding: Number(row.Bonding || 0),
      stack: Math.max(1, Number(row.Stackable || 1)),
      vendorCopper: Math.trunc(Number(row.SellPrice || 0)),
      requiredLevel: Number(row.RequiredLevel || 0),
      itemLevel: Number(row.ItemLevel || 0),
    });
  }
  for (const [itemId, [classId, subclassId]] of classes) {
    if (items.has(itemId)) continue;
    items.set(itemId, {
      itemId,
      name: `Item ${itemId}`,
      quality: 1,
      classId,
      className: CLASS_NAMES[classId] ?? "Unknown",
      subclassId,
      subclassName: subclasses.get(`${classId}:${subclassId}`) ?? "",
      bonding: -1,
      stack: 1,
      vendorCopper: 0,
      requiredLevel: 0,
      itemLevel: 0,
    });
  }
  return items;
}

export function fallbackItem(itemId: number): ItemInfo {
  return {
    itemId,
    name: `Item ${itemId}`,
    quality: 1,
    classId: -1,
    className: "Unknown",
    subclassId: -1,
    subclassName: "",
    bonding: -1,
    stack: 1,
    vendorCopper: 0,
    requiredLevel: 0,
    itemLevel: 0,
  };
}
