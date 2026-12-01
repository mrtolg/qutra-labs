import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  Brain,
  Check,
  Cloud,
  Cpu,
  Database as DataIcon,
  Download,
  KeyRound,
  Pencil,
  Plus,
  RotateCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { MAX_MEMORY_LENGTH, latestConversation, type AssistantMemory } from "@/domain/conversations";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CloudConnections } from "@/features/settings/CloudConnections";
import { getDb, useCollection, usePreferences } from "@/lib/db/database";
import { archiveAllConversations, setConversationModel } from "@/lib/db/conversations";
import { addMemory, clearMemories, deleteMemory, editMemory } from "@/lib/db/assistant";
import { useT } from "@/lib/i18n";
import type { MessageKey } from "@/lib/i18n/en";
import { useUi } from "@/state/ui";
import { AssistantMark } from "./AssistantParts";
import { chatsAsJson, chatsAsMarkdown, download } from "./exportChats";
import {
  choiceOf,
  defaultModel,
  resolveModel,
  sameModel,
  setDefaultModel,
  type ResolvedModel,
} from "./assistantModel";
import { useAssistantUi, type AssistantSettingsSection } from "./assistantUi";
import { cloudBlocker, modelLabel } from "./ModelChip";
import { personalBlock } from "./personal";
import { startConversation } from "./startConversation";
import { useModelOptions } from "./useModelOptions";
import "./settings.css";

/* Qutra's own settings, opened from the Qutra page:
   personalization, memory, the model, the cloud keys and the data controls.
   A sheet over the conversation from the right, with its sections down its
   left edge. Cloud keys are the same cards as in Settings: a key goes to
   Rust and only "saved, ends in …" comes back. */

const SECTIONS: { id: AssistantSettingsSection; labelKey: MessageKey; icon: typeof Brain }[] = [
  { id: "personal", labelKey: "assistant.settings.personal", icon: Sparkles },
  { id: "memory", labelKey: "assistant.settings.memory", icon: Brain },
  { id: "model", labelKey: "assistant.settings.model", icon: Cpu },
  { id: "keys", labelKey: "assistant.settings.keys", icon: KeyRound },
  { id: "data", labelKey: "assistant.settings.data", icon: DataIcon },
];

export default function AssistantSettings() {
  const { t } = useT();
  const section = useAssistantUi((state) => state.settings);
  const openSection = useAssistantUi((state) => state.openSettings);
  const close = useAssistantUi((state) => state.closeSettings);
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    opener.current = document.activeElement;
    if (!dialog.open) dialog.showModal();
    const onCancel = (e: Event) => {
      e.preventDefault();
      close();
    };
    const onClick = (e: MouseEvent) => {
      if (e.target === dialog) close();
    };
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("click", onClick);
    return () => {
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("click", onClick);
      if (dialog.open) dialog.close();
      const back = opener.current;
      if (back instanceof HTMLElement && document.contains(back)) back.focus();
    };
  }, [close]);

  return (
    <dialog ref={ref} className="jvs" aria-labelledby="jvs-title" data-testid="assistant-settings">
      <div className="jvs__in">
        <header className="jvs__h">
          <AssistantMark size={18} />
          <h2 id="jvs-title" className="jvs__title">
            {t("assistant.settings.title")}
          </h2>
          <button
            type="button"
            className="btn btn--icon btn--sm jvs__close"
            aria-label={t("action.close")}
            onClick={close}
          >
            <X size={15} aria-hidden />
          </button>
        </header>
        <div className="jvs__body">
          <nav className="jvs__nav" aria-label={t("assistant.settings.sections")}>
            {SECTIONS.map(({ id, labelKey, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className="jvs__tab"
                aria-current={section === id ? "page" : undefined}
                onClick={() => openSection(id)}
              >
                <Icon size={15} aria-hidden />
                {t(labelKey)}
              </button>
            ))}
          </nav>
          <div className="jvs__pane" key={section ?? "none"}>
            {section === "personal" && <PersonalSection />}
            {section === "memory" && <MemorySection />}
            {section === "model" && <ModelSection />}
            {section === "keys" && <KeysSection />}
            {section === "data" && <DataSection />}
          </div>
        </div>
      </div>
    </dialog>
  );
}

function Pane({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <section className="jvs-sec" aria-labelledby="jvs-sec-title">
      <h3 id="jvs-sec-title" className="jvs-sec__t">
        {title}
      </h3>
      <p className="jvs-sec__lead">{lead}</p>
      {children}
    </section>
  );
}

/* ---------- Personalization ---------- */

const STYLES = ["balanced", "concise", "detailed"] as const;

function PersonalSection() {
  const { t } = useT();
  const prefs = usePreferences();
  const memories = useCollection("jarvisMemories");
  const toast = useUi((s) => s.toast);
  const [about, setAbout] = useState(prefs.jarvisAboutYou);
  const [instructions, setInstructions] = useState(prefs.jarvisInstructions);
  const dirty = about !== prefs.jarvisAboutYou || instructions !== prefs.jarvisInstructions;
  const preview = personalBlock(t, prefs, memories);

  return (
    <Pane title={t("assistant.settings.personal")} lead={t("assistant.personal.lead")}>
      <div className="jvs-field">
        <label htmlFor="jvs-about" className="jvs-field__l">
          {t("assistant.personal.about")}
        </label>
        <textarea
          id="jvs-about"
          className="textarea jvs-text"
          rows={4}
          maxLength={1500}
          value={about}
          placeholder={t("assistant.personal.aboutPlaceholder")}
          onChange={(e) => setAbout(e.target.value)}
        />
      </div>
      <div className="jvs-field">
        <label htmlFor="jvs-instructions" className="jvs-field__l">
          {t("assistant.personal.instructions")}
        </label>
        <textarea
          id="jvs-instructions"
          className="textarea jvs-text"
          rows={4}
          maxLength={1500}
          value={instructions}
          placeholder={t("assistant.personal.instructionsPlaceholder")}
          onChange={(e) => setInstructions(e.target.value)}
        />
      </div>
      <div className="jvs-actions">
        <button
          type="button"
          className="btn btn--primary btn--sm"
          disabled={!dirty}
          onClick={() => {
            getDb().prefs.set({ jarvisAboutYou: about.trim(), jarvisInstructions: instructions.trim() });
            setAbout(about.trim());
            setInstructions(instructions.trim());
            toast({ kind: "success", messageKey: "assistant.personal.saved" });
          }}
        >
          {t("action.save")}
        </button>
        {dirty && (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => {
              setAbout(prefs.jarvisAboutYou);
              setInstructions(prefs.jarvisInstructions);
            }}
          >
            {t("action.cancel")}
          </button>
        )}
      </div>

      <fieldset className="jvs-style">
        <legend className="jvs-field__l">{t("assistant.personal.style")}</legend>
        <div className="jvs-style__opts">
          {STYLES.map((style) => (
            <label key={style} className="jvs-style__opt">
              <input
                type="radio"
                name="jvs-style"
                checked={prefs.jarvisResponseStyle === style}
                onChange={() => getDb().prefs.set({ jarvisResponseStyle: style })}
              />
              <span className="jvs-style__name">{t(`assistant.personal.style.${style}`)}</span>
              <span className="jvs-style__hint">{t(`assistant.personal.style.${style}Hint`)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <details className="jvs-preview">
        <summary>{t("assistant.personal.preview")}</summary>
        {preview ? (
          <pre className="jvs-preview__text">{preview}</pre>
        ) : (
          <p className="jvs-muted">{t("assistant.personal.previewEmpty")}</p>
        )}
        <p className="jvs-muted">{t("assistant.personal.previewNote")}</p>
      </details>
    </Pane>
  );
}

/* ---------- Memory ---------- */

function MemorySection() {
  const { t, locale } = useT();
  const prefs = usePreferences();
  const memories = useCollection("jarvisMemories");
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "one"; memory: AssistantMemory } | { kind: "all" } | null>(null);
  const db = getDb();
  const sorted = [...memories].sort((a, b) => b.createdAt - a.createdAt);
  const date = (at: number) => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(at);
  const fail = (what: string) => (caught: unknown) => console.error(what, caught);

  const add = () => {
    const text = draft.trim();
    if (!text) return;
    addMemory(db, text).then(() => setDraft(""), fail("memory not added"));
  };

  return (
    <Pane title={t("assistant.settings.memory")} lead={t("assistant.memory.lead")}>
      <label className="jvs-switch">
        <input
          type="checkbox"
          role="switch"
          checked={prefs.jarvisMemoryEnabled}
          onChange={(e) => db.prefs.set({ jarvisMemoryEnabled: e.target.checked })}
        />
        <span className="jvs-switch__track" aria-hidden />
        {t("assistant.memory.use")}
        <span className="jvs-muted">
          {prefs.jarvisMemoryEnabled ? t("assistant.memory.onHint") : t("assistant.memory.offHint")}
        </span>
      </label>

      <form
        className="jvs-add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <label htmlFor="jvs-memory-new" className="sr-only">
          {t("assistant.memory.newLabel")}
        </label>
        <input
          id="jvs-memory-new"
          className="input"
          value={draft}
          maxLength={MAX_MEMORY_LENGTH}
          placeholder={t("assistant.memory.newPlaceholder")}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="btn btn--primary btn--sm" disabled={!draft.trim()}>
          <Plus size={13} aria-hidden /> {t("assistant.memory.add")}
        </button>
      </form>

      {sorted.length === 0 ? (
        <div className="jvs-empty">
          <Brain size={18} aria-hidden />
          <p>{t("assistant.memory.empty")}</p>
        </div>
      ) : (
        <>
          <ul className={prefs.jarvisMemoryEnabled ? "jvs-mems" : "jvs-mems is-off"} aria-label={t("assistant.memory.list")}>
            {sorted.map((m) => (
              <li key={m.id} className="jvs-mem">
                {editing === m.id ? (
                  <MemoryEditor
                    memory={m}
                    onDone={(text) => {
                      setEditing(null);
                      if (text !== null) editMemory(db, m.id, text).catch(fail("memory not edited"));
                    }}
                  />
                ) : (
                  <>
                    <p className="jvs-mem__text">{m.text}</p>
                    <div className="jvs-mem__foot">
                      <span className="jvs-mem__date">{date(m.updatedAt)}</span>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        aria-label={t("assistant.memory.editOne", { text: m.text })}
                        onClick={() => setEditing(m.id)}
                      >
                        <Pencil size={12} aria-hidden /> {t("assistant.memory.edit")}
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        aria-label={t("assistant.memory.deleteOne", { text: m.text })}
                        onClick={() => setConfirm({ kind: "one", memory: m })}
                      >
                        <Trash2 size={12} aria-hidden /> {t("assistant.memory.delete")}
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
          <div className="jvs-actions">
            <span className="jvs-muted">{t("assistant.memory.count", { count: sorted.length })}</span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setConfirm({ kind: "all" })}>
              <Trash2 size={12} aria-hidden /> {t("assistant.memory.clear")}
            </button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirm !== null}
        danger
        title={confirm?.kind === "all" ? t("assistant.memory.clearTitle") : t("assistant.memory.deleteTitle")}
        body={confirm?.kind === "one" ? confirm.memory.text : t("assistant.memory.clearBody", { count: sorted.length })}
        confirmLabel={confirm?.kind === "all" ? t("assistant.memory.clear") : t("assistant.memory.delete")}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          const target = confirm;
          setConfirm(null);
          if (target?.kind === "one") deleteMemory(db, target.memory.id).catch(fail("memory not deleted"));
          else if (target?.kind === "all") clearMemories(db).catch(fail("memory not cleared"));
        }}
      />
    </Pane>
  );
}

function MemoryEditor({ memory, onDone }: { memory: AssistantMemory; onDone: (text: string | null) => void }) {
  const { t } = useT();
  const [text, setText] = useState(memory.text);
  return (
    <form
      className="jvs-mem__edit"
      onSubmit={(e) => {
        e.preventDefault();
        onDone(text.trim() ? text : null);
      }}
    >
      <label htmlFor={`jvs-mem-${memory.id}`} className="sr-only">
        {t("assistant.memory.editLabel")}
      </label>
      <textarea
        id={`jvs-mem-${memory.id}`}
        className="textarea jvs-text"
        rows={2}
        maxLength={MAX_MEMORY_LENGTH}
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onDone(null);
          }
        }}
      />
      <div className="jvs-actions">
        <button type="submit" className="btn btn--primary btn--sm" disabled={!text.trim()}>
          <Check size={12} aria-hidden /> {t("action.save")}
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => onDone(null)}>
          {t("action.cancel")}
        </button>
      </div>
    </form>
  );
}

/* ---------- Model ---------- */

function ModelSection() {
  const { t } = useT();
  const prefs = usePreferences();
  const openSection = useAssistantUi((state) => state.openSettings);
  const conversations = useCollection("conversations");
  const shown = latestConversation(conversations);
  const { local, cloud, cloudAvailable, retry } = useModelOptions(true);
  const current = defaultModel(prefs);
  const own = shown?.model ? resolveModel(shown.model, prefs) : null;

  const pick = (candidate: Pick<ResolvedModel, "provider" | "preset" | "model">) => {
    const choice = choiceOf(candidate);
    if (choice) setDefaultModel(getDb(), choice);
  };

  const localNames =
    local.kind === "ready"
      ? Array.from(
          new Set([
            ...local.models.map((m) => m.name),
            ...(current.provider === "local" ? [current.model] : []),
          ]),
        )
      : [];

  const row = (
    key: string,
    candidate: Pick<ResolvedModel, "provider" | "preset" | "model">,
    label: string,
    note: string | null,
    fix?: ReactNode,
  ) => {
    const checked = sameModel(candidate, current);
    return (
      <div key={key} className={note && !checked ? "jvs-model is-blocked" : "jvs-model"}>
        <label className="jvs-model__l">
          <input
            type="radio"
            name="jvs-default-model"
            checked={checked}
            disabled={(Boolean(note) && !checked) || !choiceOf(candidate)}
            onChange={() => pick(candidate)}
          />
          <span className="jvs-model__t">{label}</span>
          {checked && <span className="jvs-model__badge">{t("assistant.model.default")}</span>}
          {note && <span className="jvs-model__note">{note}</span>}
        </label>
        {fix}
      </div>
    );
  };

  return (
    <Pane title={t("assistant.settings.model")} lead={t("assistant.modelSettings.lead")}>
      {own && shown && (
        <div className="jvs-callout">
          <span>{t("assistant.modelSettings.ownChoice", { name: modelLabel(t, own) })}</span>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() =>
              void setConversationModel(getDb(), shown.id, null).catch((caught: unknown) =>
                console.error("model choice not cleared", caught),
              )
            }
          >
            {t("assistant.model.useDefault")}
          </button>
        </div>
      )}

      <div className="jvs-group" role="radiogroup" aria-labelledby="jvs-local-t">
        <h4 id="jvs-local-t" className="jvs-group__t">
          <Cpu size={13} aria-hidden /> {t("assistant.model.local")}
        </h4>
        {local.kind === "loading" && <p className="jvs-muted">{t("assistant.model.loading")}</p>}
        {local.kind === "off" && <p className="jvs-muted">{t("assistant.model.localOff")}</p>}
        {local.kind === "unreachable" && (
          <p className="jvs-muted jvs-warn">
            {t("assistant.model.localUnreachable")}{" "}
            <button type="button" className="asst-linkbtn" onClick={retry}>
              <RotateCw size={11} aria-hidden /> {t("assistant.model.retry")}
            </button>
          </p>
        )}
        {local.kind === "ready" && localNames.length === 0 && (
          <p className="jvs-muted">{t("assistant.model.localNone")}</p>
        )}
        {localNames.map((name) =>
          row(
            `local:${name}`,
            { provider: "local", model: name },
            name,
            local.kind === "ready" && !local.models.some((m) => m.name === name)
              ? t("assistant.model.notInstalled")
              : null,
          ),
        )}
      </div>

      <div className="jvs-group" role="radiogroup" aria-labelledby="jvs-cloud-t">
        <h4 id="jvs-cloud-t" className="jvs-group__t">
          <Cloud size={13} aria-hidden /> {t("assistant.model.cloud")}
        </h4>
        {!cloudAvailable && <p className="jvs-muted">{t("assistant.model.cloudDesktopOnly")}</p>}
        {cloud.map((c) => {
          const candidate = {
            provider: c.target.provider,
            ...(c.target.provider === "openai_compat" ? { preset: c.target.preset } : {}),
            model: c.model,
          } as const;
          const blocker = cloudBlocker(t, c);
          return row(
            c.target.provider === "anthropic" ? "anthropic" : `compat:${c.target.preset}`,
            candidate,
            modelLabel(t, candidate),
            blocker,
            blocker ? (
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => openSection("keys")}>
                <KeyRound size={12} aria-hidden /> {t("assistant.modelSettings.toKeys")}
              </button>
            ) : undefined,
          );
        })}
        {cloudAvailable && <p className="jvs-muted">{t("assistant.modelSettings.cloudNote")}</p>}
      </div>
    </Pane>
  );
}

/* ---------- Cloud keys ---------- */

function KeysSection() {
  const { t } = useT();
  return (
    <Pane title={t("assistant.settings.keys")} lead={t("assistant.keys.lead")}>
      <div className="jvs-keys">
        <CloudConnections />
      </div>
    </Pane>
  );
}

/* ---------- Data controls ---------- */

function DataSection() {
  const { t, locale } = useT();
  const conversations = useCollection("conversations");
  const folders = useCollection("conversationFolders");
  const memories = useCollection("jarvisMemories");
  const toast = useUi((s) => s.toast);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const open = conversations.filter((c) => c.archivedAt === undefined);
  const stamp = new Date().toISOString().slice(0, 10);

  const stats: { labelKey: MessageKey; value: number }[] = [
    { labelKey: "assistant.data.statConversations", value: conversations.length },
    { labelKey: "assistant.data.statArchived", value: conversations.length - open.length },
    { labelKey: "assistant.data.statFolders", value: folders.length },
    { labelKey: "assistant.data.statMemories", value: memories.length },
  ];

  return (
    <Pane title={t("assistant.settings.data")} lead={t("assistant.data.lead")}>
      <dl className="jvs-stats">
        {stats.map((s) => (
          <div key={s.labelKey} className="jvs-stat">
            <dt>{t(s.labelKey)}</dt>
            <dd>{s.value}</dd>
          </div>
        ))}
      </dl>

      <div className="jvs-data">
        <div className="jvs-data__row">
          <div>
            <h4 className="jvs-data__t">{t("assistant.data.export")}</h4>
            <p className="jvs-muted">{t("assistant.data.exportHint")}</p>
          </div>
          <div className="jvs-data__acts">
            <button
              type="button"
              className="btn btn--sm"
              disabled={conversations.length === 0}
              onClick={() => {
                const file = `${t("assistant.data.fileName")}-${stamp}.md`;
                download(
                  file,
                  chatsAsMarkdown(t, locale, conversations, folders, Date.now()),
                  "text/markdown;charset=utf-8",
                );
                toast({ kind: "success", messageKey: "assistant.data.exported", params: { file } });
              }}
            >
              <Download size={13} aria-hidden /> {t("assistant.data.exportMarkdown")}
            </button>
            <button
              type="button"
              className="btn btn--sm"
              disabled={conversations.length === 0}
              onClick={() => {
                const file = `${t("assistant.data.fileName")}-${stamp}.json`;
                download(file, chatsAsJson(conversations, folders, Date.now()), "application/json");
                toast({ kind: "success", messageKey: "assistant.data.exported", params: { file } });
              }}
            >
              <Download size={13} aria-hidden /> {t("assistant.data.exportJson")}
            </button>
          </div>
        </div>
        <div className="jvs-data__row">
          <div>
            <h4 className="jvs-data__t">{t("assistant.data.archiveAll")}</h4>
            <p className="jvs-muted">{t("assistant.data.archiveAllHint")}</p>
          </div>
          <div className="jvs-data__acts">
            <button
              type="button"
              className="btn btn--sm"
              disabled={open.length === 0}
              onClick={() => setConfirmArchive(true)}
            >
              <Archive size={13} aria-hidden /> {t("assistant.data.archiveAllButton", { count: open.length })}
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmArchive}
        title={t("assistant.data.archiveAllTitle", { count: open.length })}
        body={t("assistant.data.archiveAllBody")}
        confirmLabel={t("assistant.data.archiveAll")}
        onClose={() => setConfirmArchive(false)}
        onConfirm={() => {
          setConfirmArchive(false);
          archiveAllConversations(getDb()).then(
            (count) => {
              toast({ kind: "success", messageKey: "assistant.data.archivedAll", params: { count } });
              // The chat starts afresh instead of showing an archived one.
              return startConversation(getDb());
            },
            (caught: unknown) => console.error("conversations not archived", caught),
          );
        }}
      />
    </Pane>
  );
}
