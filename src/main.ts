import {
  App,
  Modal,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
} from "obsidian";
import { venues } from "./journal";
import {
  sync,
  SyncError,
  type Settings,
  needsPassphrase,
  symbols,
} from "./sync";

export default class TradeJournal extends Plugin {
  settings: Settings = {};
  private busy = false;
  private pending = Promise.resolve();
  async onload() {
    this.settings = (await this.loadData()) ?? {};
    this.addSettingTab(new JournalTab(this.app, this));
    this.addCommand({
      id: "import-day",
      name: "Import a UTC day",
      callback: () =>
        new DayPicker(this.app, (date) => this.importDay(date)).open(),
    });
  }
  save() {
    // Serialize writes so that a slow save cannot overwrite a later edit.
    this.pending = this.pending
      .then(() => this.saveData(this.settings))
      .catch(() => {
        new Notice("Unable to save Trade Journal settings.");
      });
  }
  async importDay(date: string) {
    if (this.busy) {
      new Notice("A journal import is already running.");
      return;
    }
    this.busy = true;
    try {
      const path = await sync(
        this.app.vault,
        date,
        structuredClone(this.settings),
      );
      new Notice("Updated " + path);
    } catch (error) {
      new Notice(
        error instanceof SyncError
          ? error.message
          : "Could not update the journal. Check the date, returned data, note markers and vault permissions.",
      );
    } finally {
      this.busy = false;
    }
  }
}

class DayPicker extends Modal {
  constructor(
    app: App,
    private submit: (date: string) => void,
  ) {
    super(app);
  }
  onOpen() {
    const today = new Date().toISOString().slice(0, 10);
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Import a UTC day" });
    contentEl.createEl("p", {
      text: "Replaces the generated section for this date with history from all enabled venues.",
    });
    const input = contentEl.createEl("input", { type: "date" });
    input.max = today;
    input.value = today;
    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Import")
        .setCta()
        .onClick(() => {
          if (!input.value || !input.checkValidity()) {
            input.reportValidity();
            return;
          }
          this.close();
          this.submit(input.value);
        }),
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class JournalTab extends PluginSettingTab {
  constructor(
    app: App,
    private journal: TradeJournal,
  ) {
    super(app, journal);
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("p", {
      text: "Use read-only credentials. Settings are stored unencrypted in this vault’s plugin data.json. Exclude that file from sync, sharing and version control before entering keys.",
    });
    for (const venue of venues) {
      const account = (this.journal.settings[venue] ??= {
        enabled: false,
        key: "",
        secret: "",
        passphrase: "",
        symbol: symbols[venue] ?? "",
      });
      new Setting(containerEl)
        .setName(venue)
        .setHeading()
        .addToggle((t) =>
          t.setValue(account.enabled).onChange((value) => {
            account.enabled = value;
            this.journal.save();
            this.display();
          }),
        );
      if (!account.enabled) continue;
      const field = (
        label: string,
        key: "key" | "secret" | "passphrase" | "symbol",
      ) => {
        new Setting(containerEl).setName(label).addText((t) => {
          t.inputEl.type = key === "symbol" ? "text" : "password";
          t.inputEl.autocomplete = "off";
          t.setValue(account[key]).onChange((value) => {
            account[key] = key === "passphrase" ? value : value.trim();
            this.journal.save();
          });
        });
      };
      if (venue === "hyperliquid") field("Public wallet address", "key");
      else {
        field(
          venue === "coinbase" ? "CDP key name" : "Read-only API key",
          "key",
        );
        field(
          venue === "coinbase"
            ? "CDP private key (escape newlines as \\n)"
            : "API secret",
          "secret",
        );
        if (needsPassphrase(venue)) field("API passphrase", "passphrase");
        if (symbols[venue]) field("Contract symbol", "symbol");
      }
      new Setting(containerEl).addButton((b) =>
        b.setButtonText("Clear and disable").onClick(() => {
          delete this.journal.settings[venue];
          this.journal.save();
          this.display();
        }),
      );
    }
  }
}
