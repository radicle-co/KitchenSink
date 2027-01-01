# The language detector: choice and calibration

## The library

- `eld` 2.1.1, `large` data, pinned. 60 languages; each has a language profile on Node 24.
- Licence: Apache-2.0 for the code; the data file carries the same header. The data is counts of letter groups and holds
  no text. The author does not name the texts it was counted from.
- Size: 8.8 MB installed. Loading takes about half a second and about 420 MB of memory (`medium`: 0.2 s, 180 MB).
- The first comparison, best guess right out of 408 recipe sentences in 51 languages or scripts, written by a model:
  `eld` 320, `cld3-asm` 318 (wrong with full confidence on several, and its engine is archived), `tinyld` 261, `franc` 226. `lingua` was not measured.

## The two parts

- `setting.tsv`, 217 recipes, written by models. The data size and the threshold were chosen on it. A second model
  named the language of its 117 near-pair texts without the labels; it differed on none.
- `bar.tsv`, 326 recipes (the held-out part), written by a model that saw neither the setting part nor any score, and
  committed before the detector read it. A second model labelled its 143 near-pair texts blind; it differed on none.
  One exact tie was added later and committed before it was read.
- No native reader checked any text.
- The columns were filled from the rules before the first run. Afterwards they took the run's answers.

## The constants

- `MIN_MARGIN` 0.03. On the setting part `large` has no wrong recipe from 0.02 up; `medium` still has three at 0.03.
  `medium` also ends 18 of 127 longer recipes "not sure" against 16 for `large`.
- `MIN_LETTER_BYTES` 14. With 10 or 12 three recipes of the setting part were wrong; 18 only adds "not sure".
- The threshold was not moved after the held-out part was read.

## Results

|                                                                                 | Setting                | Held out      |
| ------------------------------------------------------------------------------- | ---------------------- | ------------- |
| Recipes of one language answered with another: no page / right page / page `en` | 0 / 0 / 0              | 1 / 1 / 1     |
| Longer recipes "not sure", no page, without Malay, Hindi and Marathi            | 16 of 127              | 16 of 200     |
| Short recipes "not sure", no page                                               | 15 of 60               | 54 of 60      |
| Malay, Hindi, Marathi, longer, no page: "not sure"                              | 8 of 8, 8 of 8, 7 of 8 | 10 of 10 each |

The product owner's bar of 1 in 50 for longer recipes is not met. The threshold was not lowered to meet it.

Languages of which half or more of the longer held-out recipes end "not sure" with no page language: Malay, Hindi,
Marathi (10 of 10), Russian (8 of 10), Bulgarian (2 of 2), Kurdish (the other one of its two is answered wrongly).

An English line after the last step of each longer held-out recipe: "Serve hot with rice or naan." turns none. A line of
52 letters turns `am-long-2` and `zh-long-2` into `en`. On the setting part the short line turns `no-long-2`,
`da-long-2` and `nl-long-2` (their sentences are very short), and the long one also `pt-long-2`, `ms-long-2`,
`hi-long-2` and `mr-long-2`.

## Open, decided before the first language is stored (FR-012c, T178)

The product owner accepted these while nothing calls the vote. Each is open again before T178.

- A Russian or Bulgarian recipe that is pasted, with no page language, mostly gets no language. The best guess is right,
  with too small a margin, and with the right page language each is decided.
- A Kurdish text can be taken for another language. None of the three held-out Kurdish recipes is read as Kurdish, also
  with page `ku`: `ku-long-1` is read as Basque, the two others end "not sure". Wrong Kurdish sentences have margins up
  to 0.148, so no usable threshold repairs it.
- `either-1` and `either-2` (very short, Norwegian or Danish) on a page that says `en` are answered `en`, by step 4 of
  FR-012c.
- **A recipe in any language outside the detector's 60, on a page that does not name it, can be read as another
  language, near or not.** This one is not accepted: it waits for the product owner's answer. Examples from the
  held-out part: Galician as `pt`, Afrikaans as `nl`, Nynorsk as `no`, Cantonese as `zh`, Serbian in Latin letters as
  `hr`, the Swahili `sw-long-2` as `fil`, the Uzbek `uz-long-1` as `en`. Macedonian, Welsh, Indonesian, and Hindi and
  Greek in Latin letters ended "not sure". When the page names the language, all of these end "not sure".

Also known: a recipe of a few steps, some too short to judge, beside a long English line can be read as English.

Languages of the detector without a language profile: none.

## Answers that became "not sure" only after the run

The rules predicted a language for these; the detector did not reach the threshold.

- Setting: `bg-long-1`, `bg-short`, `da-short`, `es-short`, `ku-long-1`, `ku-short`, `lv-short`, `mr-short`,
  `no-long-1`, `ru-long-1`, `sr-short`, `da-long-2`, `sr-long-2`, `sr-long-3`, `sr-long-4`, `sr-long-6`, `sr-long-8`,
  `ru-long-2`, `ru-long-3`, `ru-long-4`, `ru-long-6`, `ru-long-7`, `ru-long-8`, `mixed-three-none`.
- Held out: `no-long-9`, `da-long-3`, `da-long-10`, `hr-short`, `sr-long-4`, `sk-short`, `ms-short`, `uk-long-10`,
  `ru-long-1` to `ru-long-6`, `ru-long-9`, `ru-long-10`, `bg-long-1`, `bg-long-2`, `bg-short`, `es-short`, `et-short`,
  `fa-short`, `ku-long-2`, `ku-short`, `lt-short`, `zh-short`, `pl-short`, `ro-short`, `mk-long-1`, `mk-long-2`,
  `mixed-three-en-1`, `mixed-three-2`, `either-1` to `either-4`.

Longer held-out recipes "not sure" with no page language, apart from Malay, Hindi and Marathi: `no-long-9`,
`da-long-3`, `da-long-10`, `sr-long-4`, `uk-long-10`, `ru-long-1` to `ru-long-6`, `ru-long-9`, `ru-long-10`,
`bg-long-1`, `bg-long-2`, `ku-long-2`.

## Sentences nearest the threshold (both parts, sentences of recipes of one known language)

At or above 0.03:

| Margin | Language | Sentence                                                                                  |
| ------ | -------- | ----------------------------------------------------------------------------------------- |
| 0.0300 | da       | Pisk æg og sukker til en luftig æggesnaps.                                                |
| 0.0301 | cs       | Na rozpálené pánvi smažte tenké palačinky.                                                |
| 0.0303 | uk       | Замісіть пружне тісто на кефірі.                                                          |
| 0.0308 | no       | Stek i tjue minutter.                                                                     |
| 0.0312 | sk       | Klobása sa pokrája na kolieska a krátko opečie.                                           |
| 0.0312 | uk       | Викладіть на тарілку, змастіть, тут згодиться майонез, і посипте, бо часник дає гостроту. |
| 0.0313 | no       | Rør inn egg og havregryn til alt henger sammen.                                           |
| 0.0315 | uk       | Дрібно наріжте цибулю.                                                                    |
| 0.0316 | be       | Паліце пасту соусам, пасыпце цёртым сырам і адразу падавайце, пакуль яна гарачая.         |
| 0.0316 | ru       | Выложите на блюдо, смажьте майонезом и посыпьте, ведь чеснок даёт остроту.                |

Under 0.03:

| Margin | Language | Sentence                                                                         |
| ------ | -------- | -------------------------------------------------------------------------------- |
| 0.0300 | fa       | برنج را جداگانه آبکش کنید و دم بگذارید.                                          |
| 0.0299 | ru       | Полейте пасту соусом, посыпьте тёртым сыром и сразу подавайте, пока она горячая. |
| 0.0298 | sr       | Убаците сланину и ловор и кувајте док зрна не омекшају.                          |
| 0.0295 | uk       | Гречку промийте і прожарте на сухій пательні.                                    |
| 0.0293 | hr       | Narežite špek na kockice i popržite ga.                                          |
| 0.0292 | ru       | Почистите рыбу и обсушите бумажным полотенцем.                                   |
| 0.0291 | da       | Mos dem med mælk og en klat smør.                                                |
| 0.0290 | hr       | Kuhajte juhu dvadesetak minuta pa posolite.                                      |
| 0.0290 | uk       | Додайте борошно і сіль.                                                          |
| 0.0287 | da       | Rør farsen sej med salt i et par minutter.                                       |

The highest margins of a wrong sentence, all Kurdish: 0.148 (`ca`), 0.117 (`cs`), 0.066 (`eu`), 0.063 (`eu`), 0.036
(`ca`). Without Kurdish the highest is 0.033 in either part.
