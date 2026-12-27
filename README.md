# Trade Journal for Obsidian

Import a UTC day of derivatives activity into `Trade Journal/YYYY-MM-DD.md`. The desktop plugin reads fills, fees and funding on demand. It never submits, amends or cancels an order. There is no background polling or telemetry.

## Install from source

Use desktop Obsidian 1.5.7 or later. These shell commands were checked with Node.js 24 and npm 11. From the project root, set `VAULT` to an existing local vault that uses the default configuration folder.

```sh
npm ci --ignore-scripts
npm run build
VAULT="$HOME/Documents/MyVault"
PLUGIN="$VAULT/.obsidian/plugins/obsidian-trade-journal"
test -d "$VAULT/.obsidian" && mkdir -p "$PLUGIN" && cp main.js manifest.json "$PLUGIN/"
```

Restart Obsidian, enable community plugins in **Settings → Community plugins**, and enable **Trade Journal**. The build bundles the runtime dependencies. Only `main.js` and `manifest.json` go into the plugin directory.

## Import a day

1. **Keep the settings file local.** Exclude `.obsidian/plugins/obsidian-trade-journal/data.json` from sync, shared backups and version control before entering credentials. Obsidian stores the settings as unencrypted JSON. The journal notes also contain private financial information.
2. In **Settings → Trade Journal**, enable the venues you want. Use dedicated read-only keys with history access and no trading, withdrawal or transfer permissions. The plugin cannot enforce permissions at the exchange. Enter the key and secret in the masked fields. See the table below for additional fields and account types.
3. In the command palette, run **Trade Journal: Import a UTC day**. Pick a date and select **Import**. Today runs through the time you start the import.
4. Open the dated note. Put your own text outside the `trade-journal:start` and `trade-journal:end` comments. Reimporting replaces the entire generated section with the current selection of venues and symbols. Disabling a venue removes its rows on refresh. **Clear and disable** also removes its saved settings.

If a read fails, the plugin leaves the existing note unchanged. Check the account type, permissions, symbol, date and history limits. Repair missing or duplicate section markers before refreshing. Errors shown in Obsidian omit SDK request details.

## Venues and SDKs

This plugin uses the Siebly SDKs because their typed REST clients make the exchange parameters easy to check and handle signing, including the Coinbase authentication exchange. The plugin keeps the SDKs' broker and referral defaults. Hyperliquid reads use only a public address.

| Venue | History included in 0.1.0 | SDK |
| --- | --- | --- |
| Gate.io | USDT futures fills and signed account book entries | [gateio-api on npm](https://www.npmjs.com/package/gateio-api) · [GitHub](https://github.com/sieblyio/gateio-api) |
| KuCoin | Futures fills and private funding for one symbol, initially `XBTUSDTM`. Requires API passphrase | [kucoin-api on npm](https://www.npmjs.com/package/kucoin-api) · [GitHub](https://github.com/sieblyio/kucoin-api) |
| Coinbase | Advanced Trade Global Derivatives USDC perpetual transaction log. Use a CDP key name and its private key with newlines entered as literal `\n` | [coinbase-api on npm](https://www.npmjs.com/package/coinbase-api) · [GitHub](https://github.com/sieblyio/coinbase-api) |
| Kraken | Derivatives account log, including execution balance changes and realized funding | [@siebly/kraken-api on npm](https://www.npmjs.com/package/@siebly/kraken-api) · [GitHub](https://github.com/sieblyio/kraken-api) |
| HTX | Cross-margin linear swaps for one contract, initially `BTC-USDT` | [@siebly/htx-api on npm](https://www.npmjs.com/package/@siebly/htx-api) · [GitHub](https://github.com/sieblyio/htx-api) |
| Hyperliquid | Default perpetual market fills and funding. Enter the public account address only. Never enter a signing key or seed phrase | [@siebly/hyperliquid-api on npm](https://www.npmjs.com/package/@siebly/hyperliquid-api) · [GitHub](https://github.com/sieblyio/hyperliquid-api) |
| Binance | USDⓈ-M trades and funding income for one USDT symbol, initially `BTCUSDT` | [binance on npm](https://www.npmjs.com/package/binance) · [GitHub](https://github.com/sieblyio/binance) |
| Bybit | Unified linear transaction log, including settlement cash flow | [bybit-api on npm](https://www.npmjs.com/package/bybit-api) · [GitHub](https://github.com/sieblyio/bybit-api) |
| OKX | SWAP fills and funding bills. Requires API passphrase | [okx-api on npm](https://www.npmjs.com/package/okx-api) · [GitHub](https://github.com/sieblyio/okx-api) |
| Bitget | USDT futures fills and settlement fee bills. Requires API passphrase | [bitget-api on npm](https://www.npmjs.com/package/bitget-api) · [GitHub](https://github.com/sieblyio/bitget-api) |

## Reading the note

Net equals reported realized PnL plus signed fees and funding. Charges are negative and credits are positive. Each venue and currency has its own total. A fee in another asset gets a separate row. Sizes use the venue's units, which may be contracts. The plugin does no currency conversion, cost basis reconstruction or mark-to-market calculation. A dash in the summary means realized PnL was unavailable, including for KuCoin fills.

This excerpt was rendered from the offline Hyperliquid fixture.

```md
## Trade journal · 2026-12-01 UTC

### PnL

| Venue | Currency | Realized | Fees | Funding | Net |
| --- | --- | ---: | ---: | ---: | ---: |
| hyperliquid | USDC | 1 | -0.1 | -0.2 | 0.7 |

Fees and funding are signed. A dash in the summary means realized PnL was unavailable.

### Activity

| Time (UTC) | Venue | Market | Event | Size | Price | Currency | Realized | Fees | Funding |
| --- | --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: |
| 00:00:00.000 | hyperliquid | BTC | Buy | 2 | 5 | USDC | 1 | -0.1 | — |
| 00:00:00.000 | hyperliquid | BTC | Funding | — | — | USDC | — | — | -0.2 |
```

History depends on venue retention. An empty response for an old date can mean records have expired. Paged reads stop after 100 pages. The plugin rejects potentially truncated responses at 500 Kraken log entries, 50 HTX fills or financial records, 2,000 Hyperliquid fills or 500 funding entries, or 1,000 Binance trades or funding payments. A busy day can therefore fail to import. Check totals against venue statements, especially for liquidations, rebates or unusual settlement events.

## Verify the build

After installation of the development dependencies, run the following from the project root. Package verification requires `tar`.

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run verify:package
npm run test:live
```

Offline tests block network access for the SDK fixtures and use ephemeral test credentials. They exercise real SDK requests with intercepted responses, Markdown output, vault behavior and the public check's failure handling. The package check inspects the tarball and loads the installed bundle with a small Obsidian host stub.

Recorded output excerpts from Node.js 24 follow.

```text
ℹ tests 21
ℹ suites 0
ℹ pass 21
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0

PASS packed obsidian-trade-journal-0.1.0.tgz (5 files)
PASS secret and private path scan
PASS isolated offline install and plugin registration

SKIP set RUN_LIVE_TESTS=1 for keyless public reads
```

### Optional live check

This command contacts public production endpoints using SDK clients without credentials. It requests server time, tickers or midpoints and prints PASS or FAIL for each venue. Any failure sets a nonzero exit status. It never reads a private account or touches a vault.

```sh
RUN_LIVE_TESTS=1 npm run test:live
```

The recorded run above used the default gate. It establishes no live connectivity result.

## License

[MIT](LICENSE)
