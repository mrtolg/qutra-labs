import { mkdirSync } from "node:fs";
import path from "node:path";
import { test, type Page } from "@playwright/test";
import { waitForAppReady } from "./helpers";
import { seedLivedIn } from "./seedLivedIn";

/* Regenerates the pictures in docs/screenshots at the repository root. Skipped
   unless README_SHOTS is set:
     $env:README_SHOTS='1'; npx playwright test e2e/readme-shots.spec.ts
   The app is seeded with the lived-in demo data, switched to English, and the
   Turkish sample titles are replaced with English ones for these pictures. */

const OUT = path.resolve("..", "docs", "screenshots");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const TITLES: Record<string, string> = {
  "Kurumsal portal — giriş testi": "Customer portal login review",
  "Şüpheli fatura.pdf.exe": "Suspicious invoice.pdf.exe",
  "Ofis ağı trafik kaydı": "Office network capture",
  "Muhasebe dizüstü disk imajı": "Finance laptop disk image",
  "DMZ sunucuları": "DMZ servers",
  "Eski kampanya alan adları": "Old campaign domains",
  "Yönetim paneli kimlik doğrulamasız açık": "Admin panel exposed without authentication",
  "Süresi dolmuş TLS sertifikası": "Expired TLS certificate",
  "Dizin listeleme açık": "Directory listing enabled",
  "Paketlenmiş yürütülebilir dosya": "Packed executable",
  "Silinmiş tarayıcı geçmişi": "Deleted browser history",
  "USB bağlantı izleri": "USB connection traces",
};

/** English interface and English sample titles, on top of the lived-in seed. */
function englishDemo(page: Page) {
  return page.addInitScript(
    ({ titles }) => {
      const K = "contextos.v1.";
      const read = (name: string): Record<string, unknown>[] => {
        try {
          return JSON.parse(localStorage.getItem(K + name) ?? "[]");
        } catch {
          return [];
        }
      };
      const prefs = JSON.parse(localStorage.getItem(K + "preferences") ?? "{}");
      localStorage.setItem(K + "preferences", JSON.stringify({ ...prefs, locale: "en" }));
      for (const name of ["engagements", "findings"]) {
        const rows = read(name).map((row) => ({
          ...row,
          title: titles[String(row.title)] ?? row.title,
        }));
        localStorage.setItem(K + name, JSON.stringify(rows));
      }
      const workspaces = read("workspaces");
      localStorage.setItem(K + "workspaces", JSON.stringify(workspaces));
    },
    { titles: TITLES },
  );
}

/** Registered programs and one finished scan, through the development-only supervisor seam. */
function seedTools(page: Page) {
  const at = Date.now() - 40 * 60_000;
  const tool = (id: string, displayName: string, file: string, version: string, category: string) => ({
    id,
    displayName,
    runner: "executable",
    canonicalPath: `C:\\Tools\\${file}`,
    sha256: "f51fab8041e5023d7290b540a2106f051ef0bd2bc3443c9daf318628b560fa29",
    sizeBytes: 3_145_728,
    version,
    publisher: "",
    signatureState: "valid",
    category,
    riskTier: "low",
    docUrl: "",
    tags: [],
    workingDir: "C:\\Tools",
    enabled: true,
    changedSinceVerify: false,
    createdAt: at,
    updatedAt: at,
    lastVerifiedAt: at,
  });
  const run = {
    id: "run-portal-1",
    requestId: "req-portal-1",
    profileId: "nmap",
    installationId: "tool-nmap",
    engagementId: "e-web",
    scopeId: "sc-web",
    scopeRevision: 1,
    target: "portal.example.com",
    state: "succeeded",
    argv: ["-sV", "portal.example.com"],
    commandPreview: "nmap -sV portal.example.com",
    startedAt: at,
    endedAt: at + 42_000,
    exitCode: 0,
    terminationReason: "",
    workingDir: "C:\\Tools",
    artifactDir: "",
    stdoutTail: "443/tcp open https nginx 1.24.0",
    stderrTail: "",
    bytesOut: 1_024,
    bytesErr: 0,
    truncated: false,
    blockedReason: "",
    artifacts: [],
    kind: "external",
    trigger: { by: "user" },
    outputs: [],
    observations: [],
    createdAt: at,
    updatedAt: at + 42_000,
  };
  const installations = [
    tool("tool-nmap", "Nmap", "nmap.exe", "7.99", "network"),
    tool("tool-tshark", "TShark", "tshark.exe", "4.6.1", "network"),
    tool("tool-yara", "YARA", "yara64.exe", "4.5.5", "dfir"),
  ];
  return page.addInitScript(
    ({ installations, run }) => {
      (window as unknown as Record<string, unknown>).__QUTRA_E2E_TOOLS__ = {
        installations,
        runs: [run],
        files: [],
        output: () => "",
      };
    },
    { installations, run },
  );
}

/** A few conversations, the first one open. */
function seedConversations(page: Page) {
  const now = Date.now();
  const message = (id: string, role: string, content: string, at: number) => ({
    id,
    role,
    content,
    createdAt: at,
    requestId: `r-${id}`,
  });
  const conversation = (id: string, title: string, at: number, question: string, answer: string) => ({
    id,
    title,
    workspaceId: null,
    engagementId: null,
    origin: "chat",
    createdAt: at,
    updatedAt: at,
    lastOpenedAt: at - 1,
    eraseRevision: 0,
    messages: [message(`${id}-q`, "user", question, at - 60_000), message(`${id}-a`, "assistant", answer, at)],
  });
  const conversations = [
    {
      ...conversation(
        "c-tls",
        "Expired TLS certificate",
        now - 20 * 60_000,
        "How serious is an expired TLS certificate on the customer portal?",
        "An expired certificate does not expose data by itself, but browsers will warn visitors and some clients will refuse to connect. Rate it high if the portal is public, and note the expiry date and the issuer as evidence. I can add it to the findings of this investigation if you approve.",
      ),
      lastOpenedAt: now,
    },
    conversation("c-scan", "Reading an nmap scan", now - 3 * HOUR, "What does a filtered port mean in nmap?", "Filtered means a firewall or filter dropped the probe, so nmap cannot tell whether the port is open."),
    conversation("c-scope", "Scope for a home lab", now - DAY, "What should I write in the scope of a home lab?", "List only the addresses you own, one per line, and the date you confirmed you may test them."),
  ];
  return page.addInitScript(
    ({ conversations }) => {
      localStorage.setItem("contextos.v1.conversations", JSON.stringify(conversations));
      const prefs = JSON.parse(localStorage.getItem("contextos.v1.preferences") ?? "{}");
      localStorage.setItem(
        "contextos.v1.preferences",
        JSON.stringify({ ...prefs, localAssistantEnabled: true }),
      );
    },
    { conversations },
  );
}

async function settle(page: Page) {
  await waitForAppReady(page);
  await page.locator(".skeleton").first().waitFor({ state: "detached", timeout: 15_000 }).catch(() => undefined);
  const close = page.locator(".toast-region .toast .btn--icon");
  while ((await close.count()) > 0) await close.first().click();
  const greeting = page.getByTestId("assistant-greeting").getByRole("button");
  if ((await greeting.count()) > 0) await greeting.first().click();
  await page.waitForTimeout(500);
}

test.describe("README pictures", () => {
  test.skip(!process.env.README_SHOTS, "set README_SHOTS=1 to regenerate docs/screenshots");

  test("capture", async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedLivedIn(page);
    await englishDemo(page);
    await seedTools(page);
    await seedConversations(page);
    const shot = async (route: string, name: string) => {
      await page.goto(route);
      await settle(page);
      await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    };
    await shot("/#/lab?e=e-web&view=overview", "investigation-overview");
    await shot("/#/lab?e=e-host&view=scope", "scope-blocked");
    await shot("/#/lab?e=e-web&view=findings", "findings");
    await shot("/#/tools?view=registered&e=e-web", "toolbox");
    await shot("/#/jarvis", "assistant");
    await shot("/#/overview", "home");
  });
});
