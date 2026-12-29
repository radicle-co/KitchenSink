# 0115: Fingerprint format 1 defines its runs, its keyed hash and its key bytes

- **Status:** Accepted
- **Date:** 2026-12-29
- **Amends:** [ADR-0112](0112-fingerprint-format-1-defines-its-own-words.md), which fixes the words, and
  [ADR-0102](0102-public-versions-of-imported-recipes.md) decision 6. This decision fixes what is made from the words.
- **Code:** `packages/shared/wording-fingerprint` (server only).

## Context

ADR-0112 fixes how a text is cut into words. A stored fingerprint is a set of keyed hashes of runs of those words. Three
more things are as permanent as the words: how a run is written as bytes, how the key is read, and which part of the
hash is kept. The reason is that a stored hash cannot be made again, because the source's text is not kept. Two programs
write and read fingerprints, the service and the worker. One difference between them in any of these makes a copied text
read as new.

## Decision

These rules belong to format 1, together with the words of ADR-0112.

1. **The text.** The steps of a recipe are one text: the steps in order, joined by one line feed. On the source's side a
   step is the step text that the import read, before a cook edits it. On the side that is checked, it is the
   instruction text of the recipe. A title is a text of its own.
2. **A run** is `size` words of `comparisonWords(text)` that follow each other. The size is 5 for steps and 2 for a
   title. Runs cross the ends of sentences and of steps, so a recipe written as short steps still has runs.
3. **A text with fewer words than the size, and at least one,** gives one run of all its words. A text with no word
   gives no run.
4. **The message** of a run is its words joined by one space (U+0020), as UTF-8 bytes. Nothing is normalised again. No
   word holds a space, so two different runs never give the same message. The title hash is the same hash of
   `comparisonForm(title)`: all its words, joined by one space. A title with no word gives the hash of the empty
   message, so all such titles have one hash. The hash cannot show this: a consumer that compares titles first checks
   that its own title has a word, and else calls them not equal.
5. **The hash** is HMAC-SHA-256 of the message. Its first 8 bytes, read big-endian as a signed 64-bit integer in two's
   complement, are kept.
6. **The key** is the UTF-8 bytes of the string that the parsed keyring holds for one key version: no trim, no Base64 or
   hexadecimal decoding. A version number names one key for ever. A key string has at least 43 characters, all from A to
   Z, a to z and 0 to 9. 43 random ones hold 256 bits. Any other string is refused. That check of length and letters is
   not part of the format.
7. **A fingerprint is a set.** A run that comes twice counts once. It is stored in ascending signed numeric order, so
   the stored value does not keep the order of the text.
8. **A fingerprint names its format, its key version and its run size.** Two fingerprints that differ in one of them are
   never measured: the measure throws a typed error. In a source record the column gives the size: 5 for
   `step_shingles`, 2 for `title_shingles`. A measure of 0 means that no run is shared. An empty set, and a text of the
   caller with fewer words than the size, give no number at all.
9. **The golden set** holds, beside the words, hashes of fixed texts under a fixed test key, for both sizes: a negative
   hash, a repeated run, a short text, an empty step, a word outside ASCII and a title hash. They are computed once with
   a tool that is not our code. The service and the worker check them as they check the words.

A change to any of these rules, a run size included, is a new format once a fingerprint is stored. Before that, the
measurement of honest overlap can still change the sizes. If it gives sizes that differ by language, the record gets a
column for its sizes before the first record is written.

## Alternatives

- **Runs that stop at a sentence or a step.** It needs a rule for the end of a sentence in every script, and that rule
  is then permanent too. A recipe of short steps then has almost no runs.
- **No run for a short text.** A title of one word then leaves no trace, and what is not stored cannot be made later.
- **Unicode normalisation of the message.** The words already are the form that is compared. The engine's normalisation
  can differ for characters that Unicode 17.0 does not assign.
- **The whole 32 bytes, or a plain SHA-256.** 8 bytes fit a `bigint` column and are enough for sets of a few thousand
  runs. A hash without a key can be undone by trying the likely phrases.

## Known limits

- A text with fewer words than the size has no full run, so nothing says how much of it stands in a longer text. Each
  consumer decides what "no number" means.
- A stored set does not say that its source was that short. A source of three words, copied whole into a longer text,
  shares no run with it. When a stored set holds one hash, a consumer can also hash the shorter runs of the new text.
- Words that change places inside a run change every run that holds them. A sentence moved elsewhere changes the runs
  that cross its two ends. A sentence shorter than the size has no other runs, so short steps in a new order share
  nothing.
- A step number or a word such as "Step 1" in front of each step is a word like any other. A copy of short steps that
  adds or drops these numbers shares no run with its source. No rule removes them, because the word for "step" differs
  in every language. The measurement of honest overlap includes such copies, and the rule can still change before the
  first record.
- Whoever holds the key can test whether a phrase is in a stored fingerprint.

## Consequences

- `node:crypto` is used in this package and nowhere else for a wording hash.
- A rotated key needs no new format: the key version is stored, and a fingerprint is compared under its own key.
