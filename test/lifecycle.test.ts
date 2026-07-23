import { describe, expect, it } from "vitest";
import { createShutdownController } from "../src/lifecycle.js";

describe("shutdown lifecycle", () => {
  it("stops an interval wait when a shutdown signal arrives", async () => {
    const controller = createShutdownController();
    const waiting = controller.wait(60_000);
    process.emit("SIGTERM");
    await waiting;
    expect(controller.stopping).toBe(true);
    expect(controller.signal).toBe("SIGTERM");
    controller.dispose();
  });
});
