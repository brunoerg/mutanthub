"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTheme } from "@/components/layout/theme-provider";
import { Skeleton } from "@/components/ui/skeleton";
import { defineMonacoThemes, monacoThemeFor } from "./monaco-theme";

const DiffEditor = dynamic(() => import("@monaco-editor/react").then((m) => m.DiffEditor), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full" />,
});

interface MonacoDiffProps {
  original: string;
  modified: string;
  language?: string;
  height?: number | string;
  /** Render inline (single column) instead of side-by-side. */
  inline?: boolean;
  /** Let the reader drag the bottom edge to make the diff taller. */
  resizable?: boolean;
  /**
   * Makes the modified side editable and reports every change. The `modified`
   * prop is then only the initial value: later changes to it are ignored.
   */
  onModifiedChange?: (value: string) => void;
  /** Same as `onModifiedChange`, for the original side. */
  onOriginalChange?: (value: string) => void;
  className?: string;
}

/** Lazy-loaded Monaco diff editor for original vs mutated code. Read-only unless a change handler is given. */
export function MonacoDiff({
  original,
  modified,
  language = "plaintext",
  height = 240,
  inline = false,
  resizable = false,
  onModifiedChange,
  onOriginalChange,
  className,
}: MonacoDiffProps) {
  const { resolvedTheme } = useTheme();
  // Editable sides get only their initial value through the wrapper: feeding every keystroke back
  // as a prop resets the original model, and lets a stale modified value overwrite newer typing.
  const [initialOriginal] = useState(original);
  const [initialModified] = useState(modified);
  const handlers = useRef({ onModifiedChange, onOriginalChange });
  useEffect(() => {
    handlers.current = { onModifiedChange, onOriginalChange };
  });
  return (
    <div
      className={className}
      // `resize` needs a non-visible overflow; automaticLayout re-lays out Monaco as it changes.
      style={{ height, ...(resizable ? { resize: "vertical", overflow: "hidden" } : null) }}
      data-testid="monaco-diff"
    >
      <DiffEditor
        original={onOriginalChange ? initialOriginal : original}
        modified={onModifiedChange ? initialModified : modified}
        language={language}
        theme={monacoThemeFor(resolvedTheme)}
        beforeMount={defineMonacoThemes}
        onMount={(diff) => {
          const originalEditor = diff.getOriginalEditor();
          const modifiedEditor = diff.getModifiedEditor();
          originalEditor.onDidChangeModelContent(() =>
            handlers.current.onOriginalChange?.(originalEditor.getValue()),
          );
          modifiedEditor.onDidChangeModelContent(() =>
            handlers.current.onModifiedChange?.(modifiedEditor.getValue()),
          );
        }}
        keepCurrentOriginalModel
        keepCurrentModifiedModel
        options={{
          readOnly: !onModifiedChange,
          originalEditable: !!onOriginalChange,
          renderSideBySide: !inline,
          // The inline fallback hides the original editor, so an editable original must stay side by side.
          useInlineViewWhenSpaceIsLimited: !onOriginalChange,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          fontSize: 12,
          lineNumbersMinChars: 3,
          renderOverviewRuler: false,
          scrollbar: { alwaysConsumeMouseWheel: false },
          diffWordWrap: "off",
          automaticLayout: true,
        }}
      />
    </div>
  );
}
