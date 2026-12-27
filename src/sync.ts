import type { Vault } from "obsidian";
import { pull, type Account } from "./history";
import {
  merge,
  period,
  render,
  venues,
  type Venue,
  type Entry,
} from "./journal";

export type Settings = Partial<Record<Venue, Account & { enabled: boolean }>>;
export const symbols: Partial<Record<Venue, string>> = {
  kucoin: "XBTUSDTM",
  htx: "BTC-USDT",
  binance: "BTCUSDT",
};
export const needsPassphrase = (venue: Venue) =>
  ["kucoin", "okx", "bitget"].includes(venue);
function valid(venue: Venue, account: Account) {
  if (venue === "hyperliquid") return /^0x[0-9a-f]{40}$/i.test(account.key);
  if (
    !account.key.trim() ||
    !account.secret.trim() ||
    (needsPassphrase(venue) && !account.passphrase)
  )
    return false;
  if (symbols[venue] && !/^[A-Z0-9-]+$/.test(account.symbol)) return false;
  return venue !== "binance" || account.symbol.endsWith("USDT");
}
export class SyncError extends Error {}

type JournalVault = Pick<
  Vault,
  "getFolderByPath" | "getFileByPath" | "process" | "createFolder" | "create"
>;
export async function sync(
  vault: JournalVault,
  date: string,
  settings: Settings,
  read = pull,
) {
  const range = period(date);
  range.end = Math.min(range.end, Date.now());
  if (range.end < range.start)
    throw new SyncError("Choose today or an earlier UTC date.");
  const enabled = venues.filter((v) => settings[v]?.enabled);
  if (!enabled.length)
    throw new SyncError("Enable a venue in Trade Journal settings.");
  for (const venue of enabled) {
    if (!valid(venue, settings[venue]!))
      throw new SyncError("Check the settings for " + venue + ".");
  }
  const entries: Entry[] = [];
  for (const venue of enabled) {
    try {
      const rows = await read(venue, settings[venue]!, range);
      for (const row of rows) entries.push(row);
    } catch {
      // SDK exceptions can carry full request headers. Never forward them to the host.
      throw new SyncError(
        "Could not read complete history for " +
          venue +
          ". The note was left unchanged.",
      );
    }
  }
  const block = render(date, entries);
  const folder = "Trade Journal";
  const path = folder + "/" + date + ".md";
  if (!vault.getFolderByPath(folder)) await vault.createFolder(folder);
  const file = vault.getFileByPath(path);
  if (file) await vault.process(file, (text) => merge(text, block));
  else await vault.create(path, merge("", block));
  return path;
}
