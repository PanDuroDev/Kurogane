import { Fragment, type ReactNode } from "react";
import { t } from "../lib/i18n";

/** `t` for a sentence with elements in it: `words("Results for “{query}”", { query: <bdi>{query}</bdi> })`. */
export function words(text: string, parts: Record<string, ReactNode>): ReactNode {
  return t(text).split(/(\{\w+\})/).map((piece, index) => {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    return name && name in parts ? <Fragment key={index}>{parts[name]}</Fragment> : piece;
  });
}
