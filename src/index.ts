#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { initSchema, seedFromColors, findColorByExactName, findAllColors, getCombinationsForColor } from "./database.js";
import { hexToRgb, cmykToRgb, deltaE } from "./color-utils.js";
import type { Color, RawColor, ColorSearchInput } from "./types.js";
import colorsData from "../colors.json" with { type: "json" };

const rawColors = (colorsData as { colors: RawColor[] }).colors;

await initSchema();
await seedFromColors(rawColors);

async function findNearestColor(input: ColorSearchInput): Promise<{ color: Color; deltaE: number } | null> {
  let targetR: number | null = null;
  let targetG: number | null = null;
  let targetB: number | null = null;

  if (input.c !== undefined && input.m !== undefined && input.y !== undefined && input.k !== undefined) {
    [targetR, targetG, targetB] = cmykToRgb(input.c, input.m, input.y, input.k);
  } else if (input.r !== undefined && input.g !== undefined && input.b !== undefined) {
    targetR = input.r;
    targetG = input.g;
    targetB = input.b;
  } else if (input.hex) {
    const rgb = hexToRgb(input.hex);
    if (rgb) {
      [targetR, targetG, targetB] = rgb;
    } else {
      return null;
    }
  } else if (input.name) {
    const exact = await findColorByExactName(input.name);
    if (exact) {
      return { color: exact, deltaE: 0 };
    }
    return null;
  } else {
    return null;
  }

  const allColors = await findAllColors();
  let best: { color: Color; deltaE: number } | null = null;

  for (const color of allColors) {
    const [r, g, b] = JSON.parse(color.rgb_array);
    const de = deltaE(targetR!, targetG!, targetB!, r, g, b);
    if (!best || de < best.deltaE) {
      best = { color, deltaE: Math.round(de * 100) / 100 };
    }
  }

  return best;
}

const server = new Server(
  {
    name: "color-selector",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "find_color",
      description: `Find the nearest color from the database and return its color combinations.
Input priority: CMYK > RGB > Hex > Name. Only the highest-priority field is used.
If 'count' is provided, only combinations with exactly that many colors are returned under 'combinations'.`,
      inputSchema: {
        type: "object",
        properties: {
          c: { type: "number", description: "Cyan (0-100). If provided, must include m, y, k. Takes priority over all other fields." },
          m: { type: "number", description: "Magenta (0-100)" },
          y: { type: "number", description: "Yellow (0-100)" },
          k: { type: "number", description: "Key/Black (0-100)" },
          r: { type: "number", description: "Red (0-255). Used if CMYK not provided. Must include g, b." },
          g: { type: "number", description: "Green (0-255)" },
          b: { type: "number", description: "Blue (0-255)" },
          hex: { type: "string", description: "Hex color (e.g. '#ffb3f0'). Used if RGB not provided." },
          name: { type: "string", description: "Exact color name. Used as fallback if no color values provided." },
          count: { type: "number", description: "Filter: only return combinations with exactly this many colors." },
        },
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name !== "find_color") {
    throw new Error(`Unknown tool: ${request.params.name}`);
  }

  const args = request.params.arguments as Record<string, unknown>;
  const input: ColorSearchInput = {};

  if (args.c !== undefined) input.c = Number(args.c);
  if (args.m !== undefined) input.m = Number(args.m);
  if (args.y !== undefined) input.y = Number(args.y);
  if (args.k !== undefined) input.k = Number(args.k);
  if (args.r !== undefined) input.r = Number(args.r);
  if (args.g !== undefined) input.g = Number(args.g);
  if (args.b !== undefined) input.b = Number(args.b);
  if (args.hex !== undefined) input.hex = String(args.hex);
  if (args.name !== undefined) input.name = String(args.name);
  if (args.count !== undefined) input.count = Number(args.count);

  const result = await findNearestColor(input);

  if (!result) {
    return {
      content: [
        {
          type: "text",
          text: "No matching color found. Provide CMYK, RGB, Hex, or Name.",
        },
      ],
    };
  }

  const { color, deltaE: de } = result;
  const comboData = await getCombinationsForColor(color.id, input.count);

  const [rr, gg, bb] = JSON.parse(color.rgb_array);
  const [cc, mm, yy, kk] = JSON.parse(color.cmyk_array);

  const response = {
    nearestColor: {
      name: color.name,
      hex: color.hex,
      rgb: `${rr},${gg},${bb}`,
      cmyk: `${cc},${mm},${yy},${kk}`,
      deltaE: de,
    },
    allCombinations: comboData.allCombinations.map((combo) => ({
      combinationId: combo.combinationId,
      colorCount: combo.colorCount,
      colors: combo.colors.map((c) => {
        const [cr, cg, cb] = JSON.parse(c.rgb_array);
        return { name: c.name, hex: c.hex, rgb: `${cr},${cg},${cb}` };
      }),
    })),
    combinations: comboData.combinations.map((combo) => ({
      combinationId: combo.combinationId,
      colorCount: combo.colorCount,
      colors: combo.colors.map((c) => {
        const [cr, cg, cb] = JSON.parse(c.rgb_array);
        return { name: c.name, hex: c.hex, rgb: `${cr},${cg},${cb}` };
      }),
    })),
  };

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(response, null, 2),
      },
    ],
  };
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Server error:", err);
  process.exit(1);
});
