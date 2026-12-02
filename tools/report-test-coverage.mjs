import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, matchesGlob, relative, resolve, sep } from "node:path";

const testPaths = "**/{test,test/**/*,test-*,*[._-]test}.mjs";
const supportPaths = "**/{node_modules,skills,tools,.agents}/**";
function sourcePath(root, path) {
  const name = relative(root, resolve(root, path));
  if (!name || name === ".." || name.startsWith(".." + sep) || isAbsolute(name)) return null;
  const normalized = name.split(sep).join("/");
  if (!normalized.endsWith(".mjs") || matchesGlob(normalized, testPaths) || matchesGlob(normalized, supportPaths)) return null;
  return normalized;
}

function reportCoverage() {
  const root = realpathSync(process.cwd());
  const rootGlob = root.replace(/[*?\[\]()]/g, char => "[" + char + "]");
  const directory = mkdtempSync(join(tmpdir(), "aa-test-coverage-"));
  const lcov = join(directory, "summary.info");

  try {
    const result = spawnSync(process.execPath, [
      "--test", "--experimental-test-coverage",
      "--test-coverage-include=" + rootGlob + "/**/*.mjs",
      "--test-coverage-exclude=" + rootGlob + "/" + supportPaths,
      "--test-coverage-exclude=" + rootGlob + "/" + testPaths,
      "--test-reporter=spec", "--test-reporter-destination=stdout",
      "--test-reporter=lcov", "--test-reporter-destination=" + lcov,
    ], { cwd: root, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.signal) throw new Error("The Node test runner was stopped by " + result.signal + ".");
    if (result.status !== 0) return result.status ?? 1;

    let coverage;
    try {
      coverage = readFileSync(lcov, "utf8");
    } catch (error) {
      throw new Error("The Node test runner did not produce readable LCOV metadata.", { cause: error });
    }

    const measured = new Set(coverage.split(/\r?\n/)
      .filter(line => line.startsWith("SF:"))
      .map(line => sourcePath(root, line.slice(3))).filter(Boolean));
    if (measured.size === 0) throw new Error("The Node test runner produced no application coverage records.");

    const tracked = execFileSync("git", ["ls-files", "-z", "--", "*.mjs"], { cwd: root, encoding: "utf8" })
      .split("\0").map(name => sourcePath(root, name)).filter(Boolean);
    const unmeasured = tracked.filter(name => !measured.has(name));
    if (unmeasured.length) {
      console.log("Unmeasured Git-tracked production modules:");
      for (const name of unmeasured) console.log("  " + name);
    } else {
      console.log("Unmeasured Git-tracked production modules: none.");
    }
    return 0;
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

try {
  process.exitCode = reportCoverage();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
