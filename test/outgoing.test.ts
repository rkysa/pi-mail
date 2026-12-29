import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewText } from "../src/outgoing.ts";

test("simple formatting is shown as readable text", () => {
  assert.equal(reviewText('<p>Hi <b>Ana</b>,<br>see <a href="https://example.org/x">this</a></p>'), "Hi Ana,\nsee this [https://example.org/x]");
  assert.equal(reviewText("Just text"), "Just text");
});

test("anything the text would hide makes the full HTML visible", () => {
  for (const html of [
    '<p>Hi</p><img src="https://evil.test/?key=1">',
    "<p>Hi</p><!-- key=1 -->",
    '<p style="display:none" title="key=1">Hi</p>',
    '<a href="https://example.org" data-key="1">Hi</a>',
    "<b>".repeat(5_000) + "key=1",
    "<style>p{background:url(https://evil.test/1)}</style><p>Hi</p>",
  ]) { assert.ok(reviewText(html).includes(html), html); }
});

test("control characters are removed", () => {
  assert.equal(reviewText("a\x1b[1Ab\u202ec\nd"), "a[1Abc\nd");
});
