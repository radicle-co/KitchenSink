# 0117. A phone alert can hold the timer's name and the recipe's title, and it counts as the timer's signal

- **Status:** Accepted
- **Date:** 2027-01-01
- **Relates to:** ADR-0094 (the kept cooking-session record), which does not change

## Context

A timer can end while the app is not in front. The phone can then show a local notification (an alert). If an alert does not name what ended, it is not useful. ADR-0094 forbids those words in our kept record, because a record can outlive
the cook on a shared browser. An alert is held by the phone, not by our record, and it exists only on a phone.

Two signals for one end (the alert, then the app's alarm at the return) are noise. With no signal at all, the cook loses
a timer.

## Decision

1. An alert on the phone can hold the timer's name and the recipe's title. Our record, logs and error reports never
   hold them. A report holds a code, never the library's own error object.
2. When a timer ends while the app is in the background and its alert was set, the alert is the signal. The record
   goes from ringing to ended-away (`alerted`), and the app makes no sound for that end.
3. "Set" is not "shown". When the app is in front again and the alert did not reach the cook (it is still pending,
   the phone cannot show alerts, or the phone does not answer), the app takes it back (`alertMissed`) and rings.

## Consequences

- A shown alert stays on the lock screen until the cook or the app removes it.
- Android keeps the words in a file of the notification library, and the phone's own backup can include that file.
  The recipe drafts on the phone are in the same position. Turning backup off is a decision for the whole app.
- Sign-out, a change of cook and an erased account remove every alert on this phone the next time Commise runs on it.
  A sign-out on another device cannot reach it before that.
- Alerts turned off and then on again while away, with an end in between, gives no signal. A timer that ends while the
  phone is switched off gives none either.
- The words can change with any release. The shape of the data inside an alert lives longer, and the adapter parses
  it.
