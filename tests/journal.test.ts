import test from "node:test";
import assert from "node:assert/strict";
import { merge, render, period, type Entry } from "../src/journal";

const date = "2026-12-01";
const { start, end } = period(date);
const fill: Entry = {
  time: start,
  venue: "binance",
  market: "BTCUSDT",
  kind: "Buy",
  size: "1",
  price: "900",
  currency: "USDT",
  pnl: "0.3",
  fee: "-0.1",
};

test("UTC boundaries, exact signed amounts and separate currency totals", () => {
  assert.equal(end - start, 86_399_999);
  assert.throws(() => period("2026-02-29"));
  assert.throws(() => period("../invalid"));
  const block = render(date, [
    { ...fill, time: end + 1, market: "tomorrow" },
    {
      ...fill,
      time: end,
      kind: "Funding",
      funding: "-0.2",
      pnl: undefined,
      fee: undefined,
    },
    fill,
    { ...fill, kind: "Fee", currency: "BNB", pnl: undefined, fee: "0.02" },
  ]);
  assert.match(block, /binance \| USDT \| 0.3 \| -0.1 \| -0.2 \| 0 \|/);
  assert.match(block, /binance \| BNB \| 0 \| 0.02 \| 0 \| 0.02 \|/);
  assert.ok(block.indexOf("00:00:00") < block.indexOf("23:59:59"));
  assert.doesNotMatch(block, /tomorrow/);
});
test("unreported realized amounts keep net unknown and table cells cannot inject Markdown", () => {
  const block = render(date, [
    { ...fill, pnl: null, market: "A|B\n![[embed]]<script>" },
  ]);
  assert.match(block, /USDT \| — \| -0.1 \| 0 \| —/);
  assert.doesNotMatch(block, /A\|B|\[\[|<script>/);
  assert.throws(() => render(date, [{ ...fill, fee: "NaN" }]));
});
test("refresh preserves user text and refuses broken sections", () => {
  const block = render(date, [fill]);
  const note = merge("intro", block) + "\nending";
  assert.equal(merge(note, block), note);
  const next = merge(note, render(date, []));
  assert.ok(next.startsWith("intro") && next.endsWith("ending"));
  assert.doesNotMatch(next, /BTCUSDT/);
  assert.throws(() => merge(note + note, block));
  assert.throws(() => merge(note.slice(0, note.indexOf("BTCUSDT")), block));
});
