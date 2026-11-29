import initSqlJs, { type Database as SqlJsDatabase } from "sql.js";
import fs from "fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { Color, RawColor } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(__dirname, "..", "colors.db");

const EXPECTED_COLORS_COLUMNS = ["id", "index_id", "name", "slug", "hex", "rgb_array", "cmyk_array", "use_count"];
const EXPECTED_COMBOS_COLUMNS = ["id", "color_count"];
const EXPECTED_CC_COLUMNS = ["color_id", "combination_id"];

let db: SqlJsDatabase;

function validateSchema(d: SqlJsDatabase): boolean {
  try {
    for (const [table, expected] of [
      ["colors", EXPECTED_COLORS_COLUMNS],
      ["combinations", EXPECTED_COMBOS_COLUMNS],
      ["color_combinations", EXPECTED_CC_COLUMNS],
    ] as const) {
      const result = d.exec(`PRAGMA table_info(${table})`);
      if (result.length === 0) return false;
      const existing = result[0].values.map((r) => r[1] as string);
      if (existing.length !== expected.length) return false;
      for (let i = 0; i < expected.length; i++) {
        if (existing[i] !== expected[i]) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

async function loadOrCreateDb(): Promise<SqlJsDatabase> {
  const SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    const database = new SQL.Database(buffer);
    database.run("PRAGMA foreign_keys = ON");

    if (!validateSchema(database)) {
      database.close();
      fs.unlinkSync(DB_PATH);
      const fresh = new SQL.Database();
      fresh.run("PRAGMA foreign_keys = ON");
      return fresh;
    }

    return database;
  }

  const database = new SQL.Database();
  database.run("PRAGMA foreign_keys = ON");
  return database;
}

function saveDb(): void {
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

export async function getDb(): Promise<SqlJsDatabase> {
  if (!db) {
    db = await loadOrCreateDb();
  }
  return db;
}

export async function initSchema(): Promise<void> {
  const d = await getDb();

  d.run(`CREATE TABLE IF NOT EXISTS colors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    index_id INTEGER UNIQUE NOT NULL,
    name TEXT NOT NULL,
    slug TEXT,
    hex TEXT NOT NULL,
    rgb_array TEXT NOT NULL,
    cmyk_array TEXT NOT NULL,
    use_count INTEGER DEFAULT 0
  )`);

  d.run(`CREATE TABLE IF NOT EXISTS combinations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    color_count INTEGER NOT NULL
  )`);

  d.run(`CREATE TABLE IF NOT EXISTS color_combinations (
    color_id INTEGER NOT NULL,
    combination_id INTEGER NOT NULL,
    FOREIGN KEY (color_id) REFERENCES colors(id),
    FOREIGN KEY (combination_id) REFERENCES combinations(id),
    PRIMARY KEY (color_id, combination_id)
  )`);

  d.run("CREATE INDEX IF NOT EXISTS idx_combinations_color_count ON combinations(color_count)");
  d.run("CREATE INDEX IF NOT EXISTS idx_colors_name ON colors(name)");
  d.run("CREATE INDEX IF NOT EXISTS idx_colors_hex ON colors(hex)");
  d.run("CREATE INDEX IF NOT EXISTS idx_color_combinations_combination_id ON color_combinations(combination_id)");

  saveDb();
}

export async function seedFromColors(rawColors: RawColor[]): Promise<boolean> {
  const d = await getDb();
  const check = d.exec("SELECT COUNT(*) as cnt FROM colors");
  if (check.length > 0 && Number(check[0].values[0][0]) > 0) return false;

  const colorIdMap = new Map<number, number>();
  const seenKeys = new Set<string>();

  d.run("BEGIN");
  try {
    for (const raw of rawColors) {
      d.run(
        `INSERT INTO colors (index_id, name, slug, hex, rgb_array, cmyk_array, use_count)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          raw.index,
          raw.name,
          raw.slug,
          raw.hex,
          JSON.stringify(raw.rgb_array),
          JSON.stringify(raw.cmyk_array),
          raw.use_count,
        ]
      );
      const rows = d.exec("SELECT last_insert_rowid() as id");
      colorIdMap.set(raw.index, Number(rows[0].values[0][0]));
    }

    const comboIndexMap = new Map<number, number[]>();

    for (const raw of rawColors) {
      for (const comboIdx of raw.combinations) {
        if (!comboIndexMap.has(comboIdx)) {
          comboIndexMap.set(comboIdx, []);
        }
        comboIndexMap.get(comboIdx)!.push(raw.index);
      }
    }

    for (const [comboIdx, colorIndices] of comboIndexMap) {
      const validSet = colorIndices.filter((idx) => colorIdMap.has(idx)).sort((a, b) => a - b);
      const uniqueSet = [...new Set(validSet)];
      if (uniqueSet.length < 2) continue;

      const key = uniqueSet.join(",");
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      d.run("INSERT INTO combinations (color_count) VALUES (?)", [uniqueSet.length]);
      const comboRows = d.exec("SELECT last_insert_rowid() as id");
      const comboId = Number(comboRows[0].values[0][0]);

      for (const idx of uniqueSet) {
        d.run(
          "INSERT OR IGNORE INTO color_combinations (color_id, combination_id) VALUES (?, ?)",
          [colorIdMap.get(idx)!, comboId]
        );
      }
    }

    d.run("COMMIT");
    saveDb();
    return true;
  } catch (e) {
    d.run("ROLLBACK");
    throw e;
  }
}

export async function findColorByExactName(name: string): Promise<Color | undefined> {
  const d = await getDb();
  const result = d.exec("SELECT * FROM colors WHERE LOWER(name) = LOWER(?)", [name]);
  if (result.length === 0 || result[0].values.length === 0) return undefined;
  const cols = result[0].columns;
  const row = result[0].values[0];
  const obj: Record<string, unknown> = {};
  for (let i = 0; i < cols.length; i++) obj[cols[i]] = row[i];
  return obj as unknown as Color;
}

export async function findAllColors(): Promise<Color[]> {
  const d = await getDb();
  const result = d.exec("SELECT * FROM colors ORDER BY index_id");
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map((row) => {
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < cols.length; i++) obj[cols[i]] = row[i];
    return obj as unknown as Color;
  });
}

export async function getCombinationsForColor(
  colorId: number,
  count?: number
): Promise<{
  allCombinations: { combinationId: number; colorCount: number; colors: Color[] }[];
  combinations: { combinationId: number; colorCount: number; colors: Color[] }[];
}> {
  const d = await getDb();

  const comboRows = d.exec(
    `SELECT cc.combination_id AS comboId, c2.color_count
     FROM color_combinations cc
     JOIN combinations c2 ON c2.id = cc.combination_id
     WHERE cc.color_id = ?`,
    [colorId]
  );

  if (comboRows.length === 0) return { allCombinations: [], combinations: [] };

  const allCombinations = comboRows[0].values.map((row) => ({
    combinationId: Number(row[0]),
    colorCount: Number(row[1]),
  }));

  const result = allCombinations.map((combo) => {
    const colorRows = d.exec(
      `SELECT cl.* FROM colors cl
       JOIN color_combinations cc ON cc.color_id = cl.id
       WHERE cc.combination_id = ?`,
      [combo.combinationId]
    );

    const cols = colorRows[0]?.columns ?? [];
    const colors = colorRows.length > 0
      ? colorRows[0].values.map((r) => {
          const obj: Record<string, unknown> = {};
          for (let i = 0; i < cols.length; i++) obj[cols[i]] = r[i];
          return obj as unknown as Color;
        })
      : [];

    return { combinationId: combo.combinationId, colorCount: combo.colorCount, colors };
  });

  const filtered = count !== undefined
    ? result.filter((c) => c.colorCount === count)
    : result;

  return { allCombinations: result, combinations: filtered };
}
