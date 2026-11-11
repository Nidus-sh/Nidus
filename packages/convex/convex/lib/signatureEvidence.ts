import { ASSIGNMENT_ACK_TEXT_VERSION } from "@itam/shared";
import { itamError } from "./errors";

export type StoredSignature = {
  format: "typed_name_v1" | "drawn_stroke_v1";
  signerName: string;
  payload: string;
};

type Point = { x: number; y: number };
type Stroke = { points: Point[] };

export function normalizeSignerName(raw: string) {
  const signerName = raw.replace(/\s+/g, " ").trim();
  if (signerName.length < 2 || signerName.length > 80) {
    throw itamError("BAD_REQUEST", "Type the name you are acknowledging with.");
  }
  return signerName;
}

/** Normalized 0–1 strokes. Empty input means a typed-name signature. Invalid input is rejected. */
export function parseStrokes(raw: string | undefined): Stroke[] | null {
  if (!raw?.trim()) {
    return null;
  }
  if (raw.length > 12000) {
    throw itamError("BAD_REQUEST", "That signature is too large.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw itamError("BAD_REQUEST", "The signature drawing could not be read.");
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 30) {
    throw itamError("BAD_REQUEST", "Draw the signature again.");
  }
  const strokes: Stroke[] = [];
  for (const stroke of parsed) {
    if (!stroke || typeof stroke !== "object" || !("points" in stroke)) {
      throw itamError("BAD_REQUEST", "The signature drawing could not be read.");
    }
    const pointsRaw = (stroke as { points?: unknown }).points;
    if (!Array.isArray(pointsRaw) || pointsRaw.length < 2 || pointsRaw.length > 80) {
      throw itamError("BAD_REQUEST", "Draw the signature again.");
    }
    const points: Point[] = [];
    for (const point of pointsRaw) {
      if (!point || typeof point !== "object") {
        throw itamError("BAD_REQUEST", "The signature drawing could not be read.");
      }
      const x = (point as { x?: unknown }).x;
      const y = (point as { y?: unknown }).y;
      if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
        throw itamError("BAD_REQUEST", "The signature drawing could not be read.");
      }
      if (x < 0 || x > 1 || y < 0 || y > 1) {
        throw itamError("BAD_REQUEST", "The signature drawing could not be read.");
      }
      points.push({ x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) });
    }
    strokes.push({ points });
  }
  return strokes;
}

export function buildSignature(
  signerNameRaw: string,
  strokesJson: string | undefined,
  signedAt: number,
  textVersion: string = ASSIGNMENT_ACK_TEXT_VERSION,
): StoredSignature {
  const signerName = normalizeSignerName(signerNameRaw);
  const strokes = parseStrokes(strokesJson);
  const format = strokes ? "drawn_stroke_v1" : "typed_name_v1";
  return {
    format,
    signerName,
    payload: JSON.stringify({
      signerName,
      signedAt,
      textVersion,
      ...(strokes ? { strokes } : {}),
    }),
  };
}
