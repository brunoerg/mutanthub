import { expect, type Locator } from "@playwright/test";

/* eslint-disable @typescript-eslint/no-explicit-any -- Monaco is an untyped page global here. */

// Each callback runs in the browser, so the lookup is repeated inline: Playwright cannot ship helpers.
// `window.monaco` is installed by the AMD loader @monaco-editor/react uses.

async function diffIn(scope: Locator) {
  const diff = scope.getByTestId("monaco-diff");
  await expect
    .poll(() =>
      diff.evaluate((el) =>
        (window as any).monaco?.editor
          .getDiffEditors()
          .some((d: any) => el.contains(d.getContainerDomNode())),
      ),
    )
    .toBe(true);
  return diff;
}

/** Replaces the modified (right) side of the diff editor in `scope`, as typing would. */
export async function setModifiedCode(scope: Locator, value: string) {
  const diff = await diffIn(scope);
  await diff.evaluate((el, v) => {
    (window as any).monaco.editor
      .getDiffEditors()
      .find((d: any) => el.contains(d.getContainerDomNode()))
      .getModifiedEditor()
      .setValue(v);
  }, value);
}
