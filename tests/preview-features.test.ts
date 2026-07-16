import { describe, expect, it } from "vitest";
import {
  defaultPreviewFeatureFlags,
  enabledPreviewFeatures,
  previewFeatureNames,
} from "../src/editor/preview-features";

describe("preview migration feature flags", () => {
  it("keeps every Atomic preview module disabled at the baseline", () => {
    expect(enabledPreviewFeatures()).toEqual(new Set());
    expect(previewFeatureNames.every((feature) => !defaultPreviewFeatureFlags[feature])).toBe(true);
  });

  it("only exposes explicitly enabled modules to a future provider", () => {
    expect(
      enabledPreviewFeatures({ ...defaultPreviewFeatureFlags, table: true, image: true }),
    ).toEqual(new Set(["table", "image"]));
  });
});
