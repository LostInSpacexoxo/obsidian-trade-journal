# Trade Journal 0.1.0

## Goal

Import read-only execution history, fees and funding into dated Obsidian notes with auditable PnL tables.

## Decisions

- Build a desktop TypeScript plugin and bundle the ten named Siebly REST SDKs with their signing and attribution defaults intact. Use a market with funding history where available. Document each account scope.
- Run on demand for a UTC date. Keep credentials in local plugin settings only. Use a public address for Hyperliquid. No trading actions, telemetry or raw error logging.
- Show signed funding and fees alongside reported realized PnL by venue and currency. Preserve unknown amounts and avoid assuming a conversion rate or cost basis.
- Replace a delimited section of the daily note on repeat sync, preserving manual text. Fail closed on incomplete reads.

## Acceptance criteria

A configured venue can populate a dated Markdown note from SDK history. Repeated imports do not duplicate entries. Credentials never appear in notes or diagnostics. The desktop bundle installs without a runtime dependency install.

## Test plan

Exercise SDK requests against local fixtures, including failure and pagination cases. Check Markdown, arithmetic and vault writes. Run typecheck, lint, offline tests and build. Pack, scan and install in isolation. Provide a separately gated keyless public smoke test reporting each venue.

## Implementation scope

The release covers the derivatives account types in the README. KuCoin, HTX and Binance take a single configured contract. The other readers use the documented account or settlement scope. Reject a potentially truncated day on readers with a fixed result cap. A refresh replaces the complete generated section for the selected venues.

The production access prohibition limits verification to mocked SDK requests, including the public probe paths. The live command remains opt-in.
