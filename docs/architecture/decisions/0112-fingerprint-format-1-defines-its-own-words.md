# 0112: Fingerprint format 1 defines its own words, from pinned Unicode 17.0.0 tables

- **Status:** Accepted
- **Date:** 2026-12-26
- **Amended by:** [ADR-0115](0115-fingerprint-format-1-defines-its-runs-hash-and-key.md): what is made from the words.
  Every other part stands.
- **Amends:** [ADR-0102](0102-public-versions-of-imported-recipes.md) decision 6. A "word 5-shingle" and a "word
  2-shingle" are runs of the words defined here, and the "normalised title" is `comparisonForm(title)`.
- **Code:** `packages/shared/wording-fingerprint` (server only).

## Context

A public version of an imported recipe must be in Commise's own words. No source text is kept, so the check compares
keyed hashes of word runs. Look-alike letters, invisible characters and accents let a reader see the source's wording
while the check sees other words. A stored hash cannot be made again. So the rules that make a word are fixed with the
first stored fingerprint.

The platform's word segmenter cannot fix them: it differs between ICU versions, and the workers run on a runtime that
AWS updates.

## Decision

`comparisonWords(text)` gives the words. `comparisonForm(text)` is those words joined by one space, and no caller cuts
it again. "Letter", "mark", "number", "digit" (Nd), "unassigned" and "default-ignorable" are Unicode's classes at
17.0.0. Every class and case pair comes from the pinned package `@unicode/unicode-17.0.0`. The engine gives only NFKD
and NFC, so it must hold Unicode 17.0 or later: an older engine gives other words for some texts. "Latin", "Greek" and
"Cyrillic" letters are those of the Script property, not of Script_Extensions. "Capital" and "small letter" are the
pairs of the pinned Simple_Case_Mapping.

1. Each gap sign becomes a space, and so does each surrogate with no partner. The gap signs are the Hangul fillers
   U+115F, U+1160, U+3164 and U+FFA0, and the apostrophe signs. An apostrophe sign is one of these:
    - the apostrophe itself;
    - a Common, Inherited, Latin or Greek character whose confusables target is the apostrophe;
    - a capital whose small letter is such a sign.
2. Each unassigned code point, unless it is default-ignorable, is a word of its own. No later step changes it, and the
   parts beside it are folded alone.
3. Default-ignorable code points, U+0640, U+FFF9 to U+FFFB and each control character without White_Space are removed.
4. In a run of marks, a mark that is already in the run is dropped. U+FF9E and U+FF9F count as marks here.
5. NFKD.
6. Steps 1, 3 and 4 again, because NFKD can make their characters and join two runs of marks.
7. Lower case by the pinned Simple_Case_Mapping, then the final sigma becomes sigma.
8. The cut. Letters, marks and numbers make words, and every other character is a gap. A letter or number is a unit of
   its own when its Script_Extensions name at least one script (Common and Inherited do not count) and none of them is
   on the spaced list. A digit, and a letter with a row in the look-alike table, always join the run. A mark stays with
   the letter or number before it, and a mark with none before it is dropped.
9. Marks. On a Latin or Greek letter, on Cyrillic е and on a number, every mark goes. On another Cyrillic letter, only
   when NFC joins a mark with its base into one character, the mark stays. On any letter, the optional Arabic and Hebrew
   points go (U+064B to U+0652, U+0670, U+0591 to U+05BD, U+05BF, U+05C1, U+05C2, U+05C4, U+05C5 and U+05C7). No other
   mark is optional. Each mark is tested alone against the bare letter, whatever other marks the letter has. For
   example, U+0438 U+0306 U+0300 gives U+0439 U+0300.
10. Each digit becomes its value, the Persian yeh and kaf become the Arabic ones, and a letter maps by the look-alike
    table. Then 0 becomes o, and 1 and i become l. Then NFC.

**The spaced list** is Arabic, Armenian, Bengali, Cyrillic, Devanagari, Ethiopic, Georgian, Greek, Gujarati, Gurmukhi,
Hangul, Hebrew, Kannada, Latin, Malayalam, Oriya, Sinhala, Tamil, Telugu and Thaana. It is written by hand from CLDR 49
`scriptMetadata` (recommended for identifiers, no line break between letters), without Tibetan. Every other script is
cut letter by letter, so a script that nobody listed gets the stricter cut.

**The look-alike table** has one row for each letter outside ASCII that steps 7 and 5 leave unchanged and that looks
like Latin letters.

- Every target is put in lower case first. In it, i, l and 1 are one letter, and o and 0 are one letter.
- A letter's own look is its confusables target, with `rn` read as m. If the target is not one ASCII letter, the letter
  has no look of its own. For a Latin letter the marks of the target are dropped first, and the target can be several
  letters.
- A letter with no look of its own takes its capital's.
- A Latin letter with neither, named `LATIN SMALL LETTER X` or `LATIN SMALL LETTER X WITH ...` (with or without
  `DOTLESS` or `LONG`), maps to X. X is one letter, A to Z.
- In one script other than Latin, one letter keeps each target: first one whose own look and capital's look agree, then
  one with only its capital's look, then any other, the lower code point first.

A digit's value is its place in its block of ten.

**Versions.** The tables are generated from the pinned package and the committed `confusables.txt`, and each generated
file says which. The service's base image and the Lambda image compute the same golden set in CI.

**A change** to any rule, table, list or mark rule is a new format beside this one, once a fingerprint is stored.

The mixed-script check (`mixedScriptWords`) is not part of the format: it stores nothing, so it can move to newer tables
alone.

## Known limits

- A letter with a Latin look whose confusables target is not ASCII, such as ɛ, is missed. So are turned, joined and
  small-capital letters and ß, which have no row. Tests pin both lists.
- The soft sign ь is missed: it takes its capital's look, and then loses the row to в, which looks like the same letter.
- A blank or invisible character that is not in the lists above can split or keep a word apart. A source pasted with a
  hair space inside a word is stored as two words.
- A letter that looks like punctuation, such as "ǃ", stays a letter. A symbol that looks like a letter, such as "℮", is
  a gap. A small capital, such as "ᴀ", stays as it is.
- "º" typed for a degree sign is a letter: "180ºC" gives one word, and "180°C" gives two.
- A letter that looks like a digit, such as "З" for 3, is missed.
- Plain words can be equal: "ail" and "all", "salé" and "sale".
- Cyrillic look-alikes such as һ that lost their row, and a word written with them in one script, read as themselves.
- Two plain letters that look like one stay different: "vv" for w and "rn" for m.
- A letter with one mark twice equals the letter with it once. Four rare characters hold a mark twice by themselves, so
  they lose one. A Cyrillic letter whose mark has no composed form loses it.
- A Cyrillic letter whose extra mark composes differs from the plain letter. Outside Cyrillic, Latin and Greek, a stray
  mark makes a word differ.
- Look-alikes with several letters, strokes or hooks can make honest words equal, such as "đo" and "do". Vietnamese
  words that differ only by marks are equal, and so are Yiddish words that differ by points. In a title one such pair is
  enough.
- A sign that is no letter but looks like one (such as "|" for l), and a mathematical Greek letter inside a Latin word,
  are missed by the format and pass the mixed-script check, because their script is Common.
- A word with an apostrophe differs from the same word without it. So do "200g" and "200 g", and two spellings of one
  look outside Latin.
- "1½" and "1 1/2" differ, and so do "heiß" and "heiss".
- The function has no size limit, and its time grows in line with the length. A request body is at most 100 kB. The
  slowest text of that size, 33,000 times U+FDFA, took 0.16 seconds on a developer machine and 1.7 seconds on a CI
  runner. A caller whose text does not come from a request body limits the length itself.

## Consequences

- Texts in scripts with no spaces are compared letter by letter, so honest texts overlap more. That is measured, with
  titles and Vietnamese, before the first fingerprint is stored.
- The words of the wording check live in their own package. A guard keeps it, and its tables, out of every client
  bundle.
