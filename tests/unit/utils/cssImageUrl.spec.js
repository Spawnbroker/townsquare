import { describe, expect, it } from "vitest";
import cssImageUrl from "../../../src/utils/cssImageUrl";

describe("cssImageUrl", () => {
  it("normalizes Windows-style paths", () => {
    expect(
      cssImageUrl("C:\\Users\\Raja\\images\\token.png"),
    ).toBe('url("C:/Users/Raja/images/token.png")');
  });

  it("escapes double quotes in image URLs", () => {
    expect(cssImageUrl('images/my"token.png')).toBe(
      'url("images/my\\"token.png")',
    );
  });

  it("wraps image paths in CSS url()", () => {
    expect(cssImageUrl("images/token.png")).toBe(
      'url("images/token.png")',
    );
  });
});
