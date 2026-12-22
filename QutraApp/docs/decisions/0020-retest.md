# ADR 0020 — Retest

**Status:** accepted · 2026-12-21

## Context

After a client says a finding is fixed, the tester checks it again and has to show what was checked, what changed and when. Until now the app offered only the finding's status menu: nothing linked "verified" to a second observation, and a built-in check's evidence named its target only in a translated title, so it could not be sent again.

## Decision

1. **Only evidence that records its source runs again.** A built-in check's evidence (HTTP, TLS, RDAP) now carries `check`: the tool, the target exactly as it was sent, and the scope revision it was sent under. A program run on an investigation file is replayed from the run ledger: the program, the file and the rules file. Everything else (imports, typed notes, profile and form runs, Qutra's own analysis of an unchanged file, checks saved before `check` existed) is listed in the panel with the reason it cannot run, and the tester attaches new evidence by hand. A target is never guessed from a title.
2. **The same gates, decided again.** A network check gets a fresh scope decision and attestation against today's scope, and Rust checks it again. A program run goes through the run supervisor: Private Lab consent, the program's identity, the file's hash. Before anything runs, the panel states for each check the target, what is sent and where, and today's scope decision, and says when the scope revision has changed or the scope no longer allows the target. A refused or failed check is recorded with its code; it is not retried and nothing is accepted on the tester's behalf.
3. **New output is new evidence.** It is saved and added to the finding's `evidenceIds` as soon as a check produces it, titled with the date. The retest reads its evidence from that list too, since one piece of evidence can support several findings; only the finding being retested gains the new evidence. It keeps the same `check`, so the next retest compares with this one. It also keeps the sensitivity and the report setting of the evidence it repeats. A second run in the same panel that gives the same output adds no copy.
4. **A retest is a record.** The `retests` collection holds the outcome, the note, the evidence before and after, each check with its state, and the scope revision. The outcome is the tester's choice. It maps to a status, with a history entry even when the status stays the same: fixed → verified; partly fixed → in progress; not fixed → reopened if the finding was mitigated or verified, otherwise unchanged. Each choice shows the status it leads to.
5. **An unfinished retest is kept.** The outcome, the note, typed evidence and the checks already run are saved as they change (`retestDrafts`, one per finding) and removed when the retest is recorded. The draft also remembers which evidence it collected, so opening the panel again still compares with the output from before the fix. Starting over can be undone.
6. **A recorded retest can be corrected.** The last retest's outcome and note can be changed. The record keeps its date and what it said before, and the finding's history gains an entry. The new status is mapped from the status before the retest, unless the tester has set another status since; that one stays.
7. **A small line diff in the domain.** Longest common subsequence over lines, capped at a million table cells; past that both outputs are shown in full. Lines that change on every run (request ids, the `Date` format, days until a certificate expires) are dimmed and labelled, never hidden, because a pattern can also match a line that changed for a reason.
8. **The note can be drafted, not decided.** The local model writes two to four cited sentences from the evidence before and after, under the guard of ADR 0019. Sensitive evidence is not sent. A flagged sentence blocks the draft until the tester removes it or marks it checked, and the text is added to the note, not put in place of what the tester wrote.
9. **One function for the report.** `retestResults(findings, retests)` returns each finding's latest retest. The report model (ADR 0021) looks up its evidence, so numbers, masking and what stays out follow the same rules as in the rest of the report.
10. **Evidence is named by its number.** The panel and the drafted note use the number the evidence has in the investigation, which is the one the report prints.

## Consequences

- Evidence saved before this change cannot run again; the check has to be run once more from Tools and attached.
- Evidence keeps a check's report as text in the interface language. After the language is changed, the first comparison marks most lines as changed.
- A program run reads the investigation's own copy of a file, so its output changes only when the program or its rules did. A corrected file is a new file and new evidence.
- Closing the panel cancels a network check that is still running. That check is then listed as not run; results of the others are kept.
- Correcting "not fixed" to "fixed" does not move the finding's last-seen date back.
- The outcome can be "fixed" with no new evidence, for example after every check was refused. The record and the report then show that there is none.

## What was rejected

- **Setting the status from the checks.** An absent header or a closed port has causes other than a fix.
- **Repeating profile and form runs from today's values.** The values the original run used are not kept, so the comparison would be between two different commands.
- **A diff dependency.** The panel needs one algorithm over lines, and the cap and the volatile lines would have to be added around it.

## What requires another ADR

- Retesting on a schedule or without the tester present.
- An outcome chosen by code or by a model.
- Replaying profile or form runs, which needs their inputs stored with the run.
