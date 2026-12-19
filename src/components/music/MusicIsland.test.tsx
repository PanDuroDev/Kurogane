import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTucked } from "./MusicIsland";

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
