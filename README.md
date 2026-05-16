# Color Selector MCP Server

An MCP server for color selection and combination lookup based on the [Sanzo Wada](https://en.wikipedia.org/wiki/Sanzo_Wada) color system (159 colors, ~400 curated combinations). MCP server created based on https://github.com/dblodorn/sanzo-wada repo.

## Tools

### `find_color`

Find the nearest color from the database and return its color combinations. Input priority: **CMYK > RGB > Hex > Name**. Only the highest-priority field is used.

**Parameters:**

| Param | Type | Description |
|-------|------|-------------|
| `c` | number | Cyan (0–100). Must include `m`, `y`, `k`. |
| `m` | number | Magenta (0–100) |
| `y` | number | Yellow (0–100) |
| `k` | number | Key/Black (0–100) |
| `r` | number | Red (0–255). Must include `g`, `b`. |
| `g` | number | Green (0–255) |
| `b` | number | Blue (0–255) |
| `hex` | string | Hex color (e.g. `#ffb3f0`) |
| `name` | string | Exact color name (fallback) |
| `count` | number | Filter: only return combinations with exactly this many colors |

**Response:**

```json
{
  "nearestColor": {
    "name": "Hermosa Pink",
    "hex": "#ffb2f0",
    "rgb": "255,178,240",
    "cmyk": "0,30,6,0",
    "deltaE": 0
  },
  "allCombinations": [
    {
      "combinationId": 51,
      "colorCount": 3,
      "colors": [
        { "name": "Hermosa Pink", "hex": "#ffb2f0", "rgb": "255,178,240" },
        { "name": "English Red", "hex": "#de4500", "rgb": "222,69,0" },
        { "name": "Dull Violet Black", "hex": "#06084f", "rgb": "6,8,79" }
      ]
    }
  ],
  "combinations": []
}
```

- `allCombinations` — every combination this color belongs to
- `combinations` — filtered subset (only populated when `count` is provided)
- `deltaE` — perceptual color difference using CIE76 formula; `0` means an exact match

## Setup

### Prerequisites

- Node.js >= 18

### Install

```sh
npm install
npm run build
npm run seed   # populate SQLite database from colors.json
```

### Usage with Claude Desktop

Add to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "color-selector": {
      "command": "node",
      "args": ["path/to/color-selector/dist/index.js"]
    }
  }
}
```

### Usage with any MCP client

Start the server:

```sh
node dist/index.js
```

The server uses **stdio** transport. Send JSON-RPC requests via stdin:

```json
{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"find_color","arguments":{"hex":"#ffb2f0","count":3}}}
```

## Data

Colors and combinations are sourced from Sanzo Wada's 1930s color harmony research (published as *A Dictionary of Color Combinations*). The database stores each color with:
- `rgb_array` — `[R, G, B]` as JSON string
- `cmyk_array` — `[C, M, Y, K]` as JSON string
- `hex` — hex representation
- `name` / `slug` — human-readable identifiers
- `use_count` — frequency metric
