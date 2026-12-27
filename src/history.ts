import { RestClient as Gate } from "gateio-api";
import { FuturesClient as Kucoin } from "kucoin-api";
import { CBAdvancedTradeGlobalClient } from "coinbase-api";
import { DerivativesClient } from "@siebly/kraken-api";
import { FuturesClient as Htx } from "@siebly/htx-api";
import { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
import { USDMClient } from "binance";
import { RestClientV5 } from "bybit-api";
import { RestClient as Okx } from "okx-api";
import { RestClientV2 } from "bitget-api";
import { decimal, type Entry, type Venue } from "./journal";

export interface Account {
  key: string;
  secret: string;
  passphrase: string;
  symbol: string;
}
type Range = { start: number; end: number };
type Reader = (account: Account, range: Range) => Promise<Entry[]>;
const http = { adapter: "http", timeout: 15000, maxRedirects: 0 };
const auth = ({ key, secret }: Account) => ({ apiKey: key, apiSecret: secret });
const negative = (x: number | string) => decimal(x).negated().toFixed();

function trade(side: string, size: number | string, price: number | string) {
  const direction = side.toLowerCase().split(" ").at(-1);
  if (direction !== "buy" && direction !== "sell") throw Error("Missing side");
  return {
    kind: direction === "buy" ? ("Buy" as const) : ("Sell" as const),
    size: decimal(size).abs().toFixed(),
    price: decimal(price).toFixed(),
  };
}

function funding(
  venue: Venue,
  time: number,
  market: string,
  currency: string,
  value: number | string,
): Entry {
  return {
    venue,
    time,
    market,
    currency,
    kind: "Funding",
    funding: decimal(value).toFixed(),
  };
}

function check(valid: unknown): asserts valid {
  if (!valid) throw Error("Incomplete history");
}

// Bound even a misbehaving API. Never publish a partial day after hitting a cap.
async function pages<T, C>(
  first: C,
  read: (cursor: C) => Promise<{ items: T[]; next?: C | null }>,
) {
  const result: T[] = [];
  const seen = new Set<C>();
  let cursor = first;
  for (let i = 0; i < 100; i++) {
    check(!seen.has(cursor));
    seen.add(cursor);
    const { items, next } = await read(cursor);
    check(Array.isArray(items));
    result.push(...items);
    if (next == null || next === "") return result;
    check(items.length > 0);
    cursor = next;
  }
  throw Error("Too many pages");
}
function nextId(length: number, id?: string) {
  if (length < 100) return null;
  check(id);
  return id;
}

function offsetPages<T>(limit: number, read: (offset: number) => Promise<T[]>) {
  return pages(0, async (offset) => {
    const items = await read(offset);
    return { items, next: items.length === limit ? offset + limit : null };
  });
}

const gateio: Reader = async (account, { start, end }) => {
  const client = new Gate(auth(account), http);
  const query = {
    settle: "usdt" as const,
    from: start / 1000,
    to: Math.floor(end / 1000),
    limit: 100,
  };
  const fills = await offsetPages(query.limit, (offset) =>
    client.getFuturesTradingHistoryByTimeRange({ ...query, offset }),
  );
  const book = await offsetPages(query.limit, (offset) =>
    client.getFuturesAccountBook({ ...query, offset }),
  );
  // The account book gives signed changes for fees, including rebates.
  const rows: Entry[] = fills.map((x) => ({
    venue: "gateio",
    market: x.contract,
    time: x.create_time * 1000,
    currency: "USDT",
    ...trade(x.size > 0 ? "buy" : "sell", x.size, x.price),
  }));
  for (const x of book) {
    const base = {
      venue: "gateio" as const,
      market: x.contract || "Futures",
      time: x.time * 1000,
      currency: "USDT",
    };
    const change = decimal(x.change).toFixed();
    if (x.type === "fee" || x.type === "point_fee")
      rows.push({
        ...base,
        kind: "Fee",
        currency: x.type === "fee" ? "USDT" : "POINT",
        fee: change,
      });
    if (x.type === "pnl") rows.push({ ...base, kind: "PnL", pnl: change });
    if (x.type === "fund")
      rows.push({ ...base, kind: "Funding", funding: change });
  }
  return rows;
};

const kucoin: Reader = async (account, { start, end }) => {
  const client = new Kucoin(
    { ...auth(account), apiPassphrase: account.passphrase },
    http,
  );
  const query = { symbol: account.symbol, startAt: start, endAt: end };
  const fills = await pages(1, async (currentPage) => {
    const { data } = await client.getFills({
      ...query,
      currentPage,
      pageSize: 100,
    });
    check(
      Number.isInteger(data.totalPage) &&
        (data.totalPage === 0 || data.currentPage === currentPage),
    );
    return {
      items: data.items,
      next: currentPage < data.totalPage ? currentPage + 1 : null,
    };
  });
  const payments = await pages(0, async (offset) => {
    // The funding SDK type still lists from/to. The REST endpoint uses startAt/endAt.
    const { data } = await client.getFundingHistory({
      ...query,
      offset,
      maxCount: 100,
    });
    check(typeof data.hasMore === "boolean");
    return {
      items: data.dataList,
      next: data.hasMore ? offset + data.dataList.length : null,
    };
  });
  const rows: Entry[] = [];
  for (const x of fills) {
    const base = {
      venue: "kucoin" as const,
      time: x.createdAt,
      market: x.symbol,
      currency: x.settleCurrency,
    };
    rows.push({ ...base, ...trade(x.side, x.size, x.price), pnl: null });
    rows.push({
      ...base,
      kind: "Fee",
      currency: x.feeCurrency,
      fee: negative(x.fee),
    });
  }
  return rows.concat(
    payments.map((x) =>
      funding("kucoin", x.timePoint, x.symbol, x.settleCurrency, x.funding),
    ),
  );
};

const coinbase: Reader = async (account, { start, end }) => {
  const client = new CBAdvancedTradeGlobalClient(
    { cdpApiKey: { name: account.key, privateKey: account.secret } },
    http,
  );
  const logs = await pages(
    undefined as number | undefined,
    async (continuation) => {
      const data = await client.getTransactionLog({
        currency: "USDC",
        start_timestamp: start,
        end_timestamp: end,
        count: 250,
        continuation,
      });
      return { items: data.logs, next: data.continuation };
    },
  );
  const rows: Entry[] = [];
  for (const x of logs) {
    if (!x.instrument_name?.endsWith("-PERPETUAL")) continue;
    const base = {
      venue: "coinbase" as const,
      time: x.timestamp,
      market: x.instrument_name,
      currency: x.currency,
    };
    if (x.type === "trade") {
      check(x.side && x.amount != null && x.price != null);
      rows.push({
        ...base,
        ...trade(x.side, x.amount, x.price),
        fee: negative(x.commission),
        pnl: decimal(x.cashflow).toFixed(),
      });
    }
    // interest_pl is incremental. total_interest_pl is a session accumulator.
    if (x.interest_pl)
      rows.push({ ...base, kind: "Funding", funding: String(x.interest_pl) });
  }
  return rows;
};

const kraken: Reader = async (account, { start, end }) => {
  const client = new DerivativesClient(auth(account), http);
  const { logs } = await client.getAccountLog({
    since: start,
    before: end + 1,
    count: 500,
  });
  check(logs.length < 500);
  const rows: Entry[] = [];
  for (const x of logs) {
    const time = Date.parse(x.date);
    const currency = x.collateral || x.asset;
    const market = x.contract || x.asset;
    if (x.execution && x.trade_price) {
      const qty = decimal(x.new_balance).minus(x.old_balance);
      rows.push({
        venue: "kraken",
        time,
        market,
        currency,
        ...trade(qty.gt(0) ? "buy" : "sell", qty.toFixed(), x.trade_price),
        fee: negative(x.fee ?? 0),
        pnl: x.realized_pnl == null ? null : String(x.realized_pnl),
      });
    }
    if (x.realized_funding)
      rows.push(funding("kraken", time, market, currency, x.realized_funding));
  }
  return rows;
};

const htx: Reader = async (account, { start, end }) => {
  const client = new Htx(auth(account), http);
  const query = {
    contract: account.symbol,
    start_time: start,
    end_time: end,
    direct: "prev" as const,
  };
  const fills = await client.getLinearSwapCrossFillsExact({
    ...query,
    trade_type: 0,
  });
  const payments = await client.getLinearSwapFinancialRecordsExact({
    ...query,
    mar_acct: "USDT",
    type: "30,31",
  });
  check(
    fills.code === 200 &&
      payments.code === 200 &&
      fills.data.length < 50 &&
      payments.data.length < 50,
  );
  const rows: Entry[] = fills.data.map((x) => ({
    venue: "htx",
    market: x.contract_code,
    time: x.create_date,
    currency: x.fee_asset,
    ...trade(x.direction, x.trade_volume, x.trade_price),
    fee: decimal(x.trade_fee).toFixed(),
    pnl: x.real_profit == null ? null : String(x.real_profit),
  }));
  return rows.concat(
    payments.data
      .filter((x) => [30, 31].includes(x.type))
      .map((x) => funding("htx", x.ts, x.contract_code, x.asset, x.amount)),
  );
};

const hyperliquid: Reader = async (account, { start, end }) => {
  const client = new Hyperliquid({}, http);
  const query = { user: account.key, startTime: start, endTime: end };
  const fills = await client.getUserFillsByTime(query);
  const payments = await client.getUserFundingHistory(query);
  check(fills.length < 2000 && payments.length < 500);
  const rows: Entry[] = fills
    .filter(
      (x) =>
        !x.coin.startsWith("@") &&
        !x.coin.includes("/") &&
        !x.coin.includes(":"),
    )
    .map((x) => ({
      venue: "hyperliquid",
      time: x.time,
      market: x.coin,
      currency: x.feeToken,
      ...trade(x.side === "B" ? "buy" : "sell", x.sz, x.px),
      fee: negative(x.fee),
      pnl: decimal(x.closedPnl).toFixed(),
    }));
  return rows.concat(
    payments
      .filter((x) => !x.delta.coin.includes(":"))
      .map((x) =>
        funding("hyperliquid", x.time, x.delta.coin, "USDC", x.delta.usdc),
      ),
  );
};

const binance: Reader = async (account, { start, end }) => {
  const client = new USDMClient(
    { api_key: account.key, api_secret: account.secret },
    http,
  );
  const query = {
    symbol: account.symbol,
    startTime: start,
    endTime: end,
    limit: 1000,
  };
  const fills = await client.getAccountTrades(query);
  const payments = await client.getIncomeHistory({
    ...query,
    incomeType: "FUNDING_FEE",
  });
  check(fills.length < query.limit && payments.length < query.limit);
  const rows: Entry[] = [];
  for (const x of fills) {
    const base = { venue: "binance" as const, market: x.symbol, time: x.time };
    rows.push({
      ...base,
      ...trade(x.side, x.qty, x.price),
      currency: "USDT",
      pnl: decimal(x.realizedPnl).toFixed(),
    });
    rows.push({
      ...base,
      kind: "Fee",
      currency: x.commissionAsset,
      fee: negative(x.commission),
    });
  }
  return rows.concat(
    payments.map((x) =>
      funding("binance", x.time, x.symbol || account.symbol, x.asset, x.income),
    ),
  );
};

const bybit: Reader = async (account, { start, end }) => {
  const client = new RestClientV5(
    { key: account.key, secret: account.secret },
    http,
  );
  const logs = await pages("", async (cursor) => {
    const data = await client.getTransactionLog({
      category: "linear",
      startTime: start,
      endTime: end,
      limit: 50,
      cursor: cursor || undefined,
    });
    check(
      data.retCode === 0 &&
        (data.result.list.length < 50 ||
          typeof data.result.nextPageCursor === "string"),
    );
    return { items: data.result.list, next: data.result.nextPageCursor };
  });
  const rows: Entry[] = [];
  for (const x of logs) {
    const base = {
      venue: "bybit" as const,
      market: x.symbol,
      time: Number(x.transactionTime),
      currency: x.currency,
    };
    if (x.type === "TRADE")
      rows.push({
        ...base,
        ...trade(x.side, x.qty, x.tradePrice),
        fee: negative(x.fee),
        pnl: decimal(x.cashFlow).toFixed(),
      });
    if (x.type === "SETTLEMENT" && x.cashFlow && !decimal(x.cashFlow).isZero())
      rows.push({ ...base, kind: "PnL", pnl: x.cashFlow });
    if (x.funding && !decimal(x.funding).isZero())
      rows.push({ ...base, kind: "Funding", funding: x.funding });
  }
  return rows;
};

const okx: Reader = async (account, { start, end }) => {
  const client = new Okx(
    { ...auth(account), apiPass: account.passphrase },
    http,
  );
  const query = {
    instType: "SWAP" as const,
    begin: String(start),
    end: String(end),
    limit: "100",
  };
  const fills = await pages("", async (cursor) => {
    const items = await client.getFillsHistory({
      ...query,
      after: cursor || undefined,
    });
    return { items, next: nextId(items.length, items.at(-1)?.billId) };
  });
  const payments = await pages("", async (cursor) => {
    const items = await client.getBillsArchive({
      ...query,
      type: "8",
      after: cursor || undefined,
    });
    return { items, next: nextId(items.length, items.at(-1)?.billId) };
  });
  const rows: Entry[] = fills.map((x) => ({
    venue: "okx",
    market: x.instId,
    time: Number(x.ts),
    currency: x.feeCcy,
    ...trade(x.side, x.fillSz, x.fillPx),
    fee: decimal(x.fee).toFixed(),
    pnl: "fillPnl" in x && typeof x.fillPnl === "string" ? x.fillPnl : null,
  }));
  return rows.concat(
    payments.map((x) =>
      funding("okx", Number(x.ts), x.instId, x.ccy, x.balChg),
    ),
  );
};

const bitget: Reader = async (account, { start, end }) => {
  const client = new RestClientV2(
    { ...auth(account), apiPass: account.passphrase },
    http,
  );
  const query = {
    productType: "USDT-FUTURES" as const,
    startTime: String(start),
    endTime: String(end),
    limit: "100",
  };
  const fills = await pages("", async (cursor) => {
    const { data } = await client.getFuturesHistoricOrderFills({
      ...query,
      idLessThan: cursor || undefined,
    });
    return {
      items: data.fillList,
      next: nextId(data.fillList.length, data.endId),
    };
  });
  const payments = await pages("", async (cursor) => {
    const { data } = await client.getFuturesAccountBills({
      ...query,
      businessType: "contract_settle_fee",
      idLessThan: cursor || undefined,
    });
    return {
      items: data.bills,
      next: nextId(data.bills.length, data.endId),
    };
  });
  const rows: Entry[] = [];
  for (const x of fills) {
    const base = {
      venue: "bitget" as const,
      time: Number(x.cTime),
      market: x.symbol,
    };
    rows.push({
      ...base,
      currency: "USDT",
      ...trade(x.side, x.baseVolume, x.price),
      pnl: decimal(x.profit).toFixed(),
    });
    for (const fee of x.feeDetail)
      rows.push({
        ...base,
        kind: "Fee",
        currency: fee.feeCoin,
        fee: decimal(fee.totalFee).toFixed(),
      });
  }
  return rows.concat(
    payments
      .filter((x) => x.businessType === "contract_settle_fee")
      .map((x) =>
        funding("bitget", Number(x.cTime), x.symbol, x.coin, x.amount),
      ),
  );
};

const readers: Record<Venue, Reader> = {
  gateio,
  kucoin,
  coinbase,
  kraken,
  htx,
  hyperliquid,
  binance,
  bybit,
  okx,
  bitget,
};
export const pull = (venue: Venue, account: Account, range: Range) =>
  readers[venue](account, range);
