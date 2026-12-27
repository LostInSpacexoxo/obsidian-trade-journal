import Decimal from "decimal.js";

export const venues = [
  "gateio",
  "kucoin",
  "coinbase",
  "kraken",
  "htx",
  "hyperliquid",
  "binance",
  "bybit",
  "okx",
  "bitget",
] as const;
export type Venue = (typeof venues)[number];
export interface Entry {
  venue: Venue;
  market: string;
  time: number;
  kind: "Buy" | "Sell" | "Funding" | "Fee" | "PnL";
  price?: string;
  size?: string;
  currency: string;
  // null means the venue did not provide realized PnL. An absent field has no effect.
  pnl?: string | null;
  fee?: string;
  funding?: string;
}
export function period(date: string) {
  const start = Date.parse(date + "T00:00:00Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(start) ||
    new Date(start).toISOString().slice(0, 10) !== date
  )
    throw Error("Invalid date");
  return { start, end: start + 86_399_999 };
}

const Amount = Decimal.clone({ precision: 64 });
export function decimal(value: string | number) {
  if (!/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(String(value)))
    throw Error("Invalid amount");
  const n = new Amount(value);
  if (Math.abs(n.e) > 100) throw Error("Amount out of range");
  return n;
}

function cell(value: string) {
  if (!value?.trim()) throw Error("Missing field");
  return value
    .replace(/[\r\n]/g, " ")
    .replace(/[|<>[\]\\`*_!&~$#]/g, (char) => "&#" + char.charCodeAt(0) + ";");
}
const begin = "<!-- trade-journal:start -->";
const finish = "<!-- trade-journal:end -->";

export function render(date: string, entries: Entry[]) {
  const { start, end } = period(date);
  const totals = new Map<
    string,
    { pnl: Decimal | null; fee: Decimal; funding: Decimal }
  >();
  const rows = entries
    .filter((row) => {
      if (!Number.isFinite(row.time)) throw Error("Missing time");
      return row.time >= start && row.time <= end;
    })
    .sort((a, b) => a.time - b.time)
    .map((row) => {
      const key = row.venue + " | " + cell(row.currency.toUpperCase());
      const total = totals.get(key) ?? {
        pnl: decimal(0),
        fee: decimal(0),
        funding: decimal(0),
      };
      if (row.pnl === null) total.pnl = null;
      else if (row.pnl !== undefined && total.pnl !== null)
        total.pnl = total.pnl.plus(decimal(row.pnl));
      total.fee = total.fee.plus(decimal(row.fee ?? 0));
      total.funding = total.funding.plus(decimal(row.funding ?? 0));
      totals.set(key, total);
      const amounts = [row.size, row.price, row.pnl, row.fee, row.funding].map(
        (x) => (x == null ? "—" : decimal(x).toFixed()),
      );
      return (
        "| " +
        [
          new Date(row.time).toISOString().slice(11, -1),
          row.venue,
          cell(row.market),
          row.kind,
          ...amounts.slice(0, 2),
          cell(row.currency.toUpperCase()),
          ...amounts.slice(2),
        ].join(" | ") +
        " |"
      );
    });
  const summary = [...totals]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([key, { pnl, fee, funding }]) =>
        "| " +
        [
          key,
          pnl?.toFixed() ?? "—",
          fee.toFixed(),
          funding.toFixed(),
          pnl?.plus(fee).plus(funding).toFixed() ?? "—",
        ].join(" | ") +
        " |",
    );
  return [
    begin,
    "## Trade journal · " + date + " UTC",
    "",
    ...(rows.length
      ? [
          "### PnL",
          "",
          "| Venue | Currency | Realized | Fees | Funding | Net |",
          "| --- | --- | ---: | ---: | ---: | ---: |",
          ...summary,
          "",
          "Fees and funding are signed. A dash in the summary means realized PnL was unavailable.",
          "",
          "### Activity",
          "",
          "| Time (UTC) | Venue | Market | Event | Size | Price | Currency | Realized | Fees | Funding |",
          "| --- | --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: |",
          ...rows,
        ]
      : ["No activity returned."]),
    finish,
  ].join("\n");
}

export function merge(note: string, block: string) {
  const left = note.indexOf(begin),
    right = note.indexOf(finish);
  if (left === -1 && right === -1)
    return (note ? note + "\n\n" : "") + block + "\n";
  if (
    left < 0 ||
    right < left ||
    left !== note.lastIndexOf(begin) ||
    right !== note.lastIndexOf(finish)
  )
    throw Error("Invalid journal markers");
  return note.slice(0, left) + block + note.slice(right + finish.length);
}
