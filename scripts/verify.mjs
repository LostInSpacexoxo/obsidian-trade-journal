import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const expected = [
  "LICENSE",
  "README.md",
  "main.js",
  "manifest.json",
  "package.json",
];
const rules = [
  /(?:^|[^\w])\/(?:home|Users|workspace|root|private\/var)\//i,
  /[A-Z]:[\\/]+Users[\\/]/i,
  /-----BEGIN (?:EC |RSA |OPENSSH )?PRIVATE KEY-----\s+[A-Za-z0-9+/]{20}/,
  /(?:api[_-]?(?:secret|key|pass)|password|passphrase|access_token|privateKey|_authToken)\s*["']?\s*[:=]\s*["'](?!omittedFromError["'])[^"'\s]{8,}["']/i,
  /\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_\w{40,}|npm_[a-zA-Z0-9]{30,}|AKIA[A-Z0-9]{16}|xox[baprs]-[\w-]{25,})\b/,
  /https?:\/\/[^\s/]+:[^\s/@]+@/,
];
const dir = mkdtempSync(join(tmpdir(), "journal-pack-"));
const npm = (cwd, ...args) =>
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd,
    encoding: "utf8",
  });
try {
  const [pack] = JSON.parse(
    npm(
      process.cwd(),
      "pack",
      "--json",
      "--ignore-scripts",
      "--pack-destination",
      dir,
    ),
  );
  assert.deepEqual(pack.files.map((x) => x.path).sort(), expected);
  console.info("PASS packed " + pack.filename + " (5 files)");
  const tarball = join(dir, pack.filename);
  for (const name of expected) {
    const contents = execFileSync(
      "tar",
      ["-xOzf", tarball, "package/" + name],
      { encoding: "utf8", maxBuffer: 10_000_000 },
    );
    for (const [index, pattern] of rules.entries())
      if (pattern.test(contents))
        throw Error("Scan failed for " + name + " (rule " + (index + 1) + ")");
  }
  console.info("PASS secret and private path scan");
  writeFileSync(join(dir, "package.json"), '{"private":true}');
  npm(
    dir,
    "install",
    "--offline",
    "--ignore-scripts",
    "--no-fund",
    "--no-audit",
    tarball,
  );
  const root = join(dir, "node_modules", pack.name);
  const read = (name) => JSON.parse(readFileSync(join(root, name), "utf8"));
  const manifest = read("manifest.json"),
    pkg = read("package.json");
  assert.equal(manifest.id, pack.name);
  assert.equal(manifest.version, pack.version);
  assert.equal(pkg.main, "main.js");
  assert.ok(!pkg.scripts?.postinstall);
  const host = join(dir, "node_modules", "obsidian");
  mkdirSync(host);
  writeFileSync(
    join(host, "index.js"),
    `
 exports.Plugin=class {
 async loadData(){return null}
 addSettingTab(tab){this.tab=tab}
 addCommand(command){this.command=command}
 }
 exports.PluginSettingTab=class {}
 exports.Modal=class {}
 `,
  );
  execFileSync(
    process.execPath,
    [
      "-e",
      `
 const assert=require('node:assert/strict')
 const Plugin=require('obsidian-trade-journal').default
 const plugin=new Plugin()
 plugin.onload().then(()=>{
 assert.ok(plugin.tab)
 assert.equal(plugin.command.id,'import-day')
 })
 `,
    ],
    { cwd: dir, timeout: 15000 },
  );
  console.info("PASS isolated offline install and plugin registration");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
