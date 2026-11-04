import assert from "node:assert/strict";
import { test } from "node:test";
import { csvCell, hiddenNotice } from "./people-visibility.ts";

  test("hidden notice", () => {
    assert.equal(hiddenNotice({ unlicensedHidden: 0, showHidden: false, searching: false }), null);
    assert.equal(hiddenNotice({ unlicensedHidden: 3, showHidden: false, searching: false }), "3 unlicensed hidden");
    assert.equal(hiddenNotice({ unlicensedHidden: 3, showHidden: true, searching: false }), "Showing 3 unlicensed");
    assert.equal(hiddenNotice({ unlicensedHidden: 1, showHidden: false, searching: true }), "Search includes 1 unlicensed person");
  });
  test("csv cells are formula-safe", () => {
    assert.equal(csvCell("=HYPERLINK(1)"), `"'=HYPERLINK(1)"`);
    assert.equal(csvCell('a"b'), `"a""b"`);
    assert.equal(csvCell(null), `""`);
  });
