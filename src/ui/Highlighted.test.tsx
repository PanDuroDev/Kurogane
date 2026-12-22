import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { Highlighted, HighlightMatches } from "./Highlighted";

const show = (text: string, query: string) => render(<p><Highlighted text={text} query={query} /></p>).container.querySelector("p")!;

it("marks the match and keeps the title whole", () => {
  const title = show("One Piece", "pie");
  expect(title.textContent).toBe("One Piece");
  expect([...title.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual(["Pie"]);
});

it("shows markup in a title or a search as text", () => {
  const title = show('<img src=x onerror="alert(1)"> Naruto', "<img");
  expect(title.querySelector("img")).toBeNull();
  expect(title.textContent).toContain('<img src=x onerror="alert(1)"> Naruto');
});

it("keeps Arabic letters joined where a mark cuts a word, and only there", () => {
  // ر doesn't join the و after it; ب joins the ي.
  expect(show("ناروتو", "نار").innerHTML).toBe('<mark class="search-match">نار</mark>وتو');
  expect(show("بيس", "ب").innerHTML).toBe('<mark class="search-match">ب\u200D</mark>\u200Dيس');
  expect(show("هجوم العمالقة", "العمالقه").innerHTML).toBe('هجوم <mark class="search-match">العمالقة</mark>');
});

it("takes the search from around it, and is plain text without one", () => {
  const { container } = render(<><p><Highlighted text="Naruto" /></p><HighlightMatches query="nar"><b><Highlighted text="Naruto" /></b></HighlightMatches></>);
  expect(container.innerHTML).toBe('<p>Naruto</p><b><mark class="search-match">Nar</mark>uto</b>');
});
