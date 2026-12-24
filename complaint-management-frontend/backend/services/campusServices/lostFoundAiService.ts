import { LostFoundItem, type ILostFoundItem } from "../../models";

const COLOR_VOCAB = [
  "black",
  "white",
  "blue",
  "navy",
  "red",
  "green",
  "yellow",
  "silver",
  "grey",
  "gray",
  "brown",
  "pink",
  "purple",
  "gold",
  "orange",
];

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "near",
  "found",
  "lost",
  "item",
  "inside",
  "this",
  "that",
  "have",
  "been",
]);

export function extractVisualAndColorTags(text: string): {
  visualTags: string[];
  colorTags: string[];
} {
  const tokens = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));

  const unique = Array.from(new Set(tokens));
  const colorTags = unique.filter((w) => COLOR_VOCAB.includes(w));
  const visualTags = unique.filter((w) => !COLOR_VOCAB.includes(w)).slice(0, 16);
  return { visualTags, colorTags };
}

function jaccard(a: string[], b: string[]): number {
  const setA = new Set(a.map((s) => s.toLowerCase()));
  const setB = new Set(b.map((s) => s.toLowerCase()));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export interface LostFoundMatchCandidate {
  item: ILostFoundItem;
  confidencePct: number;
  matchedFeatures: string[];
}

export async function findLostFoundAiMatches(
  target: ILostFoundItem
): Promise<LostFoundMatchCandidate[]> {
  const oppositeType = target.type === "Lost" ? "Found" : "Lost";
  const candidates = await LostFoundItem.find({
    type: oppositeType,
    status: { $in: ["Open", "Claim Pending"] },
  }).lean();

  const targetTokens = extractVisualAndColorTags(`${target.title} ${target.description}`);
  const targetVisual = Array.from(new Set([...(target.visualTags || []), ...targetTokens.visualTags]));
  const targetColor = Array.from(new Set([...(target.colorTags || []), ...targetTokens.colorTags]));
  const targetLocTokens = target.location.toLowerCase().split(/\W+/).filter((w) => w.length >= 3);

  const scored: LostFoundMatchCandidate[] = [];

  for (const cand of candidates) {
    const candTokens = extractVisualAndColorTags(`${cand.title} ${cand.description}`);
    const candVisual = Array.from(new Set([...(cand.visualTags || []), ...candTokens.visualTags]));
    const candColor = Array.from(new Set([...(cand.colorTags || []), ...candTokens.colorTags]));
    const candLocTokens = cand.location.toLowerCase().split(/\W+/).filter((w) => w.length >= 3);

    const visualSim = jaccard(targetVisual, candVisual);
    const colorSim = jaccard(targetColor, candColor);
    const locSim = jaccard(targetLocTokens, candLocTokens);
    const categoryBonus =
      target.category.toLowerCase() === cand.category.toLowerCase() ? 1 : 0;

    const score = visualSim * 0.45 + colorSim * 0.2 + categoryBonus * 0.2 + locSim * 0.15;
    const confidencePct = Math.min(99, Math.round(score * 100));

    if (confidencePct >= 20) {
      const matchedFeatures: string[] = [];
      if (categoryBonus) matchedFeatures.push(`category:${cand.category}`);
      for (const c of targetColor) {
        if (candColor.includes(c)) matchedFeatures.push(`color:${c}`);
      }
      for (const v of targetVisual) {
        if (candVisual.includes(v) && matchedFeatures.length < 7) {
          matchedFeatures.push(`visual:${v}`);
        }
      }
      if (locSim > 0) matchedFeatures.push("nearby-location");

      scored.push({ item: cand, confidencePct, matchedFeatures });
    }
  }

  return scored.sort((a, b) => b.confidencePct - a.confidencePct).slice(0, 6);
}

export async function expireStaleLostFoundItems(now = new Date()): Promise<number> {
  const nowIso = now.toISOString();
  const res = await LostFoundItem.updateMany(
    { status: "Open", expiresAt: { $lte: nowIso } },
    { $set: { status: "Expired" } }
  );
  return res.modifiedCount || 0;
}
