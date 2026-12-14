// gap check の対象（--source）を、各 oracle の owns から作って oracle-gaps を呼ぶ。
// 対象のリストを別に手で書くと、owns を足したときに漏れ、gap が 0 件に見える。
// 使い方: node scripts/oracle-gaps.mjs --config <vitest の設定> [oracle-gaps の引数…]
import { spawn } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const configPath = args[args.indexOf("--config") + 1];
if (!args.includes("--config") || !configPath) {
  throw new Error("--config <vitest の設定> を渡してください");
}

/** oracle ファイルの owns に書かれたファイル（`#関数` は落とす） */
function ownedFiles(oracleFile) {
  const text = readFileSync(oracleFile, "utf8");
  const declared = text.match(/\bowns\s*:/g)?.length ?? 0;
  const lists = [...text.matchAll(/\bowns\s*:\s*\[((?:[\s,]|"[^"\n]*")*)\]/g)];
  if (declared === 0 || lists.length !== declared) {
    throw new Error(
      `${oracleFile}: owns を読めません。各 oracleProperty に、二重引用符の文字列だけを並べた配列で書いてください`,
    );
  }
  return lists.flatMap(([, body]) =>
    [...body.matchAll(/"([^"]*)"/g)].map(([, entry]) => entry.split("#")[0]),
  );
}

const { default: config } = await import(pathToFileURL(resolve(configPath)));
const oracleFiles = globSync(config.test.include);
const source = [...new Set(oracleFiles.flatMap(ownedFiles))].sort();
if (source.length === 0) {
  throw new Error(`${configPath} の include に当たる oracle がありません`);
}

const child = spawn(
  "oracle-gaps",
  ["--package", ".", "--source", source.join(","), ...args],
  { stdio: "inherit" },
);
// oracle-gaps は止められると自分が起こしたプロセスを片づけるので、止める合図を渡す
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("error", (error) => {
  throw error;
});
child.on("exit", (code) => process.exit(code ?? 1));
