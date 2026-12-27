import { test } from "node:test";
import assert from "node:assert/strict";
import nock from "nock";
import { smoke } from "../scripts/public";
import { venues } from "../src/journal";

test("public check requires exact opt-in and reports all venues even on failure", async () => {
  nock.disableNetConnect();
  try {
    const output: string[] = [];
    const record = (line: string) => output.push(line);
    assert.equal(await smoke("true", record), 0);
    assert.match(output.pop()!, /^SKIP/);
    const now = Date.now();
    nock("https://api.gateio.ws")
      .get("/api/v4/spot/time")
      .reply(200, { server_time: now });
    nock("https://api-futures.kucoin.com")
      .get("/api/v1/timestamp")
      .reply(200, { code: "200000", data: now });
    nock("https://drb.coinbase.com")
      .post("/api/v2", (body) => body.method === "public/get_time")
      .reply(200, { jsonrpc: "2.0", id: 1, result: now });
    nock("https://futures.kraken.com")
      .get("/derivatives/api/v3/tickers")
      .reply(503);
    nock("https://api.hbdm.com")
      .get("/api/v1/timestamp")
      .reply(200, { ts: now, status: "ok" });
    nock("https://api.hyperliquid.xyz")
      .post("/info", { type: "allMids" })
      .reply(200, { BTC: "50000" });
    nock("https://fapi.binance.com")
      .get("/fapi/v1/time")
      .reply(200, { serverTime: now });
    nock("https://api.bybit.com")
      .get("/v5/market/time")
      .reply(200, { retCode: 0, result: { timeSecond: String(now / 1000) } });
    nock("https://www.okx.com")
      .get("/api/v5/public/time")
      .reply(200, { code: "0", msg: "", data: [{ ts: String(now) }] });
    nock("https://api.bitget.com")
      .get("/api/v2/public/time")
      .reply(200, { code: "00000", data: { serverTime: String(now) } });
    assert.equal(await smoke("1", record), 1);
    assert.deepEqual(nock.pendingMocks(), []);
    assert.deepEqual(
      output,
      venues.map((v) => (v === "kraken" ? "FAIL " : "PASS ") + v),
    );
  } finally {
    nock.cleanAll();
    nock.enableNetConnect();
  }
});
