import { execFileSync } from "node:child_process";

const args = new Set(process.argv.slice(2));

function git(...gitArgs) {
  return execFileSync("git", gitArgs, { encoding: "utf8" }).trim();
}

function changedFiles() {
  if (args.has("--staged")) {
    return git("diff", "--cached", "--name-only", "--diff-filter=ACMRTUXB");
  }

  const explicitBaseIndex = process.argv.indexOf("--base");
  let base = explicitBaseIndex >= 0 ? process.argv[explicitBaseIndex + 1] : undefined;
  if (!base && process.env.GITHUB_BASE_REF) base = `origin/${process.env.GITHUB_BASE_REF}`;
  if (!base) {
    try {
      base = "HEAD^";
      git("rev-parse", "--verify", base);
    } catch {
      return git("diff", "--cached", "--name-only", "--diff-filter=ACMRTUXB");
    }
  }

  const mergeBase = git("merge-base", base, "HEAD");
  return git("diff", "--name-only", "--diff-filter=ACMRTUXB", mergeBase, "HEAD");
}

const files = changedFiles().split("\n").filter(Boolean);
const functionalChange = files.some((file) =>
  /^(src\/|src-tauri\/src\/)/.test(file) ||
  /^(package(?:-lock)?\.json|vite\.config\.ts|src-tauri\/(?:Cargo\.(?:toml|lock)|tauri\.conf\.json|capabilities\/.*\.json))$/.test(file),
);
const changeNote = files.some((file) => /^docs\/changes\/[^/]+\.md$/.test(file));

if (functionalChange && !changeNote) {
  console.error("Documentation gate failed: functional code/configuration changed without docs/changes/*.md.");
  console.error("Add a change note with Behavior, Impact, Verification, and Compatibility sections.");
  process.exit(1);
}

console.log(functionalChange ? "Documentation gate passed." : "Documentation gate skipped: no functional changes.");
