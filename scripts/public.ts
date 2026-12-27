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
import { venues, type Venue } from "../src/journal";

const http = { timeout: 15000, maxRedirects: 0 };
const probes: Record<Venue, () => Promise<boolean>> = {
  gateio: async () =>
    (await new Gate({}, http).getServerTime()).server_time > 0,
  kucoin: async () => (await new Kucoin({}, http).getServerTime()).data > 0,
  coinbase: async () =>
    (await new CBAdvancedTradeGlobalClient({}, http).getTime()) > 0,
  kraken: async () =>
    (await new DerivativesClient({}, http).getTickers()).tickers.length > 0,
  htx: async () => (await new Htx({}, http).getTimestamp()).ts > 0,
  hyperliquid: async () =>
    Number((await new Hyperliquid({}, http).getAllMids()).BTC) > 0,
  binance: async () => (await new USDMClient({}, http).getServerTime()) > 0,
  bybit: async () =>
    Number(
      (await new RestClientV5({}, http).getServerTime()).result.timeSecond,
    ) > 0,
  okx: async () => (await new Okx({}, http).getServerTime()) > 0,
  bitget: async () =>
    Number((await new RestClientV2({}, http).getServerTime()).data.serverTime) >
    0,
};

export async function smoke(
  flag: string | undefined,
  report: (line: string) => void,
) {
  if (flag !== "1") {
    report("SKIP set RUN_LIVE_TESTS=1 for keyless public reads");
    return 0;
  }
  let failures = 0;
  for (const venue of venues) {
    const passed = await probes[venue]().catch(() => false);
    report((passed ? "PASS " : "FAIL ") + venue);
    if (!passed) failures++;
  }
  return failures ? 1 : 0;
}
