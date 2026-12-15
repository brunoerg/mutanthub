/**
 * Small, dependency-free helpers for unified diffs. They are intentionally
 * conservative: we never apply patches on the server, we only render, count
 * and generate them.
 */

export interface DiffStats {
  additions: number;
  deletions: number;
  hunks: number;
  files: string[];
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parseDiffStats(diff: string): DiffStats {
  const stats: DiffStats = { additions: 0, deletions: 0, hunks: 0, files: [] };
  for (const rawLine of diff.replace(/\r\n?/g, "\n").split("\n")) {
    if (rawLine.startsWith("+++ ")) {
      const name = rawLine.slice(4).trim().replace(/^b\//, "");
      if (name && name !== "/dev/null") stats.files.push(name);
      continue;
    }
    if (rawLine.startsWith("--- ")) continue;
    if (HUNK_HEADER.test(rawLine)) {
      stats.hunks += 1;
      continue;
    }
    if (rawLine.startsWith("+")) stats.additions += 1;
    else if (rawLine.startsWith("-")) stats.deletions += 1;
  }
  return stats;
}

/** True when the text looks like a unified diff (has at least one hunk or +/- line). */
export function looksLikeUnifiedDiff(diff: string): boolean {
  const trimmed = diff.trim();
  if (!trimmed) return false;
  const lines = trimmed.split(/\r?\n/);
  return lines.some((l) => HUNK_HEADER.test(l)) || lines.some((l) => /^[+-](?![+-]{2})/.test(l));
}

export interface GenerateDiffInput {
  filePath: string;
  startLine: number;
  originalCode: string;
  mutatedCode: string;
}

/**
 * Builds a minimal unified diff turning the original block into the mutated
 * block; lines present in both are kept as context. Used to pre-fill the diff
 * field when a contributor only pasted code.
 */
export function generateUnifiedDiff(input: GenerateDiffInput): string {
  const original = splitLines(input.originalCode);
  const mutated = splitLines(input.mutatedCode);
  const path = input.filePath.replace(/^\/+/, "");
  const header = `--- a/${path}\n+++ b/${path}`;
  const hunk = `@@ -${input.startLine},${original.length} +${input.startLine},${mutated.length} @@`;
  const body = diffLines(original, mutated).join("\n");
  return `${header}\n${hunk}\n${body}\n`;
}

/** Above this many table cells the changed block is replaced whole instead of diffed. */
const MAX_LCS_CELLS = 1_000_000;

/** Line diff (longest common subsequence) as unified diff body lines. */
function diffLines(original: string[], mutated: string[]): string[] {
  let start = 0;
  while (start < original.length && start < mutated.length && original[start] === mutated[start])
    start++;
  let end = 0;
  while (
    end < original.length - start &&
    end < mutated.length - start &&
    original[original.length - 1 - end] === mutated[mutated.length - 1 - end]
  )
    end++;

  const a = original.slice(start, original.length - end);
  const b = mutated.slice(start, mutated.length - end);
  const body = original.slice(0, start).map((l) => ` ${l}`);

  if (a.length * b.length > MAX_LCS_CELLS) {
    body.push(...a.map((l) => `-${l}`), ...b.map((l) => `+${l}`));
  } else {
    // lcs[i][j]: length of the longest common subsequence of a[i..] and b[j..].
    const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--)
      for (let j = b.length - 1; j >= 0; j--)
        lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);

    let i = 0;
    let j = 0;
    // Additions wait here so each change lists its deletions first.
    let added: string[] = [];
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        body.push(...added, ` ${a[i]}`);
        added = [];
        i++;
        j++;
      } else if (j === b.length || (i < a.length && lcs[i + 1][j] >= lcs[i][j + 1])) {
        body.push(`-${a[i++]}`);
      } else {
        added.push(`+${b[j++]}`);
      }
    }
    body.push(...added);
  }

  body.push(...original.slice(original.length - end).map((l) => ` ${l}`));
  return body;
}

function splitLines(code: string): string[] {
  const normalized = code.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  return normalized.length === 0 ? [] : normalized.split("\n");
}

export interface DiffSides {
  original: string;
  modified: string;
}

/**
 * Rebuilds the two sides of a unified diff so a side-by-side viewer can show
 * the same content as the patch (context lines and every hunk). Gaps between
 * hunks become an ellipsis line on both sides. Returns null when the text is
 * not a unified diff.
 */
export function splitUnifiedDiff(diff: string): DiffSides | null {
  if (!looksLikeUnifiedDiff(diff)) return null;
  const original: string[] = [];
  const modified: string[] = [];
  let seenHunk = false;
  for (const line of diff.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n")) {
    if (HUNK_HEADER.test(line)) {
      if (seenHunk) {
        original.push("…");
        modified.push("…");
      }
      seenHunk = true;
      continue;
    }
    if (
      line.startsWith("+++") ||
      line.startsWith("---") ||
      line.startsWith("diff ") ||
      line.startsWith("index ") ||
      line.startsWith("\\ ")
    )
      continue;
    const body = line.slice(1);
    if (line.startsWith("+")) modified.push(body);
    else if (line.startsWith("-")) original.push(body);
    else {
      original.push(body);
      modified.push(body);
    }
  }
  return { original: original.join("\n"), modified: modified.join("\n") };
}

export interface ParsedMutantDiff {
  filePath: string;
  startLine: number;
  endLine: number;
  originalCode: string;
  mutatedCode: string;
}

/**
 * Turns a `git diff` of one changed block into the fields of a mutant: the
 * file, the 1-based line range on the original side, and the two snippets.
 * Context lines around the change are dropped; context between changes is
 * kept. A pure insertion keeps the context line above it (or below, at the
 * top of the file) so the original code is never empty. Throws an Error with
 * a user-facing message when the diff cannot describe a single mutant.
 */
export function parseMutantDiff(diff: string): ParsedMutantDiff {
  const lines = diff.replace(/\r\n?/g, "\n").split("\n");
  const files = new Set<string>();
  let hunk: { oldStart: number; body: string[] } | null = null;
  let hunks = 0;
  let oldLeft = 0;
  let newLeft = 0;

  for (const line of lines) {
    const header = line.match(HUNK_HEADER);
    if (header) {
      hunks += 1;
      if (hunks > 1)
        throw new Error("The diff has more than one hunk. Submit one changed block per mutant.");
      hunk = { oldStart: Number(header[1]), body: [] };
      oldLeft = header[2] === undefined ? 1 : Number(header[2]);
      newLeft = header[4] === undefined ? 1 : Number(header[4]);
      continue;
    }
    if (hunk && (oldLeft > 0 || newLeft > 0)) {
      if (line.startsWith("\\")) continue;
      // Editors often strip the single space of an empty context line.
      const kind = line === "" ? " " : line[0];
      if (kind === "-") oldLeft -= 1;
      else if (kind === "+") newLeft -= 1;
      else if (kind === " ") {
        oldLeft -= 1;
        newLeft -= 1;
      } else throw new Error("The diff is malformed: a hunk ends before its stated length.");
      hunk.body.push(kind + line.slice(1));
      continue;
    }
    if (line.startsWith("+++ ")) {
      const name = line.slice(4).trim().replace(/\t.*$/, "");
      if (name !== "/dev/null") files.add(name.replace(/^b\//, ""));
    } else if (line.startsWith("--- ") && line.slice(4).trim() === "/dev/null") {
      throw new Error("The diff creates a new file. A mutant must change an existing file.");
    }
  }

  if (files.size > 1)
    throw new Error("The diff touches more than one file. Submit one changed block per mutant.");
  if (files.size === 0 || !hunk)
    throw new Error("Not a unified diff: expected a file header (+++ b/path) and a @@ hunk.");
  const filePath = [...files][0];

  const body = hunk.body;
  let first = body.findIndex((l) => l[0] !== " ");
  if (first === -1) throw new Error("The diff does not change any line.");
  let last = body.length - 1;
  while (body[last][0] === " ") last -= 1;
  if (!body.slice(first, last + 1).some((l) => l[0] === "-")) {
    if (first > 0) first -= 1;
    else if (last < body.length - 1) last += 1;
    else throw new Error("The diff only adds lines to an empty file.");
  }

  const oldBefore = body.slice(0, first).filter((l) => l[0] !== "+").length;
  const span = body.slice(first, last + 1);
  const original = span.filter((l) => l[0] !== "+").map((l) => l.slice(1));
  const mutated = span.filter((l) => l[0] !== "-").map((l) => l.slice(1));
  const startLine = hunk.oldStart + oldBefore;
  return {
    filePath,
    startLine,
    endLine: startLine + original.length - 1,
    originalCode: original.join("\n"),
    mutatedCode: mutated.join("\n"),
  };
}

/** Extracts the first file path referenced by a unified diff, if any. */
export function extractDiffFilePath(diff: string): string | null {
  const stats = parseDiffStats(diff);
  return stats.files[0] ?? null;
}
