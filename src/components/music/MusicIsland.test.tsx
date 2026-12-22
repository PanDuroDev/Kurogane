import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useIslandPhase, useTucked } from "./MusicIsland";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useTucked", () => {
  it("stays in place while no other app is in front", () => {
    const send = vi.fn();
    const { result } = renderHook(() => useTucked(false, send));
    expect(result.current.hidden).toBe(false);
    act(() => { expect(result.current.enter()).toBe(false); });
    expect(send).not.toHaveBeenCalled();
  });

  it("comes down when touched over another app, and goes back up after the pointer leaves", () => {
    const send = vi.fn();
    const { result } = renderHook(() => useTucked(true, send));
    expect(result.current.hidden).toBe(true);

    act(() => { expect(result.current.enter()).toBe(true); });
    expect(result.current.hidden).toBe(false);
    expect(send).toHaveBeenLastCalledWith("peek");

    act(() => { result.current.leave(); });
    // Coming back in time keeps it down.
    act(() => { vi.advanceTimersByTime(300); });
    act(() => { expect(result.current.enter()).toBe(false); });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(result.current.hidden).toBe(false);

    act(() => { result.current.leave(); });
    act(() => { vi.advanceTimersByTime(800); });
    expect(result.current.hidden).toBe(true);
    expect(send).toHaveBeenLastCalledWith("unpeek");
  });

  it("returns for good when the other app closes", () => {
    const send = vi.fn();
    const { result, rerender } = renderHook(({ tucked }) => useTucked(tucked, send), { initialProps: { tucked: true } });
    act(() => { result.current.enter(); });
    rerender({ tucked: false });
    expect(result.current.hidden).toBe(false);
    rerender({ tucked: true });
    expect(result.current.hidden).toBe(true);
  });
});

describe("useIslandPhase", () => {
  const start = (shown: boolean, ready = true) =>
    renderHook((props: { shown: boolean; ready: boolean }) => useIslandPhase(props.shown, props.ready), { initialProps: { shown, ready } });
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  it("arrives as a circle, then widens, and leaves the same way back", () => {
    const { result, rerender } = start(true);
    expect(result.current).toBe("out");
    wait(60);
    expect(result.current).toBe("dot");
    wait(500);
    expect(result.current).toBe("in");
    rerender({ shown: false, ready: true });
    expect(result.current).toBe("dot");
    wait(350);
    expect(result.current).toBe("out");
  });

  it("waits a little for the cover, but never long", () => {
    const { result, rerender } = start(true, false);
    wait(200);
    expect(result.current).toBe("out");
    rerender({ shown: true, ready: true });
    wait(60);
    expect(result.current).toBe("dot");

    const late = start(true, false);
    wait(750);
    expect(late.result.current).toBe("dot");
  });

  it("turns round when the app is left again halfway", () => {
    const { result, rerender } = start(true);
    wait(60);
    wait(500);
    rerender({ shown: false, ready: true });
    wait(100);
    rerender({ shown: true, ready: true });
    wait(500);
    expect(result.current).toBe("in");
  });

  it("stays away until it is wanted", () => {
    const { result } = start(false);
    wait(5000);
    expect(result.current).toBe("out");
  });
});
