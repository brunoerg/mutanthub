import { describe, expect, it } from "vitest";
import {
  extractDiffFilePath,
  generateUnifiedDiff,
  looksLikeUnifiedDiff,
  parseDiffStats,
  parseMutantDiff,
  splitUnifiedDiff,
} from "@/domain/mutants/diff";

const sample = `--- a/src/x.c
+++ b/src/x.c
@@ -10,2 +10,2 @@
 context
-if (a > b)
+if (a >= b)
`;

describe("parseDiffStats", () => {
  it("counts additions, deletions, hunks and files", () => {
    expect(parseDiffStats(sample)).toEqual({
      additions: 1,
      deletions: 1,
      hunks: 1,
      files: ["src/x.c"],
    });
  });

  it("does not count file headers as changes", () => {
    const stats = parseDiffStats("--- a/f\n+++ b/f\n@@ -1 +1 @@\n-x\n+y\n");
    expect(stats.additions).toBe(1);
    expect(stats.deletions).toBe(1);
  });
});

describe("looksLikeUnifiedDiff", () => {
  it("accepts hunks and +/- lines", () => {
    expect(looksLikeUnifiedDiff(sample)).toBe(true);
    expect(looksLikeUnifiedDiff("-a\n+b")).toBe(true);
  });
  it("rejects empty or plain text", () => {
    expect(looksLikeUnifiedDiff("")).toBe(false);
    expect(looksLikeUnifiedDiff("hello world")).toBe(false);
  });
});

describe("generateUnifiedDiff", () => {
  it("builds a hunk replacing the original block", () => {
    const diff = generateUnifiedDiff({
      filePath: "lib/url.c",
      startLine: 117,
      originalCode: "    if(value > MAX_PORT)",
      mutatedCode: "    if(value >= MAX_PORT)",
    });
    expect(diff).toBe(
      "--- a/lib/url.c\n+++ b/lib/url.c\n@@ -117,1 +117,1 @@\n-    if(value > MAX_PORT)\n+    if(value >= MAX_PORT)\n",
    );
    expect(looksLikeUnifiedDiff(diff)).toBe(true);
    expect(extractDiffFilePath(diff)).toBe("lib/url.c");
  });

  it("handles multi-line and deletion-only blocks", () => {
    const diff = generateUnifiedDiff({
      filePath: "a.c",
      startLine: 3,
      originalCode: "x;\ny;\n",
      mutatedCode: "",
    });
    expect(diff).toContain("@@ -3,2 +3,0 @@");
    expect(parseDiffStats(diff)).toMatchObject({ additions: 0, deletions: 2 });
  });
});

describe("generateUnifiedDiff with unchanged lines", () => {
  const bodyOf = (originalCode: string, mutatedCode: string) =>
    generateUnifiedDiff({ filePath: "a.c", startLine: 10, originalCode, mutatedCode })
      .split("\n")
      .slice(2, -1);

  it("keeps them as context when lines around them are deleted", () => {
    expect(bodyOf("a\nb\nc\nd\ne", "b\nc")).toEqual([
      "@@ -10,5 +10,2 @@",
      "-a",
      " b",
      " c",
      "-d",
      "-e",
    ]);
  });

  it("keeps common leading and trailing lines", () => {
    expect(bodyOf("a\nb\nc", "a\nX\nc")).toEqual(["@@ -10,3 +10,3 @@", " a", "-b", "+X", " c"]);
    expect(bodyOf("a\nb", "a\nX\nb")).toEqual(["@@ -10,2 +10,3 @@", " a", "+X", " b"]);
  });

  it("lists deletions before additions in each change", () => {
    expect(bodyOf("a\nb\nk\nc", "X\nY\nk\nZ")).toEqual([
      "@@ -10,4 +10,4 @@",
      "-a",
      "-b",
      "+X",
      "+Y",
      " k",
      "-c",
      "+Z",
    ]);
  });

  it("replaces the block whole when it is too large to diff", () => {
    const block = (p: string) => Array.from({ length: 1001 }, (_, i) => `${p}${i}`);
    const body = bodyOf(
      ["a", ...block("o"), "k", "b"].join("\n"),
      ["a", "k", ...block("m"), "b"].join("\n"),
    );
    expect(body[1]).toBe(" a");
    expect(body).toContain("-k");
    expect(body).toContain("+k");
    expect(body.at(-1)).toBe(" b");
  });
});

describe("splitUnifiedDiff", () => {
  it("keeps context lines on both sides", () => {
    expect(splitUnifiedDiff(sample)).toEqual({
      original: "context\nif (a > b)",
      modified: "context\nif (a >= b)",
    });
  });

  it("separates hunks with an ellipsis and drops file headers", () => {
    const diff =
      "diff --git a/f b/f\nindex 111..222 100644\n--- a/f\n+++ b/f\n@@ -1,2 +1,2 @@\n a\n-b\n+B\n@@ -9,2 +9,2 @@\n y\n-z\n+Z\n";
    expect(splitUnifiedDiff(diff)).toEqual({
      original: "a\nb\n…\ny\nz",
      modified: "a\nB\n…\ny\nZ",
    });
  });

  it("returns null for text that is not a diff", () => {
    expect(splitUnifiedDiff("just code")).toBeNull();
    expect(splitUnifiedDiff("")).toBeNull();
  });
});

// Added from the mutation-testing report: kills mutants that survived the original tests.
describe("diff helpers edge cases", () => {
  it("reads file names from CRLF diffs and skips /dev/null", () => {
    const diff = "--- /dev/null\r\n+++ b/lib/new.c\r\n@@ -0,0 +1,2 @@\r\n+a\r\n+b\r\n";
    expect(parseDiffStats(diff)).toMatchObject({
      additions: 2,
      deletions: 0,
      files: ["lib/new.c"],
    });
    expect(extractDiffFilePath("+++ b/x.c\n")).toBe("x.c");
    expect(extractDiffFilePath("+++ /dev/null\n")).toBeNull();
    expect(extractDiffFilePath("+++   b/spaced.c  \n")).toBe("spaced.c");
  });

  it("recognises +/- bodies without hunk headers and rejects header-only text", () => {
    expect(looksLikeUnifiedDiff("-old\n+new")).toBe(true);
    expect(looksLikeUnifiedDiff("--- a\n+++ b")).toBe(false);
    expect(looksLikeUnifiedDiff("   \n")).toBe(false);
    expect(looksLikeUnifiedDiff("note: +1 here")).toBe(false);
  });

  it("strips leading slashes and normalises CRLF when generating a patch", () => {
    const diff = generateUnifiedDiff({
      filePath: "//lib/a.c",
      startLine: 3,
      originalCode: "x;\r\ny;\r\n",
      mutatedCode: "z;\r\n",
    });
    expect(diff).toBe("--- a/lib/a.c\n+++ b/lib/a.c\n@@ -3,2 +3,1 @@\n-x;\n-y;\n+z;\n");
  });
});

describe("parseMutantDiff", () => {
  it("reads a git diff into a location and drops surrounding context", () => {
    const diff = `diff --git a/src/x.c b/src/x.c
index 1111111..2222222 100644
--- a/src/x.c
+++ b/src/x.c
@@ -10,4 +10,4 @@ int f()
 context
-if (a > b)
+if (a >= b)
 after
 more
`;
    expect(parseMutantDiff(diff)).toEqual({
      filePath: "src/x.c",
      startLine: 11,
      endLine: 11,
      originalCode: "if (a > b)",
      mutatedCode: "if (a >= b)",
    });
  });

  it("keeps context between two changes in one hunk", () => {
    const diff = "--- a/f\n+++ b/f\n@@ -1,4 +1,4 @@\n-a\n+A\n b\n-c\n+C\n d\n";
    expect(parseMutantDiff(diff)).toMatchObject({
      startLine: 1,
      endLine: 3,
      originalCode: "a\nb\nc",
      mutatedCode: "A\nb\nC",
    });
  });

  it("treats a deletion as empty mutated code", () => {
    const diff = "--- a/f\n+++ b/f\n@@ -4,3 +4,2 @@\n x\n-return;\n y\n";
    expect(parseMutantDiff(diff)).toMatchObject({
      startLine: 5,
      endLine: 5,
      originalCode: "return;",
      mutatedCode: "",
    });
  });

  it("anchors a pure insertion on the line above it", () => {
    const diff = "--- a/f\n+++ b/f\n@@ -7,2 +7,3 @@\n x\n+inserted\n y\n";
    expect(parseMutantDiff(diff)).toMatchObject({
      startLine: 7,
      endLine: 7,
      originalCode: "x",
      mutatedCode: "x\ninserted",
    });
  });

  it("accepts context lines whose leading space was stripped", () => {
    const diff = "--- a/f\n+++ b/f\n@@ -1,3 +1,3 @@\n\n-a\n+b\n";
    expect(parseMutantDiff(diff)).toMatchObject({ startLine: 2, originalCode: "a" });
  });

  it("rejects several hunks, several files and new files", () => {
    expect(() =>
      parseMutantDiff("--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n+b\n@@ -9 +9 @@\n-c\n+d\n"),
    ).toThrow(/more than one hunk/);
    expect(() =>
      parseMutantDiff("--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n+b\n--- a/g\n+++ b/g\n"),
    ).toThrow(/more than one file/);
    expect(() => parseMutantDiff("--- /dev/null\n+++ b/f\n@@ -0,0 +1 @@\n+a\n")).toThrow(
      /new file/,
    );
    expect(() => parseMutantDiff("just text")).toThrow(/Not a unified diff/);
  });
});
