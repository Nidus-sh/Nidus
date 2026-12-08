import assert from "node:assert/strict";
import test from "node:test";
import { filterLocations, prepareLocations, type LocationOption } from "./location-picker.ts";

const SAMPLE: LocationOption[] = [
  { id: "room-4a", name: "Room 4A", parentId: "floor-4", path: "/chicago/floor-4/room-4a", code: "CHI-4A", kindName: "Room" },
  { id: "nyc", name: "New York", parentId: null, path: "/new-york", code: "NYC", kindName: "Site", address: "350 5th Ave" },
  { id: "chi", name: "Chicago", parentId: null, path: "/chicago", code: "CHI", kindName: "Site" },
  { id: "floor-4", name: "Floor 4", parentId: "chi", path: "/chicago/floor-4", kindName: "Building" },
  { id: "storage", name: "Storage", parentId: "nyc", path: "/new-york/storage", kindName: "Closet" },
];

test("prepareLocations orders parents before children with readable trails", () => {
  const prepared = prepareLocations(SAMPLE);
  assert.deepEqual(
    prepared.map((row) => row.id),
    ["chi", "floor-4", "room-4a", "nyc", "storage"],
  );
  const room = prepared.find((row) => row.id === "room-4a")!;
  assert.deepEqual(room.trail, ["Chicago", "Floor 4"]);
  assert.equal(room.subtitle, "Chicago / Floor 4 · CHI-4A");
});

test("prepareLocations preserves order when parentId is absent", () => {
  const flat: LocationOption[] = [
    { id: "b", name: "Bin B", detail: "12 on hand" },
    { id: "a", name: "Bin A", detail: "3 on hand" },
  ];
  const prepared = prepareLocations(flat);
  assert.deepEqual(
    prepared.map((row) => row.id),
    ["b", "a"],
  );
  assert.equal(prepared[0]?.subtitle, "12 on hand");
});

test("filterLocations matches multi-word queries across name, parent trail, code, kind, and address", () => {
  const prepared = prepareLocations(SAMPLE);

  assert.deepEqual(
    filterLocations(prepared, "chi 4a").map((row) => row.id),
    ["room-4a"],
  );
  assert.deepEqual(
    filterLocations(prepared, "chicago room").map((row) => row.id),
    ["room-4a"],
  );
  assert.deepEqual(
    filterLocations(prepared, "350 5th").map((row) => row.id),
    ["nyc"],
  );
  assert.deepEqual(
    filterLocations(prepared, "closet").map((row) => row.id),
    ["storage"],
  );
  assert.equal(filterLocations(prepared, "   ").length, SAMPLE.length);
  assert.deepEqual(filterLocations(prepared, "nonexistent"), []);
});
