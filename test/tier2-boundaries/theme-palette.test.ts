import { expect, test } from "bun:test";
import {
  MC_ROLES, MC_SPECS, MC_STYLES, previewSchemes, resolveScheme,
} from "../../client/src/utils/mc-utils";

test("all preview dots match the active theme across styles, modes and specs", () => {
  expect(new Set(MC_ROLES).size).toBe(51);
  expect(new Set(MC_STYLES).size).toBe(9);
  for (const spec of MC_SPECS) {
    for (const dark of [false, true]) {
      for (const hue of [0, 240, 297.5, 360]) {
        const grid = previewSchemes(hue, dark, spec);
        expect(grid.map(entry => entry.style)).toEqual([...MC_STYLES]);
        for (const { style, colors } of grid) {
          const active = resolveScheme(hue, dark, style, spec);
          expect(Object.keys(active)).toEqual([...MC_ROLES]);
          for (const role of MC_ROLES) {
            if (role.endsWith("Dim") && !role.endsWith("FixedDim") && active[role] === null) continue;
            expect(active[role]).toMatch(/^#[\da-f]{6}$/);
          }
          for (const role of ["primary", "secondary", "tertiary"] as const) {
            expect(colors[role]).toBe(active[role]);
          }
        }
      }
    }
  }
});

test("moving through the preview grid does not evict either active theme", () => {
  const light = resolveScheme(240, false, "tonalSpot", "2025");
  const dark = resolveScheme(240, true, "tonalSpot", "2025");
  for (let hue = 240; hue < 300; hue += 5) previewSchemes(hue, false, "2025");
  expect(resolveScheme(240, false, "tonalSpot", "2025")).toBe(light);
  expect(resolveScheme(240, true, "tonalSpot", "2025")).toBe(dark);
  expect(previewSchemes(240, true, "2025")[0].colors.primary).toBe(dark.primary);
});
