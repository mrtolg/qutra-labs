# ADR 0021 — One report model, and a Word document from it

**Status:** accepted · 2026-12-21

## Context

The report was a Markdown string put together directly from the records. A client expects a document: a cover, the scope that was agreed, a summary for the people who decide, the findings, and an appendix that proves them. Writing a second format beside the first would let the two disagree about what a client sees, and the parts that matter most here are what is left out and what is masked.

## Decision

1. **A model first.** `src/domain/report/model.ts` builds a `ReportModel` (cover, scope, summary, findings, retests, appendix) from the records. Selection and masking happen there and nowhere else. The Markdown file, the preview and the Word document are rendered from that model, so a change to what the report says reaches all three.
2. **What stays out is said first.** Findings without evidence and dismissed findings are left out. The view says how many are in, how many are not and why, with a link to each; exporting while findings are left out asks for a yes. It also says how much evidence goes in and what masking changed.
3. **Evidence keeps its number.** A piece of evidence has one number in its investigation. The report prints that number (E1, E2 …) under every finding it supports and lists the evidence once, with its full SHA-256. When numbers are missing because some evidence is not in the report, the appendix says so. The number is the evidence's position in the investigation (`lab/evidenceNumbers.ts`). Deleting evidence first stores the numbers in use and the highest one given, so the others keep theirs and none is given twice. A citation in a finding's text, `[E3]`, names the same number; in Word it links to the appendix entry.
4. **WordprocessingML by hand.** `docx.ts` and `wordml.ts` write the few elements the report uses, and `lib/zipStore.ts` packs them uncompressed with CRC-32. Text from tools is cleaned of characters XML 1.0 forbids and then escaped. There is one built-in style (Cambria, Segoe UI headings, one accent, severity as a word and a bar) and no template engine.
5. **The page never names a path.** `engagement_folder_write_document` takes the document as a raw request body, with the investigation and a percent-encoded file name in headers. Rust writes it into that investigation's folder under the rules the other files follow, accepts only `.docx`, and refuses more than 20 MiB. The browser build downloads the file instead.
6. **The summary is the tester's.** It is saved with the investigation and opens both files. Qutra can draft it on the local model under ADR 0019: the entries are the report's findings as the report words them, already masked; every sentence cites the findings it rests on; the guard holds back a sentence until it is edited, removed or marked as checked. The draft is stored with the investigation until it is used or discarded, is checked against the findings as they are now, and joins the text already there instead of replacing it.
7. **A record of each file.** `reports` gains the format `docx` and holds the SHA-256 of the bytes written. The existing format value `markdown` is unchanged. The record is kept only after the file is out.

## Consequences

- The Markdown file changes shape: evidence text moves from the findings to the appendix, and scope, CVSS, CWE, CVE and references appear.
- An escape character in tool output becomes U+FFFD, so a colour code shows as `�[31m`. The SHA-256 is of the original text, not of what the document prints.
- Evidence text is cut at 4,000 characters in the report. The cut is said under the block.
- The guard checks that a sentence's facts are in the findings it cites. It does not judge emphasis: a summary can still put the wrong finding first.
- The retest section shows each finding's latest retest (ADR 0020). Evidence it cites is in the appendix even when it was since taken off the finding; evidence deleted since is not mentioned.
- PDF is not offered; Word saves it.

## What was rejected

- **A DOCX library.** The parts used here are a few hundred lines with tests; a library adds a dependency to audit and its own template language.
- **Converting the Markdown to Word.** The structure would have to be recovered from text that was just built from structure.
- **Base64 in a JSON command.** It adds a third to every document and turns megabytes into a string on both sides.
- **A template the user can upload.** It would bring untrusted documents into the export path.

## What requires another ADR

- Drafting the summary with a cloud model.
- Reading a Word file, or a template the user supplies.
- Writing any other binary type into an investigation's folder.
