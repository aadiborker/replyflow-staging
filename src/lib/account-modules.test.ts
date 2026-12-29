import { describe, expect, it } from "vitest";
import {
  applyModuleDependencies,
  hasAnyReportsModule,
  hasModule,
  normalizeEnabledModules,
} from "./account-modules";

describe("normalizeEnabledModules", () => {
  it("defaults to all modules when null/undefined", () => {
    expect(normalizeEnabledModules(null)).toContain("flows");
    expect(normalizeEnabledModules(undefined)).toContain("commerce");
  });

  it("keeps an explicit empty list empty", () => {
    expect(normalizeEnabledModules([])).toEqual([]);
  });

  it("filters unknown ids", () => {
    expect(normalizeEnabledModules(["flows", "nope"])).toEqual(["flows"]);
  });
});

describe("applyModuleDependencies", () => {
  it("drops commerce when flows is off", () => {
    expect(
      applyModuleDependencies(["commerce", "broadcasts"]),
    ).toEqual(["broadcasts"]);
  });

  it("keeps commerce when flows is on", () => {
    expect(
      applyModuleDependencies(["flows", "commerce"]),
    ).toEqual(["flows", "commerce"]);
  });
});

describe("hasModule / hasAnyReportsModule", () => {
  it("checks membership", () => {
    expect(hasModule(["flows"], "flows")).toBe(true);
    expect(hasModule(["flows"], "pipelines")).toBe(false);
    expect(hasAnyReportsModule(["commerce"])).toBe(true);
    expect(hasAnyReportsModule(["pipelines"])).toBe(false);
  });
});
