// @dr DR-23 DR-24
import assert from "node:assert/strict";
import { describe, test } from "./_node.mjs";
import { tidyWords, whySentence } from "../../app/fmt.js";

describe("tidyWords", () => {
  test("drops the status bar and stray marks and keeps the words", () => {
    const raw = "7:45 AM\n@ *\nYour Collection\nCOLOR\nBRIDGE\nCoated\nAll Color Guides\n^";
    const t = tidyWords(raw);
    assert.equal(t.short, "Your Collection COLOR BRIDGE Coated All Color Guides");
    assert.equal(t.full, raw);
    assert.equal(t.more, true);
  });

  test("a clock, a battery level and a carrier never lead", () => {
    assert.equal(tidyWords("9:41\n87%\nLTE\nGood\nmorning").short, "Good morning");
    assert.equal(tidyWords("TF10:24\n1*\nzzZ").short, "zzZ");
    assert.equal(tidyWords("4:34 PM\nWelcome to Anchor!\n@ 1 *").short, "Welcome to Anchor!");
    assert.equal(tidyWords("12:30 Lunch with Ana").short, "Lunch with Ana");
  });

  test("symbols standing alone inside a line go, words and numbers stay", () => {
    assert.equal(tidyWords("COLOR PALETTES • 30 JUL 2016").short, "COLOR PALETTES 30 JUL 2016");
    assert.equal(tidyWords("Food for Dog ~ Pet Accessories ~").short, "Food for Dog Pet Accessories");
    assert.equal(tidyWords("$115,246.54\nChoose asset to buy").short, "$115,246.54 Choose asset to buy");
  });

  test("lines of one or two marks are noise, repeated lines collapse", () => {
    assert.equal(tidyWords("X\n(A)\nQ\n=\n• SO\nReady to go further?\nReady to go further?").short, "Ready to go further?");
  });

  test("it stops near 120 characters on a word and says there is more", () => {
    const raw = Array.from({ length: 40 }, (_, i) => `word${i} text`).join("\n");
    const t = tidyWords(raw);
    assert.ok(t.short.length <= 121, String(t.short.length));
    assert.match(t.short, /…$/);
    assert.doesNotMatch(t.short, /\bwor…$|\btex…$/);
    assert.equal(t.more, true);
    assert.equal(t.full, raw);
  });

  test("short clean text needs no expansion, and nothing readable gives nothing", () => {
    const clean = tidyWords("PetCare\nHome\nService");
    assert.equal(clean.short, "PetCare Home Service");
    assert.equal(clean.more, false, "joining lines loses nothing");
    assert.equal(tidyWords("Open sesame").more, false);
    assert.equal(tidyWords("9:41\n@ *\n^").short, "");
    assert.equal(tidyWords(null).short, "");
  });
});

describe("whySentence", () => {
  test("words, note and light read as one sentence", () => {
    assert.equal(whySentence('words: "grainy", "dusk", "warm"; owner note'), "Matches the words grainy, dusk and warm; the note mentions it.");
    assert.equal(whySentence('words: "muted"'), "Matches the word muted.");
    assert.equal(whySentence("light: warm, dusk; used 2x"), "The light reads warm and dusk; used 2 times before.");
  });

  test("palette names lose their hex, pins and the general parts keep their names", () => {
    assert.equal(whySentence("palette near rose f8f6f5, sand d6afa6"), "Its palette is near rose and sand.");
    assert.equal(whySentence("pinned: dusk and grain; similar look"), "Pinned in dusk and grain; looks like a frame already chosen.");
    assert.equal(whySentence("used 1x; general taste"), "Used once before; fits the general taste.");
    assert.equal(whySentence("weak match"), "A weak match.");
  });

  test("a cut line or a part it does not know comes back as it was", () => {
    assert.equal(whySentence('words: "grainy", "dusk"; palette near rose ...'), 'words: "grainy", "dusk"; palette near rose ...');
    assert.equal(whySentence("something new; owner note"), "something new; owner note");
    assert.equal(whySentence(""), "");
    assert.equal(whySentence(null), "");
  });

  test("no sentence carries an exclamation mark, an emoji or a dash", () => {
    for (const raw of ['words: "a", "b"; owner note; used 3x', "palette near rose aabbcc; light: dusk", "weak match"]) {
      assert.doesNotMatch(whySentence(raw), /[!\u2013\u2014]|\p{Extended_Pictographic}/u);
    }
  });
});
