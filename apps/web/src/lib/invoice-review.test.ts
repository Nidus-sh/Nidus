import assert from "node:assert/strict";
import test from "node:test";
import { draftProblem, initialDrafts, manualLine, skuFromPart, tagFromSerial, unitsFor } from "./invoice-review.ts";

const base = {
  vendor: "CDW",
  invoiceNumber: "INV-1",
  invoiceDate: Date.UTC(2026, 10, 1),
  currency: "USD",
  totalMinor: 300000,
};

const laptop = {
  description: "Latitude 7450 laptop",
  kind: "asset" as const,
  quantity: 3,
  unitPriceMinor: 100000,
  lineTotalMinor: 300000,
  manufacturer: "Dell",
  model: "Latitude 7450",
  partNumber: "LAT-7450",
  serialNumbers: ["abc 123", "DEF456", "GHI789"],
  categoryName: "Laptops",
};

const cable = {
  description: "USB-C cable 1m",
  kind: "stock" as const,
  quantity: 10,
  unitPriceMinor: 1299,
  lineTotalMinor: 12990,
  manufacturer: null,
  model: null,
  partNumber: "cbl usbc 1m",
  serialNumbers: [],
  categoryName: null,
};

const shipping = { ...cable, description: "Shipping", kind: "other" as const, partNumber: null };

test("drafts create one asset per unit, skipping serials already in Nidus", () => {
  const [assets, stock, other] = initialDrafts({ ...base, lines: [laptop, cable, shipping] }, [
    { existingAssets: [{ serial: "GHI789", assetId: "a1", assetTag: "LAP-9", name: "Old" }], stockItem: null, categoryId: "cat-laptops" },
    { existingAssets: [], stockItem: { id: "s1", sku: "CBL", name: "Cable", exactSku: false }, categoryId: null },
    { existingAssets: [], stockItem: null, categoryId: null },
  ]);
  assert.equal(assets!.action, "create_assets");
  assert.deepEqual(assets!.units, [
    { serial: "abc 123", tag: "ABC-123" },
    { serial: "DEF456", tag: "DEF456" },
  ]);
  assert.equal(assets!.name, "Dell Latitude 7450");
  assert.equal(assets!.categoryId, "cat-laptops");
  // A name-only stock match is not received into by default.
  assert.equal(stock!.action, "receive_new");
  assert.equal(stock!.stockItem?.id, "s1");
  assert.equal(stock!.sku, "CBL-USBC-1M");
  assert.equal(other!.action, "skip");
});

test("every serial already known means link, not create", () => {
  const [draft] = initialDrafts({ ...base, lines: [{ ...laptop, quantity: 1, serialNumbers: ["X1"] }] }, [
    { existingAssets: [{ serial: "X1", assetId: "a1", assetTag: "LAP-1", name: "L" }], stockItem: null, categoryId: null },
  ]);
  assert.equal(draft!.action, "link_assets");
});

test("draft checks", () => {
  const [draft] = initialDrafts({ ...base, lines: [laptop] }, []);
  assert.equal(draftProblem(draft!), "Choose a category.");
  assert.equal(draftProblem({ ...draft!, categoryId: "c", units: [{ tag: "A", serial: "" }, { tag: "a", serial: "" }] }), "Asset tags must be different.");
  assert.equal(draftProblem({ ...draft!, categoryId: "c", units: [{ tag: "", serial: "" }] }), "Every unit needs an asset tag.");
  assert.equal(draftProblem({ ...draft!, action: "receive_new", sku: "", quantity: "2" }), "Enter a SKU (letters, digits, . _ / -).");
  assert.equal(draftProblem({ ...draft!, action: "receive_existing", stockItem: null, quantity: "2" }), "Choose a stock item.");
  assert.equal(draftProblem({ ...draft!, action: "receive_existing", stockItem: { id: "s", code: "S", name: "S" }, quantity: "0" }), "Quantity must be a whole number of 1 or more.");
  assert.equal(draftProblem({ ...draft!, action: "skip" }), null);
  assert.equal(unitsFor({ ...laptop, serialNumbers: [], quantity: 2 }, undefined).length, 2);
  assert.equal(tagFromSerial("bad tag!"), "");
  assert.equal(skuFromPart(null), "");
});

test("a hand-added line starts ready to fill in and is checked like a read one", () => {
  const asset = manualLine("asset");
  assert.equal(asset.draft.action, "create_assets");
  assert.equal(asset.draft.units.length, 1);
  assert.equal(draftProblem(asset.draft), "Choose a category.");
  const stock = manualLine("stock");
  assert.equal(stock.draft.action, "receive_existing");
  assert.equal(draftProblem(stock.draft), "Choose a stock item.");
  assert.equal(draftProblem({ ...stock.draft, stockItem: { id: "s", code: "S", name: "S" } }), null);
});

test("linking existing assets needs at least one asset", () => {
  const { draft } = manualLine("asset");
  assert.equal(draftProblem({ ...draft, action: "link_assets", linkAssets: [] }), "Choose at least one asset to link.");
  assert.equal(draftProblem({ ...draft, action: "link_assets", linkAssets: [{ id: "a", code: "LAP-1", name: "L" }] }), null);
});
