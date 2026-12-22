import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { LyricLine, linePassed } from "./LyricLine";

it("waits at both ends of a long line", () => {
  expect(linePassed(1000, 1000, 5000)).toBe(0);
  expect(linePassed(1700, 1000, 5000)).toBe(0);
  expect(linePassed(3000, 1000, 5000)).toBeCloseTo(0.5);
  expect(linePassed(4300, 1000, 5000)).toBe(1);
  expect(linePassed(9000, 1000, 5000)).toBe(1);
});

it("is past within six seconds, however long the line is held", () => {
  expect(linePassed(7000, 1000, 60_000)).toBe(1);
  expect(linePassed(500, 500, 500)).toBe(0);
});

it("moves a line wider than its box, and fades the end it goes on past", () => {
  const box = document.createElement("p");
  document.body.append(box);
  Object.defineProperties(box, { scrollWidth: { value: 300 }, clientWidth: { value: 100 } });
  let ms = 0;
  const line = () => <LyricLine text="A long line" from={0} to={5000} clock={() => ms} running={false} />;
  const { rerender } = render(line(), { container: box });
  expect(box.scrollLeft).toBe(0);
  expect(box.style.getPropertyValue("--fade-left")).toBe("0px");
  expect(box.style.getPropertyValue("--fade-right")).toBe("16px");
  ms = 5000;
  rerender(line());
  expect(box.scrollLeft).toBe(200);
  expect(box.style.getPropertyValue("--fade-right")).toBe("0px");
});
