import { describe, expect, it } from "vitest";
import { clean, close, fold, goodName, mask, same, tidy } from "../src/shared/text";

describe("comparing guesses", () => {
  it("ignores capitals, spaces and hyphens", () => {
    expect(same("Ice Cream", "ice cream")).toBe(true);
    expect(same("icecream", "ice cream")).toBe(true);
    expect(same("teddy bear", "teddy-bear")).toBe(true);
    expect(same("", "cat")).toBe(false);
  });
  it("takes umlauts written three ways", () => {
    expect(same("baer", "Bär")).toBe(true);
    expect(same("bar", "Bär")).toBe(true);
    expect(same("BÄR", "Bär")).toBe(true);
    expect(same("strasse", "Straße")).toBe(true);
    expect(fold("Schildkröte")).toBe("schildkroete");
  });
  it("knows a near miss", () => {
    expect(close("elefant", "elephant")).toBe(false);
    expect(close("elephan", "elephant")).toBe(true);
    expect(close("lighthose", "lighthouse")).toBe(true);
    expect(close("cat", "car")).toBe(false);
    expect(close("house", "house")).toBe(false);
    expect(close("mouse", "house")).toBe(true);
  });
});

describe("what players type", () => {
  it("is tidied", () => {
    expect(tidy("  hi\n<b>there</b>  ", 80)).toBe("hi b there /b");
    expect(tidy(5, 80)).toBe("");
    expect(tidy("x".repeat(200), 80)).toHaveLength(80);
  });
  it("has bad words starred out", () => {
    expect(mask("you fucking idiot")).toBe("you ******* idiot");
    expect(mask("sh1t")).toBe("****");
    expect(mask("fuuuuck")).toBe("*******");
    expect(mask("f u c k you")).toBe("******* you");
    expect(mask("du Arschloch")).toBe("du *********");
    expect(mask("Scheisse")).toBe("********");
  });
  it("leaves harmless words alone", () => {
    for (const w of ["class", "grass", "Marsch", "cockpit", "peacock", "Essex", "assassin", "Barsch", "pass the salt", "a b c d", "dickens", "Schwanz", "title"]) {
      expect(clean(w), w).toBe(true);
    }
  });
  it("refuses rude names", () => {
    expect(goodName("  Mia  ")).toBe("Mia");
    expect(goodName("xX_fuck_Xx")).toBe("");
    expect(goodName("")).toBe("");
    expect(goodName("a very long name indeed")).toHaveLength(16);
  });
});
