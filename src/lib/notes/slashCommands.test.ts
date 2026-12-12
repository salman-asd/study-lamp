import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SLASH_COMMANDS, filterCommands } from "./slashCommands";

describe("slash command ranking", () => {
  it("returns every command for an empty query", () => {
    assert.deepEqual(filterCommands("").map((command) => command.id), SLASH_COMMANDS.map((command) => command.id));
    assert.deepEqual(filterCommands("   ").length, SLASH_COMMANDS.length);
  });

  it("ranks headings first for 'head'", () => {
    const ids = filterCommands("head").map((command) => command.id);
    assert.deepEqual(ids.slice(0, 3), ["h1", "h2", "h3"]);
  });

  it("matches a two-word query and returns only the exact command", () => {
    assert.deepEqual(filterCommands("heading 1").map((command) => command.id), ["h1"]);
  });

  it("returns nothing when a word matches nothing", () => {
    assert.deepEqual(filterCommands("zzzz"), []);
    assert.deepEqual(filterCommands("heading zzzz"), []);
  });

  it("does not duplicate commands and has unique ids", () => {
    const ids = SLASH_COMMANDS.map((command) => command.id);
    assert.equal(new Set(ids).size, ids.length);
    const filtered = filterCommands("list");
    assert.equal(new Set(filtered.map((command) => command.id)).size, filtered.length);
  });
});
