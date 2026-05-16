export interface RawColor {
  index: number;
  name: string;
  slug: string;
  cmyk_array: [number, number, number, number];
  cmyk: string;
  rgb_array: [number, number, number];
  rgb: string;
  hex: string;
  combinations: number[];
  use_count: number;
}

export interface Color {
  id: number;
  index_id: number;
  name: string;
  slug: string;
  hex: string;
  rgb_array: string;
  cmyk_array: string;
  use_count: number;
}

export interface Combination {
  id: number;
  color_count: number;
}

export interface ColorSearchInput {
  c?: number;
  m?: number;
  y?: number;
  k?: number;
  r?: number;
  g?: number;
  b?: number;
  hex?: string;
  name?: string;
  count?: number;
}
