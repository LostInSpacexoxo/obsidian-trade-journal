import assert from "node:assert/strict";
import { test } from "node:test";
import type { TFile, TFolder } from "obsidian";
import { sync, type Settings } from "../src/sync";
const date = "2026-01-01";
const settings: Settings = {
  hyperliquid: {
    key: "0x" + "0".repeat(40),
    enabled: true,
    passphrase: "",
    secret: "",
    symbol: "",
  },
};
function memoryVault() {
  let folder: TFolder | null = null;
  const notes = new Map<string, string>();
  return {
    notes,
    getFolderByPath: () => folder,
    createFolder: async (path: string) => (folder = { path } as TFolder),
    getFileByPath: (path: string) =>
      notes.has(path) ? ({ path } as TFile) : null,
    create: async (path: string, text: string) => {
      notes.set(path, text);
      return { path } as TFile;
    },
    process: async (file: TFile, fn: (text: string) => string) => {
      const text = fn(notes.get(file.path)!);
      notes.set(file.path, text);
      return text;
    },
  };
}

test("creates a daily file and refreshes the generated section atomically", async () => {
  const vault = memoryVault();
  const path = await sync(vault, date, settings, async () => []);
  assert.equal(path, "Trade Journal/2026-01-01.md");
  const note = "manual text\n" + vault.notes.get(path);
  vault.notes.set(path, note);
  await sync(vault, date, settings, async () => []);
  assert.equal(vault.notes.get(path), note);
});
test("rejects invalid accounts before reading and keeps errors out of the vault", async () => {
  const vault = memoryVault();
  let reads = 0;
  const fail = async () => {
    reads++;
    throw Error("private response");
  };
  await assert.rejects(sync(vault, date, {}, fail), /Enable/);
  await assert.rejects(
    sync(vault, date, { binance: settings.hyperliquid }, fail),
    /settings/,
  );
  assert.equal(reads, 0);
  await assert.rejects(sync(vault, date, settings, fail), {
    message:
      "Could not read complete history for hyperliquid. The note was left unchanged.",
  });
  assert.equal(vault.notes.size, 0);
  assert.equal(vault.getFolderByPath(), null);
});

test("a later failed venue cannot overwrite a previously imported day", async () => {
  const vault = memoryVault();
  const path = await sync(vault, date, settings, async () => []);
  const previous = vault.notes.get(path);
  const clicked = {
    ...settings,
    kraken: { ...settings.hyperliquid!, secret: "placeholder" },
  };
  const visited: string[] = [];
  await assert.rejects(
    sync(vault, date, clicked, async (venue) => {
      visited.push(venue);
      if (venue === "hyperliquid") throw Error("rejected");
      return [
        {
          time: Date.parse(date),
          venue,
          kind: "Funding",
          market: "BTC",
          currency: "USD",
          funding: "5",
        },
      ];
    }),
    /hyperliquid/,
  );
  assert.deepEqual(visited, ["kraken", "hyperliquid"]);
  assert.equal(vault.notes.get(path), previous);
});
