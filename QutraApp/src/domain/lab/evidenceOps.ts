/* ============================================================
   Evidence operations (pure).

   Evidence is a first-class record, distinct from a Finding: a run's
   output slice, an artifact file, a screenshot reference or free text that
   substantiates a Finding. These helpers build Evidence records without
   touching storage, so they are unit-testable and reused by the Lab UI. The
   links between the two are in evidenceLinks.ts.

   Large binary payloads are never inlined here — file/screenshot evidence
   carries a path/reference, and captured text is bounded by the caller.
   ============================================================ */

import type { Evidence } from "@/domain/findings";
import { EvidenceSchema } from "@/domain/findings";
import { sha256Hex } from "@/lib/hash";
import { createId } from "@/lib/id";

async function contentDigest(content: string): Promise<string> {
  return content ? sha256Hex(content) : "";
}

/** Bytes of run output copied into a text-evidence record. Beyond this we
    keep a reference rather than inlining the whole stream. */
export const EVIDENCE_TEXT_LIMIT = 32 * 1024;

/** Text cut to the limit, and marked where it was cut. */
export function withinLimit(text: string): string {
  return text.length > EVIDENCE_TEXT_LIMIT
    ? `${text.slice(0, EVIDENCE_TEXT_LIMIT)}\n…[truncated]`
    : text;
}

export interface RunEvidenceInput {
  runId: string;
  engagementId?: string;
  findingId?: string;
  targetId?: string;
  /** stdout / stderr slice the user selected (or the tail). */
  content: string;
  stream?: "stdout" | "stderr";
  /** `content` is only the end of the output: its beginning is gone. */
  tailOnly?: boolean;
  commandPreview?: string;
  now: number;
}

/** Build a text Evidence record from a selected slice of run output. */
export async function evidenceFromRunOutput(
  input: RunEvidenceInput,
): Promise<Evidence> {
  const streamLabel = input.stream ? ` (${input.stream})` : "";
  const content = input.tailOnly
    ? `[truncated]…\n${input.content.slice(-EVIDENCE_TEXT_LIMIT)}`
    : withinLimit(input.content);
  return EvidenceSchema.parse({
    id: createId("ev"),
    findingId: input.findingId,
    engagementId: input.engagementId,
    runId: input.runId,
    targetId: input.targetId,
    kind: "output",
    title:
      input.commandPreview?.slice(0, 120) ||
      `Run output ${input.runId}${streamLabel}`,
    content,
    path: "",
    sha256: await contentDigest(content),
    capturedAt: input.now,
    source: `run:${input.runId}${streamLabel}`,
    sensitivity: "normal",
    includeInReport: true,
    demo: false,
    createdAt: input.now,
  });
}

export interface ArtifactEvidenceInput {
  runId: string;
  engagementId?: string;
  findingId?: string;
  targetId?: string;
  path: string;
  kind: "stdout" | "stderr" | "file";
  sizeBytes: number;
  sha256?: string;
  now: number;
}

/** Build a file/artifact Evidence record that references a path, not content. */
export function evidenceFromArtifact(input: ArtifactEvidenceInput): Evidence {
  const name = input.path.split(/[\\/]/).pop() || input.path;
  return EvidenceSchema.parse({
    id: createId("ev"),
    findingId: input.findingId,
    engagementId: input.engagementId,
    runId: input.runId,
    targetId: input.targetId,
    kind: input.kind === "file" ? "file" : "artifact",
    title: `${name} · run ${input.runId}`,
    content: "",
    path: input.path,
    sha256: input.sha256 ?? "",
    capturedAt: input.now,
    source: `run:${input.runId}`,
    sensitivity: "normal",
    includeInReport: true,
    demo: false,
    createdAt: input.now,
  });
}

export interface TextEvidenceInput {
  engagementId?: string;
  findingId?: string;
  targetId?: string;
  title?: string;
  content: string;
  now: number;
}

/** Build evidence entered by a person without inventing a native run link. */
export async function evidenceFromText(
  input: TextEvidenceInput,
): Promise<Evidence> {
  const content = withinLimit(input.content);
  return EvidenceSchema.parse({
    id: createId("ev"),
    findingId: input.findingId,
    engagementId: input.engagementId,
    targetId: input.targetId,
    kind: "text",
    title: input.title?.trim() || content.split(/\r?\n/, 1)[0].slice(0, 120),
    content,
    path: "",
    sha256: await contentDigest(content),
    capturedAt: input.now,
    source: "manual",
    sensitivity: "normal",
    includeInReport: true,
    demo: false,
    createdAt: input.now,
  });
}
