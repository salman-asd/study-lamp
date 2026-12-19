import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_BOOKMARK_SECONDS, clampToDuration, formatTimestamp, momentHref, parseStartSeconds, parseTimestamp,
} from "./bookmarkTime";

describe("bookmarkTime: parseTimestamp", () => {
  it("parses h:mm:ss, mm:ss and plain seconds", () => {
    assert.equal(parseTimestamp("1:02:03"), 3723);
    assert.equal(parseTimestamp("62:03"), 3723);
    assert.equal(parseTimestamp("123"), 123);
    assert.equal(parseTimestamp("0:00"), 0);
    assert.equal(parseTimestamp(" 12:34 "), 754);
  });
  it("rejects empty, negative, non-numeric and malformed input", () => {
    assert.equal(parseTimestamp(""), null);
    assert.equal(parseTimestamp("   "), null);
    assert.equal(parseTimestamp("-5"), null);
    assert.equal(parseTimestamp("abc"), null);
    assert.equal(parseTimestamp("1:2:3:4"), null);
    assert.equal(parseTimestamp("1:xx"), null);
    assert.equal(parseTimestamp("1:60"), null);
    assert.equal(parseTimestamp("1:60:00"), null);
    assert.equal(parseTimestamp("1:00:60"), null);
    assert.equal(parseTimestamp("12:34abc"), null);
  });
  it("rejects values past the 48 h cap", () => {
    assert.equal(parseTimestamp(String(MAX_BOOKMARK_SECONDS + 1)), null);
    assert.equal(parseTimestamp(String(MAX_BOOKMARK_SECONDS)), MAX_BOOKMARK_SECONDS);
  });
});

describe("bookmarkTime: formatTimestamp", () => {
  it("formats with and without hours", () => {
    assert.equal(formatTimestamp(3723), "1:02:03");
    assert.equal(formatTimestamp(62), "1:02");
    assert.equal(formatTimestamp(5), "0:05");
    assert.equal(formatTimestamp(0), "0:00");
    assert.equal(formatTimestamp(3600), "1:00:00");
  });
  it("round-trips with parseTimestamp", () => {
    for (const value of [0, 5, 59, 60, 62, 754, 3599, 3600, 3723, 86399]) {
      assert.equal(parseTimestamp(formatTimestamp(value)), value);
    }
  });
  it("never returns NaN or negative output", () => {
    assert.equal(formatTimestamp(Number.NaN), "0:00");
    assert.equal(formatTimestamp(-10), "0:00");
  });
});

describe("bookmarkTime: clampToDuration", () => {
  it("clamps to duration minus half a second when known", () => {
    assert.equal(clampToDuration(100, 60), 59.5);
    assert.equal(clampToDuration(30, 60), 30);
    assert.equal(clampToDuration(30, null), 30);
    assert.equal(clampToDuration(30, 0), 30);
  });
  it("caps at the 48 h limit when duration is unknown", () => {
    assert.equal(clampToDuration(999999, null), MAX_BOOKMARK_SECONDS);
    assert.equal(clampToDuration(-5, null), 0);
    assert.equal(clampToDuration(Number.NaN, 100), 0);
  });
});

describe("bookmarkTime: momentHref and parseStartSeconds", () => {
  it("builds the shared and personal video links with ?t=", () => {
    assert.equal(momentHref("v1", 754, { playlistId: "pl1" }), "/video/v1?playlist=pl1&t=754");
    assert.equal(momentHref("v1", 754), "/video/v1?t=754");
    assert.equal(momentHref("v1", 754, { playlistId: "pl1", personal: true }), "/playlists/pl1/v1?t=754");
    assert.equal(momentHref("v1", 12.6), "/video/v1?t=13");
  });
  it("parses ?t= values and ignores garbage", () => {
    assert.equal(parseStartSeconds("754"), 754);
    assert.equal(parseStartSeconds("0"), 0);
    assert.equal(parseStartSeconds(null), null);
    assert.equal(parseStartSeconds(""), null);
    assert.equal(parseStartSeconds("-3"), null);
    assert.equal(parseStartSeconds("12abc"), null);
    assert.equal(parseStartSeconds(String(MAX_BOOKMARK_SECONDS + 1)), null);
  });
});
