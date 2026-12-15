/**
 * Regenerates stored diffs that an older `generateUnifiedDiff` wrote as a whole
 * block replacement (every original line removed, every mutated line added).
 *
 * Run with `npm run db:regenerate-diffs`. Idempotent, and diffs written by
 * contributors are left untouched: only exact matches of the old output change.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { generateUnifiedDiff } from "../src/domain/mutants/diff";

const BATCH = 500;

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const normalize = (text: string) => text.replace(/\r\n?/g, "\n").replace(/\n$/, "");

/** The old output for the same block: same headers, then all "-" and all "+" lines. */
function wholeBlockDiff(diff: string, originalCode: string, mutatedCode: string): string {
  const lines = (code: string, sign: string) =>
    normalize(code) === ""
      ? []
      : normalize(code)
          .split("\n")
          .map((l) => `${sign}${l}`);
  return [
    ...diff.split("\n").slice(0, 3),
    ...lines(originalCode, "-"),
    ...lines(mutatedCode, "+"),
  ].join("\n");
}

async function main() {
  let cursor: number | undefined;
  let scanned = 0;
  let updated = 0;
  for (;;) {
    const mutants = await prisma.mutant.findMany({
      select: {
        id: true,
        filePath: true,
        startLine: true,
        originalCode: true,
        mutatedCode: true,
        gitDiff: true,
      },
      orderBy: { id: "asc" },
      take: BATCH,
      ...(cursor === undefined ? {} : { cursor: { id: cursor }, skip: 1 }),
    });
    if (mutants.length === 0) break;
    scanned += mutants.length;
    cursor = mutants[mutants.length - 1].id;

    const stale = mutants
      .map((m) => ({ ...m, regenerated: generateUnifiedDiff(m) }))
      .filter((m) => {
        const stored = normalize(m.gitDiff);
        return (
          stored !== normalize(m.regenerated) &&
          stored === normalize(wholeBlockDiff(m.regenerated, m.originalCode, m.mutatedCode))
        );
      });
    if (stale.length > 0) {
      await prisma.$transaction(
        stale.map((m) =>
          prisma.mutant.update({ where: { id: m.id }, data: { gitDiff: m.regenerated } }),
        ),
      );
      updated += stale.length;
    }
  }
  console.log(`Diffs: ${scanned} mutants scanned, ${updated} regenerated.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
