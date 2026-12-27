import { afterEach, before, after, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, generateKeyPairSync } from "node:crypto";
import nock from "nock";
import { pull, type Account } from "../src/history";
import { period, render, venues, type Venue } from "../src/journal";

before(() => nock.disableNetConnect());
after(() => nock.enableNetConnect());
afterEach(() => {
  const pending = nock.pendingMocks();
  nock.cleanAll();
  assert.deepEqual(pending, []);
});
const date = "2026-12-01";
const { start } = period(date),
  ms = String(start),
  sec = start / 1000;
const usdt = "USDT";
const market = "BTCUSDT";
function account(venue: Venue): Account {
  const fake = () => randomBytes(32).toString("base64");
  const secret =
    venue === "coinbase"
      ? generateKeyPairSync("ec", { namedCurve: "prime256v1" })
          .privateKey.export({ format: "pem", type: "pkcs8" })
          .toString()
      : fake();
  return {
    key:
      venue === "hyperliquid" ? "0x" + randomBytes(20).toString("hex") : fake(),
    secret,
    passphrase: fake(),
    symbol: market,
  };
}
const fixtures: Record<Venue, () => void> = {
  gateio() {
    const gate = nock("https://api.gateio.ws");
    gate
      .get("/api/v4/futures/usdt/my_trades_timerange")
      .query(true)
      .reply(200, [
        { contract: "BTC_USDT", create_time: sec, price: "5", size: 2 },
      ]);
    gate
      .get("/api/v4/futures/usdt/account_book")
      .query(true)
      .reply(
        200,
        [
          { type: "fee", change: "-0.1" },
          { type: "fund", change: "-0.2" },
          { type: "pnl", change: "1" },
        ].map((x) => ({ ...x, time: sec, contract: "BTC_USDT" })),
      );
  },
  kucoin() {
    const k = nock("https://api-futures.kucoin.com");
    for (const currentPage of [1, 2])
      k.get("/api/v1/fills")
        .query((q) => q.currentPage === String(currentPage))
        .reply(200, {
          code: "200000",
          data: {
            currentPage,
            totalPage: 2,
            items: [
              {
                symbol: market,
                createdAt: start,
                side: "buy",
                size: 2,
                price: "5",
                feeCurrency: usdt,
                settleCurrency: usdt,
                fee: "0.05",
              },
            ],
          },
        });
    k.get("/api/v1/funding-history")
      .query((q) => q.startAt === ms)
      .reply(200, {
        code: "200000",
        data: {
          hasMore: false,
          dataList: [
            {
              timePoint: start,
              symbol: market,
              settleCurrency: usdt,
              funding: -0.2,
            },
          ],
        },
      });
  },
  coinbase() {
    const cb = nock("https://drb.coinbase.com");
    cb.post("/api/v2/public/auth").reply(200, {
      jsonrpc: "2.0",
      id: 1,
      result: {
        access_token: randomBytes(16).toString("hex"),
        expires_in: 900,
        token_type: "bearer",
      },
    });
    cb.post(
      "/api/v2",
      (body) => body.method === "private/get_transaction_log",
    ).reply(200, {
      jsonrpc: "2.0",
      id: 2,
      result: {
        continuation: null,
        logs: [
          {
            type: "trade",
            instrument_name: "BTC_USDC-PERPETUAL",
            currency: "USDC",
            timestamp: start,
            side: "open buy",
            amount: 2,
            price: 5,
            commission: 0.1,
            cashflow: 1,
            interest_pl: -0.2,
          },
        ],
      },
    });
  },
  kraken() {
    nock("https://futures.kraken.com")
      .get("/api/history/v3/account-log")
      .query(true)
      .reply(200, {
        logs: [
          {
            date: new Date(start).toISOString(),
            asset: "pi_xbtusd",
            execution: "fill",
            info: "futures trade",
            collateral: "usd",
            new_balance: 2,
            old_balance: 0,
            trade_price: 5,
            fee: 0.1,
            realized_funding: -0.2,
            realized_pnl: 1,
          },
        ],
      });
  },
  htx() {
    const h = nock("https://api.hbdm.com");
    h.post("/linear-swap-api/v3/swap_cross_matchresults_exact")
      .query(true)
      .reply(200, {
        code: 200,
        data: [
          {
            contract_code: market,
            trade_volume: 2,
            trade_price: 5,
            trade_fee: -0.1,
            fee_asset: usdt,
            create_date: start,
            direction: "buy",
            real_profit: 1,
          },
        ],
      });
    h.post("/linear-swap-api/v3/swap_financial_record_exact")
      .query(true)
      .reply(200, {
        code: 200,
        data: [
          {
            contract_code: market,
            asset: usdt,
            type: 31,
            amount: -0.2,
            ts: start,
          },
        ],
      });
  },
  hyperliquid() {
    const h = nock("https://api.hyperliquid.xyz");
    h.post("/info", (body) => body.type === "userFillsByTime").reply(200, [
      {
        time: start,
        coin: "BTC",
        side: "B",
        px: "5",
        sz: "2",
        fee: "0.1",
        feeToken: "USDC",
        closedPnl: "1",
      },
    ]);
    h.post("/info", (body) => body.type === "userFunding").reply(200, [
      { time: start, delta: { coin: "BTC", usdc: "-0.2" } },
    ]);
  },
  binance() {
    const b = nock("https://fapi.binance.com");
    b.get("/fapi/v1/userTrades")
      .query(true)
      .reply(200, [
        {
          symbol: market,
          time: start,
          price: "5",
          qty: "2",
          side: "BUY",
          commission: "0.1",
          commissionAsset: usdt,
          realizedPnl: "1",
        },
      ]);
    b.get("/fapi/v1/income")
      .query((q) => q.incomeType === "FUNDING_FEE")
      .reply(200, [
        { symbol: market, asset: usdt, time: start, income: "-0.2" },
      ]);
  },
  bybit() {
    nock("https://api.bybit.com")
      .get("/v5/account/transaction-log")
      .query(true)
      .reply(200, {
        retCode: 0,
        result: {
          nextPageCursor: "",
          list: [
            {
              type: "TRADE",
              side: "Buy",
              qty: "2",
              tradePrice: "5",
              fee: "0.1",
              cashFlow: "1",
            },
            { type: "SETTLEMENT", funding: "-0.2" },
          ].map((row) => ({
            ...row,
            transactionTime: ms,
            currency: usdt,
            symbol: market,
          })),
        },
      });
  },
  okx() {
    const o = nock("https://www.okx.com");
    o.get("/api/v5/trade/fills-history")
      .query(true)
      .reply(200, {
        code: "0",
        msg: "",
        data: [
          {
            instId: "BTC-USDT-SWAP",
            ts: ms,
            side: "buy",
            fillSz: "2",
            fillPx: "5",
            feeCcy: usdt,
            fee: "-0.1",
            fillPnl: "1",
          },
        ],
      });
    o.get("/api/v5/account/bills-archive")
      .query((q) => q.type === "8")
      .reply(200, {
        code: "0",
        msg: "",
        data: [{ instId: "BTC-USDT-SWAP", ts: ms, ccy: usdt, balChg: "-0.2" }],
      });
  },
  bitget() {
    const b = nock("https://api.bitget.com");
    b.get("/api/v2/mix/order/fill-history")
      .query(true)
      .reply(200, {
        code: "00000",
        data: {
          fillList: [
            {
              symbol: market,
              cTime: ms,
              price: "5",
              baseVolume: "2",
              side: "buy",
              profit: "1",
              feeDetail: [{ feeCoin: usdt, totalFee: "-0.1" }],
            },
          ],
        },
      });
    b.get("/api/v2/mix/account/bill")
      .query(true)
      .reply(200, {
        code: "00000",
        data: {
          bills: [
            {
              businessType: "contract_settle_fee",
              symbol: market,
              cTime: ms,
              amount: "-0.2",
              coin: usdt,
            },
          ],
        },
      });
  },
};
for (const venue of venues)
  test(venue + " SDK reads fills, fees and funding", async () => {
    fixtures[venue]();
    const settings = account(venue);
    const rows = await pull(venue, settings, period(date));
    const note = render(date, rows);
    assert.ok(note.includes("| Buy | 2 | 5 |"));
    assert.ok(
      note.includes(
        venue === "kucoin"
          ? "| — | -0.1 | -0.2 | — |"
          : "| 1 | -0.1 | -0.2 | 0.7 |",
      ),
    );
    for (const value of [settings.key, settings.secret, settings.passphrase])
      assert.ok(!note.includes(value));
  });

test("stop on exchange error even with a 200 response", async () => {
  nock("https://api.bybit.com")
    .get("/v5/account/transaction-log")
    .query(true)
    .reply(200, { retCode: 10003, result: { list: [] } });
  await assert.rejects(pull("bybit", account("bybit"), period(date)));
});
test("stop on repeated cursor", async () => {
  nock("https://api.bybit.com")
    .get("/v5/account/transaction-log")
    .query(true)
    .twice()
    .reply(200, { retCode: 0, result: { list: [{}], nextPageCursor: "same" } });
  await assert.rejects(pull("bybit", account("bybit"), period(date)));
});

test("Bybit settlement adds session PnL and funding once, excluding transfers", async () => {
  const list = [
    { type: "SETTLEMENT", cashFlow: "4.25", funding: "-0.8" },
    { type: "TRANSFER_IN", cashFlow: "1200", funding: "" },
  ].map((x) => ({
    ...x,
    currency: "USDC",
    symbol: "BTCPERP",
    transactionTime: ms,
  }));
  nock("https://api.bybit.com")
    .get("/v5/account/transaction-log")
    .query(true)
    .reply(200, { retCode: 0, result: { list, nextPageCursor: "" } });
  const note = render(
    date,
    await pull("bybit", account("bybit"), period(date)),
  );
  assert.match(note, /USDC \| 4.25 \| 0 \| -0.8 \| 3.45/);
});

test("an incomplete full page cannot be mistaken for a complete day", async () => {
  nock("https://www.okx.com")
    .get("/api/v5/trade/fills-history")
    .query(true)
    .reply(200, { code: "0", msg: "", data: Array(100).fill({}) });
  await assert.rejects(
    pull("okx", account("okx"), period(date)),
    /Incomplete history/,
  );
});
