import { describe, expect, it } from "vitest";
import { isPostAction } from "../src/dispatch.js";

describe("main/post dispatch", () => {
  it("uses state presence to identify post execution", () => {
    expect(isPostAction(() => "")).toBe(false);
    expect(isPostAction(() => "/tmp/session")).toBe(true);
  });
});
