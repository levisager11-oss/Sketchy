import { describe, expect, it } from "vitest";
import { insetsFor } from "../src/client/safe";

const none = { l: 0, r: 0, b: 0 };

describe("keeping clear of a phone's edges", () => {
  it("leaves a computer alone", () => {
    expect(insetsFor(1280, 720, 1440, 900, none, false)).toEqual(none);
    expect(insetsFor(1440, 900, 1440, 900, none, false)).toEqual(none);
    expect(insetsFor(890, 500, 1440, 900, none, false)).toEqual(none);
  });
  it("uses what the phone reports when the game fills the screen on its side", () => {
    expect(insetsFor(852, 373, 393, 852, { l: 59, r: 59, b: 21 }, true)).toEqual({ l: 59, r: 59, b: 21 });
    // The notch is on one side only, but both sides get the same margin, so nothing sits off-centre.
    expect(insetsFor(844, 390, 390, 844, { l: 47, r: 0, b: 21 }, true)).toEqual({ l: 47, r: 47, b: 21 });
  });
  it("takes the usual sizes when an iPhone with a notch reports nothing", () => {
    expect(insetsFor(844, 370, 390, 844, none, true)).toEqual({ l: 50, r: 50, b: 21 });
    // An iPhone without a notch (short screen) has nothing to keep clear of.
    expect(insetsFor(667, 375, 375, 667, none, true)).toEqual(none);
    // An Android phone only when it says so.
    expect(insetsFor(800, 360, 360, 800, none, false)).toEqual(none);
    expect(insetsFor(800, 360, 360, 800, { l: 30, r: 0, b: 0 }, false)).toEqual({ l: 30, r: 30, b: 0 });
  });
  it("keeps Toki's small frame on an upright phone as it is", () => {
    expect(insetsFor(390, 292, 390, 844, { l: 0, r: 0, b: 34 }, true)).toEqual(none);
  });
  it("keeps clear of the home bar when the game fills an upright phone", () => {
    expect(insetsFor(390, 745, 390, 844, { l: 0, r: 0, b: 34 }, true)).toEqual({ l: 0, r: 0, b: 34 });
    expect(insetsFor(390, 745, 390, 844, none, true)).toEqual({ l: 0, r: 0, b: 30 });
    // In Safari with its bars the game ends above them.
    expect(insetsFor(390, 600, 390, 844, none, true)).toEqual(none);
  });
});
