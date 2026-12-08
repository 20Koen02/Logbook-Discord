import { onTestFinished, vi } from "vitest";

export function freezeTime(iso = "2026-12-08T12:00:00Z") {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
  onTestFinished(() => {
    vi.useRealTimers();
  });
}
