// RPE words. 1–3 Easy, 4–6 Moderate, 7–8 Hard, 9–10 All out. `band` drives the button tint (0 quiet … 3 loudest).
export interface RpeBand { word: string; band: 0 | 1 | 2 | 3 }

export function rpeBand(n: number | null | undefined): RpeBand | null {
  if (n == null || n < 1 || n > 10) return null;
  if (n <= 3) return { word: "Easy", band: 0 };
  if (n <= 6) return { word: "Moderate", band: 1 };
  if (n <= 8) return { word: "Hard", band: 2 };
  return { word: "All out", band: 3 };
}
