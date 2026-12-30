"use strict";

// Scans git-tracked text files for private strings supplied locally.
// No dependencies beyond Node.js and git.

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

function fail(message) {
  console.error("Leak check error: " + message);
  process.exit(2);
}

function main() {
  let root;
  try {
    root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: __dirname,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    }).trim();
  } catch (err) {
    return fail("could not locate the git repository.");
  }

  const needles = new Set();
  function add(values) {
    for (const value of values) {
      const trimmed = value.trim();
      if (trimmed) needles.add(trimmed.toLowerCase());
    }
  }

  add((process.env.LEAK_STRINGS || "").split(/[,\r\n]+/));

  const configPath = path.join(root, ".leakcheck");
  try {
    add(fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/));
  } catch (err) {
    if (err.code !== "ENOENT") fail("could not read .leakcheck: " + err.message);
  }

  if (needles.size === 0) {
    return fail("no strings configured. Set LEAK_STRINGS or create a gitignored .leakcheck file.");
  }

  let files;
  try {
    files = execFileSync("git", ["ls-files", "-z"], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024
    }).split("\0").filter(Boolean);
  } catch (err) {
    return fail("could not list git-tracked files.");
  }

  let hits = 0;
  let scanned = 0;
  for (const file of [...new Set(files)]) {
    const fullPath = path.join(root, file);
    let content;
    try {
      const stat = fs.lstatSync(fullPath);
      // A symlink's stored content is its target text; do not follow it.
      content = stat.isSymbolicLink()
        ? Buffer.from(fs.readlinkSync(fullPath))
        : fs.readFileSync(fullPath);
    } catch (err) {
      return fail("could not read tracked file " + file + ": " + err.message);
    }

    // Treat common binary files as non-text. UTF-16 text is decoded below.
    let text;
    if (content[0] === 0xff && content[1] === 0xfe) {
      text = content.subarray(2).toString("utf16le");
    } else {
      if (content.includes(0)) continue;
      text = content.toString("utf8");
    }

    scanned++;
    const lines = text.split(/\r\n|\n|\r/);
    lines.forEach((line, index) => {
      const lower = line.toLowerCase();
      for (const needle of needles) {
        if (lower.includes(needle)) {
          console.log(file + ":" + (index + 1));
          hits++;
          break;
        }
      }
    });
  }

  if (hits > 0) {
    console.error("Leak check failed: " + hits + " matching line(s) in tracked files.");
    process.exitCode = 1;
    return;
  }
  console.log("Leak check passed: 0 hits in " + scanned + " tracked text file(s).");
}

main();
