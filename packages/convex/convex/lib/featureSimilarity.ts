/**
 * Word-overlap similarity for feature requests, so "Export assets to CSV" and
 * "CSV export of the asset list" land on the same request. Cheap and
 * deterministic: lowercase, drop filler words, crude suffix stemming, a few
 * synonyms, then a Dice coefficient. The title counts most.
 */

const STOPWORDS = new Set(
  (
    "a an and are as at be but by can could do for from have how i in into is it its let me my need of on or our " +
    "please should so some that the their them then there these this to us want we when where which while who will " +
    "with would you your able add allow allowing support supporting option ability feature request way new make " +
    "nidus also more get just like be being"
  ).split(" "),
);

/** Words people use for the same thing. Left side is rewritten to the right side. */
const SYNONYMS: Record<string, string> = {
  spreadsheet: "csv",
  excel: "csv",
  xlsx: "csv",
  download: "export",
  laptop: "device",
  computer: "device",
  pc: "device",
  machine: "device",
  hardware: "asset",
  equipment: "asset",
  item: "asset",
  notification: "alert",
  notify: "alert",
  employee: "person",
  people: "person",
  user: "person",
  staff: "person",
  barcode: "qr",
  label: "qr",
  sticker: "qr",
  phone: "mobile",
  ios: "mobile",
  android: "mobile",
  sso: "signin",
  login: "signin",
  integrate: "integration",
  sync: "integration",
  connector: "integration",
};

function stem(word: string) {
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("es") && !word.endsWith("ses")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export function featureTokens(text: string) {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 2 || STOPWORDS.has(raw)) continue;
    const synonym = SYNONYMS[raw];
    const word = synonym ?? stem(raw);
    out.add(SYNONYMS[word] ?? word);
  }
  return out;
}

function dice(left: Set<string>, right: Set<string>) {
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const word of left) {
    if (right.has(word)) shared += 1;
  }
  return (2 * shared) / (left.size + right.size);
}

export type FeatureText = { title: string; description?: string };

/** 0 (unrelated) to 1 (same words). */
export function featureSimilarity(left: FeatureText, right: FeatureText) {
  const titleScore = dice(featureTokens(left.title), featureTokens(right.title));
  const allScore = dice(
    featureTokens(`${left.title} ${left.description ?? ""}`),
    featureTokens(`${right.title} ${right.description ?? ""}`),
  );
  return Math.max(titleScore, 0.7 * titleScore + 0.3 * allScore);
}

/** At or above this, a new request becomes an upvote on the existing one. */
export const MERGE_THRESHOLD = 0.6;
/** At or above this, the existing request is offered as a suggestion while typing. */
export const SUGGEST_THRESHOLD = 0.3;

/** Text for the Convex search index: stemmed tokens so search finds the same words the scorer compares. */
export function featureSearchText(title: string, description: string) {
  return [...featureTokens(`${title} ${title} ${description}`)].join(" ");
}
