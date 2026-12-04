import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptResponse, overlaps, parseSeconds, resultStatus, sameSettings, validateInterval } from "./session.ts";

const s = { start: 0.1, end: 1.4, reduction: 90 };

test("a result is current only for the same recording, profile and Reduction", () => {
  const result = { recordingId: 3, settings: s };
  assert.equal(resultStatus(null, 3, s), "none");
  assert.equal(resultStatus(result, 3, s), "current");
  assert.equal(resultStatus(result, 3, { ...s, reduction: 60 }), "outdated");
  assert.equal(resultStatus(result, 3, { ...s, start: 0.2 }), "outdated");
  assert.equal(resultStatus(result, 3, { ...s, end: 1.5 }), "outdated");
  assert.equal(resultStatus(result, 3, null), "outdated"); // profile cleared after the result
  assert.equal(resultStatus(result, 4, s), "none"); // another recording is loaded
  assert.equal(resultStatus(result, null, s), "none");
});

test("settings compare on the millisecond grid, not by float noise", () => {
  assert.ok(sameSettings(s, { start: 0.1 + 1e-9, end: 1.4, reduction: 90 }));
  assert.ok(!sameSettings(s, { start: 0.101, end: 1.4, reduction: 90 }));
});

test("late responses never replace newer state", () => {
  // The user applied twice, then loaded a new recording.
  assert.equal(acceptResponse({ recordingId: 1, seq: 2 }, { recordingId: 1, seq: 2 }), true);
  assert.equal(acceptResponse({ recordingId: 1, seq: 1 }, { recordingId: 1, seq: 2 }), false); // older request
  assert.equal(acceptResponse({ recordingId: 1, seq: 2 }, { recordingId: 2, seq: 2 }), false); // other recording
  assert.equal(acceptResponse({ recordingId: 1, seq: 2 }, { recordingId: null, seq: 2 }), false);
});

test("interval validation mirrors the server and explains the problem", () => {
  assert.equal(validateInterval(0.1, 1.4, 7.855, 0.25), null);
  assert.match(validateInterval(NaN, 1, 5, 0.25) ?? "", /Enter a start/);
  assert.match(validateInterval(-0.1, 1, 5, 0.25) ?? "", /before 0/);
  assert.match(validateInterval(0, 9, 5, 0.25) ?? "", /after the end/);
  assert.match(validateInterval(2, 1, 5, 0.25) ?? "", /later than start/);
  assert.match(validateInterval(1, 1.1, 5, 0.25) ?? "", /at least 0.25/);
  assert.equal(validateInterval(0, 5, 5, 0.25), null); // up to the very end is allowed
});

test("number fields parse predictably", () => {
  assert.ok(Number.isNaN(parseSeconds("")));
  assert.ok(Number.isNaN(parseSeconds("  ")));
  assert.ok(Number.isNaN(parseSeconds("abc")));
  assert.equal(parseSeconds(" 1.25 "), 1.25);
});

test("overlap detection for the marked phrase warning", () => {
  assert.ok(overlaps({ start: 1, end: 3 }, { start: 2, end: 4 }));
  assert.ok(!overlaps({ start: 0.1, end: 1.4 }, { start: 2.059, end: 6.892 }));
  assert.ok(!overlaps({ start: 1, end: 2 }, { start: 2, end: 3 })); // touching is not overlapping
});
