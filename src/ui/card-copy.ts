/**
 * A sharp picture of a card, for over the blur behind its menu: the card's own
 * elements with the looks they have now. It sits in a copy of the card's
 * parents too, which take no room but keep the rules and variables that depend
 * on them, such as those of ::before.
 */
export function cardCopy(card: HTMLElement): HTMLElement {
  const copy = card.cloneNode(true) as HTMLElement;
  const from = [card, ...card.querySelectorAll<HTMLElement>("*")];
  const to = [copy, ...copy.querySelectorAll<HTMLElement>("*")];
  from.forEach((element, index) => {
    const looks = getComputedStyle(element);
    const { style } = to[index];
    for (const name of looks) style.setProperty(name, looks.getPropertyValue(name));
    style.setProperty("animation", "none");
    style.setProperty("transition", "none");
    to[index].removeAttribute("id");
    if (element instanceof HTMLImageElement) drawInstead(element, to[index]);
  });
  for (const [name, value] of Object.entries({
    position: "relative", inset: "auto", margin: "0", width: "100%", height: "100%", transform: "none", translate: "none", scale: "none", outline: "none",
  })) copy.style.setProperty(name, value);

  let top = copy;
  for (let parent = card.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const shell = parent.cloneNode(false) as HTMLElement;
    shell.removeAttribute("id");
    shell.style.setProperty("display", "contents", "important");
    shell.append(top);
    top = shell;
  }
  return top;
}

/** A picture's address may be gone once it has loaded (components/Img.tsx), so its copy is drawn. */
function drawInstead(image: HTMLImageElement, copy: HTMLElement) {
  if (!image.complete || !image.naturalWidth) return;
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext("2d")?.drawImage(image, 0, 0);
  canvas.className = image.className;
  canvas.style.cssText = copy.style.cssText;
  // It may still have been fading in.
  canvas.style.opacity = "1";
  copy.replaceWith(canvas);
}
