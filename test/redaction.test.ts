import { describe, expect, it } from "vitest";
import {
  redactValue,
  sanitizeCommandLine,
  sanitizeUrl,
} from "../src/security/redaction.js";

describe("redaction", () => {
  it("redacts sensitive keys recursively", () => {
    expect(
      redactValue({
        nested: { access_token: "secret", safe: "visible" },
        Authorization: "******",
      }),
    ).toEqual({
      nested: { access_token: "[REDACTED]", safe: "visible" },
      Authorization: "[REDACTED]",
    });
  });

  it("removes URL credentials and sensitive query parameters", () => {
    const source = new URL("https://example.test/path?token=abc&region=west");
    source.username = "user";
    source.password = "pass";
    const value = sanitizeUrl(source.toString());
    expect(value).not.toContain("user");
    expect(value).not.toContain("pass");
    expect(value).not.toContain("abc");
    expect(value).toContain("region=west");
  });

  it("sanitizes separate and inline sensitive command-line values", () => {
    expect(sanitizeCommandLine("tool --password hunter2 token=abc")).toBe(
      "tool --password [REDACTED] token=[REDACTED]",
    );
  });
});
