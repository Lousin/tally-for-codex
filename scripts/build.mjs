// Builds the installable plugin: node scripts/build.mjs [--out <dir>] (default: plugins/usage)
import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const outIndex = args.indexOf("--out");
const out = resolve(outIndex >= 0 ? args[outIndex + 1] : "plugins/usage");
const { version } = JSON.parse(await readFile("package.json", "utf8"));

const manifest = {
  name: "usage",
  version: "0.3.0", // Keep the upstream installer and marketplace identity.
  description: "Codex 本地用量看板，支持按周限额统计。",
  author: { name: "Tally for Codex contributors" },
  homepage: "https://github.com/Lousin/tally-for-codex",
  license: "AGPL-3.0-or-later",
  mcpServers: "./.mcp.json",
  interface: {
    displayName: "Tally",
    shortDescription: "查看周限额、每次模型请求与 API 等价费用",
    longDescription:
      "从左侧更多菜单打开 Tally，或从会话面板进入。展示请求、缓存、Token、额度及等价费用。",
    developerName: "Tally for Codex",
    category: "Developer Tools",
    capabilities: ["Interactive", "Read"],
    composerIcon: "./assets/icon.svg",
    logo: "./assets/icon.svg",
    defaultPrompt: ["@Usage how much of my limit is left?"],
  },
};

const mcp = {
  mcpServers: {
    usage: {
      command: "node",
      args: ["./dist/server.js"],
      cwd: ".",
    },
  },
};

const app = await build({
  entryPoints: ["src/app/index.ts"],
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  logLevel: "warning",
});
const template = await readFile("src/app/index.html", "utf8");
const css=await readFile("src/app/board.css","utf8");
const html = template.replace("</head>",()=>"<style>"+css+"</style></head>")
  .replace("<!-- APP_SCRIPT -->", () => `<script>${app.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script>`);

await rm(out, { recursive: true, force: true });
await mkdir(join(out, "dist"), { recursive: true });
await mkdir(join(out, ".codex-plugin"), { recursive: true });

await build({
  entryPoints: ["src/server/index.ts"],
  bundle: true,
  outfile: join(out, "dist/server.js"),
  format: "esm",
  platform: "node",
  target: "node22",
  logLevel: "warning",
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  define: { __VERSION__: JSON.stringify(version) },
});
await writeFile(join(out, "dist/app.html"), html);
await cp("assets", join(out, "assets"), { recursive: true });
await writeFile(join(out, ".codex-plugin/plugin.json"), JSON.stringify(manifest, null, 2) + "\n");
await writeFile(join(out, ".mcp.json"), JSON.stringify(mcp, null, 2) + "\n");
console.log(`Built ${out} (v${version})`);
