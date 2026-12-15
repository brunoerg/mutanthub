"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Code2, Eye, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MonacoDiff } from "@/components/code/monaco-diff";
import { languageForPath } from "@/components/code/language";
import { SuggestMutantDrawer } from "@/components/mutants/suggest-mutant-drawer";
import { routes } from "@/lib/routes";
import { lineRangeLabel, shortSha } from "@/lib/format";
import { previewDiffAction } from "@/server/actions/mutant-actions";
import type { DiffPreview } from "@/server/services/mutant-service";

const PLACEHOLDER = `diff --git a/src/script/interpreter.cpp b/src/script/interpreter.cpp
--- a/src/script/interpreter.cpp
+++ b/src/script/interpreter.cpp
@@ -58,5 +58,5 @@
     if (data.size() == 0) {
         return opcode == OP_0;
-    } else if (data.size() <= 75) {
+    } else if (data.size() < 75) {
         return opcode == data.size();`;

/**
 * Submit a mutant by pasting `git diff` output: the diff is checked against
 * the repository, previewed, then the usual drawer collects the test details.
 */
export function DiffSubmitForm({
  project,
  defaultRef,
}: {
  project: { id: string; owner: string; repo: string; displayName: string };
  defaultRef: string;
}) {
  const [diff, setDiff] = useState("");
  const [ref, setRef] = useState(defaultRef);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ data: DiffPreview; diff: string } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const runPreview = async () => {
    setPending(true);
    setError(null);
    const result = await previewDiffAction({ projectId: project.id, ref, diff });
    setPending(false);
    if (result.ok) {
      setPreview({ data: result.data, diff });
      return;
    }
    setPreview(null);
    const field = result.fieldErrors ? Object.keys(result.fieldErrors)[0] : undefined;
    setError((field && result.fieldErrors?.[field]) || result.error);
  };

  const p = preview?.data;

  return (
    <div className="space-y-4" data-testid="diff-submit">
      <div className="space-y-1.5">
        <Label htmlFor="diff" className="text-xs">
          Git diff <span className="text-destructive">*</span>
        </Label>
        <Textarea
          id="diff"
          value={diff}
          onChange={(e) => {
            setDiff(e.target.value);
            setPreview(null);
          }}
          spellCheck={false}
          placeholder={PLACEHOLDER}
          className="min-h-56 font-mono text-xs"
          data-testid="diff-input"
        />
        <p className="text-muted-foreground text-[11px]">
          Apply your mutation locally, run <span className="font-mono">git diff</span> and paste the
          output. One file, one changed block per mutant.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ref" className="text-xs">
          Commit
        </Label>
        <Input
          id="ref"
          value={ref}
          onChange={(e) => {
            setRef(e.target.value);
            setPreview(null);
          }}
          spellCheck={false}
          className="max-w-md font-mono text-xs"
          data-testid="diff-ref"
        />
        <p className="text-muted-foreground text-[11px]">
          The commit you applied the diff on (<span className="font-mono">git rev-parse HEAD</span>
          ). Defaults to the head of the default branch.
        </p>
      </div>

      {error ? (
        <Alert variant="destructive" data-testid="diff-error">
          <AlertTriangle className="size-4" aria-hidden />
          <AlertTitle>Could not read this diff</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <Button
        type="button"
        size="sm"
        onClick={runPreview}
        disabled={pending || !diff.trim()}
        data-testid="diff-preview"
      >
        {pending ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
        ) : (
          <Eye className="size-3.5" aria-hidden />
        )}
        Preview
      </Button>

      {p && preview ? (
        <div
          className="border-border space-y-3 rounded-md border p-3"
          data-testid="diff-preview-result"
        >
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-xs sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground text-[10px] tracking-wide uppercase">Commit</dt>
              <dd title={p.commitSha}>{shortSha(p.commitSha)}</dd>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <dt className="text-muted-foreground text-[10px] tracking-wide uppercase">File</dt>
              <dd className="truncate" title={p.filePath}>
                {p.filePath}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-[10px] tracking-wide uppercase">Lines</dt>
              <dd>{lineRangeLabel(p.startLine, p.endLine, "L")}</dd>
            </div>
          </dl>
          {p.movedFrom ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              The diff said line {p.movedFrom}, but the code is at line {p.startLine} in this
              commit. The mutant will use line {p.startLine}.
            </p>
          ) : null}
          <MonacoDiff
            original={p.originalCode}
            modified={p.mutatedCode}
            language={languageForPath(p.filePath)}
            height={200}
            className="border-border overflow-hidden rounded-md border"
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setDrawerOpen(true)} data-testid="diff-continue">
              Continue: add test details <ArrowRight className="size-3.5" aria-hidden />
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link
                href={routes.projectCode(project.owner, project.repo, p.filePath, {
                  ref: p.commitSha,
                  line: p.startLine,
                  endLine: p.endLine,
                })}
              >
                <Code2 className="size-3.5" aria-hidden /> View in code browser
              </Link>
            </Button>
          </div>
          <SuggestMutantDrawer
            key={`${p.commitSha}:${p.filePath}:${p.startLine}:${preview.diff}`}
            open={drawerOpen}
            onOpenChange={setDrawerOpen}
            project={project}
            commitSha={p.commitSha}
            filePath={p.filePath}
            language={languageForPath(p.filePath)}
            lines={p.lines}
            selectedLine={p.startLine}
            selectedEndLine={p.endLine}
            initialMutatedCode={p.mutatedCode}
          />
        </div>
      ) : null}
    </div>
  );
}
