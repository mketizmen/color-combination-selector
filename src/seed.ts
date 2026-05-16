import { initSchema, seedFromColors } from "./database.js";
import type { RawColor } from "./types.js";
import colorsData from "../colors.json" with { type: "json" };

const rawColors = (colorsData as { colors: RawColor[] }).colors;

await initSchema();
const didSeed = await seedFromColors(rawColors);

if (didSeed) {
  console.log(`Seeded ${rawColors.length} colors successfully.`);
} else {
  console.log("Database already seeded and schema valid, skipping.");
}
