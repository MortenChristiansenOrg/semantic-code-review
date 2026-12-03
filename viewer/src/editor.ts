// The open editors: the note composer and the reply being written, with the
// revisions each draft was written against.
import type { Attachment, ComposeDraft, DraftNote, DraftRestore, DraftSnapshot, NoteKind, NoteMode, ReplyDraft } from "../../scripts/src/shared/viewer-protocol";
import { autoSendFeedback, sendingDrafts } from "./agent";
import { uploadStatus } from "./attachments";
import { app, data } from "./context";
import { activeFileNodeId, artifactThreadById, fileBaseRevision, fileById, fileOf, parseInsightKey, parseLineId, stageOf } from "./lookups";
import { setPendingHighlight } from "./navigation";
import { render } from "./render";
import { persist, state } from "./state";
import { elementNodeId, noteAt, noteFileEntry, noteNodeId, threadStateKey, usableNotes } from "./threads";
import type { Note, NoteTarget, ViewerStage } from "./types";

/** A draft: a saved note or the open composer. */
export type Draft = Note | ComposeDraft;

export const draftSnapshots = new WeakMap<Draft, DraftSnapshot>();

export function noteStage(note: NoteTarget | null): ViewerStage | null | undefined {
  if (!note) return null;
  if (note.kind === "stage") return stageOf(note.id);
  if (note.kind === "node") return stageOf(note.stageId);
  if (note.kind === "file") return fileOf(note.id)?.stage;
  if (note.kind === "line") return stageOf(parseLineId(note.id)?.stageId);
  if (note.kind === "insight") return stageOf(parseInsightKey(note.id)?.stageId);
  return null;
}

export function rememberDraftSnapshot(note: Draft): void {
  const stage = noteStage(note);
  if (stage && !draftSnapshots.has(note)) {
    const entry = note.kind === "line" ? noteFileEntry(note.kind, note.id) : null;
    draftSnapshots.set(note, { base: entry ? fileBaseRevision(entry) : stage.baseRevision, head: stage.headRevision,
      ...(entry?.file.revision ? { fileRevision: entry.file.revision } : {}) });
  }
}

export let compose: ComposeDraft | null = null;              // inline note composer: {kind,id,stageId,editIndex,mode,body}
export let replyTo: string | null = null;              // artifact thread id currently being replied to
export let replyAttachments: Attachment[] = [];
export let replyDraft = "";             // unsent text of the open reply, kept across re-renders
export let replyEditId: string | null = null;          // id of the pending reply draft being edited (if any)
export let replyDirty = false;
/** Set once the open reply kept its text in the reply draft `replyEditId`. */
let replyRestore: DraftRestore | null = null;
/** Restores the editors saved with the review state. */
export function initEditor(): void {
  compose = state.editor?.compose || null;
  replyTo = state.editor?.replyTo || null;
  replyAttachments = state.editor?.replyAttachments || [];
  replyDraft = state.editor?.replyDraft || "";
  replyEditId = state.editor?.replyEditId || null;
  replyRestore = state.editor?.replyRestore || null;
}
export function setCompose(next: ComposeDraft | null): void { compose = next; }
/** Opens the reply editor of a thread, or closes it when `threadId` is null. */
export function setReply(threadId: string | null, draft = "", attachments: Attachment[] = [], editId: string | null = null): void {
  replyTo = threadId; replyDraft = draft; replyAttachments = attachments; replyEditId = editId; replyDirty = false; replyRestore = null;
}
export function closeReply(): void { setReply(null); }
/** Opens the reply editor on a saved reply draft. */
export function editReply(threadId: string, draft: ReplyDraft): void {
  // A running upload adds its file to the draft's own array, so the editor shares
  // it, and Cancel puts back what the draft held, as edits reach it at once.
  const shared = uploading(draft.attachments);
  setReply(threadId, draft.body, shared ? draft.attachments : structuredClone(draft.attachments || []), draft.id);
  if (shared) replyRestore = { body: draft.body, attachments: structuredClone(draft.attachments), ...(draft.unfinished ? { unfinished: true } : {}) };
}
/** The open reply kept its text in a reply draft it added, so saving it adds a reply. */
export const replyKeptNew = (): boolean => replyRestore?.created === true;

/** A new note with the composer's target. */
export function composedNote(draft: ComposeDraft, body: string, mode: NoteMode): DraftNote {
  const note: DraftNote = { kind: draft.kind, id: draft.id, body, mode, attachments: structuredClone(draft.attachments || []), createdAt: Date.now() };
  if (draft.stageId) note.stageId = draft.stageId;
  if (draft.nodeId) note.nodeId = draft.nodeId;
  const snapshot = draftSnapshots.get(draft);
  if (snapshot) draftSnapshots.set(note, snapshot); else rememberDraftSnapshot(note);
  return note;
}

const attachmentIds = (attachments: readonly Attachment[] | undefined): string => (attachments || []).map((file) => file.id).join("\n");
/** An upload into these attachments is still running; it adds its file to this array. */
const uploading = (attachments: Attachment[] | undefined): boolean => Boolean(attachments && uploadStatus.get(attachments)?.busy);
const hasContent = (body: string, attachments: Attachment[] | undefined): boolean => Boolean(body.trim() || attachments?.length || uploading(attachments));
/** True while the composer writes a new note, also once it kept its text in one. */
export const isNewComposer = (draft: ComposeDraft): boolean => draft.editIndex == null || draft.restore?.created === true;

// Keeps the composer's text in its note, adding an unfinished one for a new note.
function keepComposer(): boolean {
  if (!compose) return false;
  const mode: NoteMode = data.remote ? "personal" : compose.mode;
  const attachments = compose.attachments ||= [];
  if (compose.editIndex == null) {
    if (!hasContent(compose.body, attachments)) return false;
    // The note keeps its snapshot by identity, so it is changed rather than copied.
    const note = composedNote(compose, compose.body, mode);
    // An upload still running adds its file to the array it started with.
    note.attachments = attachments; note.unfinished = true;
    state.comments.push(note);
    compose.editIndex = state.comments.length - 1;
    compose.restore = { created: true };
    return true;
  }
  const note = noteAt(compose.editIndex);
  if (!note || note.exported || sendingDrafts.has(note)) return false;
  if ((note.body ?? "") === compose.body && (note.mode || "personal") === mode && attachmentIds(note.attachments) === attachmentIds(attachments) &&
    !uploading(attachments)) return false;
  compose.restore ??= { body: note.body ?? "", mode: note.mode || "personal", attachments: structuredClone(note.attachments || []),
    ...(note.unfinished ? { unfinished: true } : {}) };
  note.body = compose.body; note.mode = mode; note.attachments = attachments; note.unfinished = true;
  return true;
}

// Keeps the reply's text in its reply draft, adding an unfinished one for a new reply.
function keepReply(): boolean {
  if (!replyTo || !artifactThreadById(replyTo)) return false;
  if (!Array.isArray(state.replyDrafts)) state.replyDrafts = [];
  if (replyEditId == null) {
    if (!hasContent(replyDraft, replyAttachments)) return false;
    replyEditId = newReplyId();
    state.replyDrafts.push({ id: replyEditId, threadId: replyTo, body: replyDraft, attachments: replyAttachments, createdAt: Date.now(), unfinished: true });
    replyRestore = { created: true };
    return true;
  }
  const draft = state.replyDrafts.find((r) => r.id === replyEditId);
  if (!draft || sendingDrafts.has(draft.id)) return false;
  if (draft.body === replyDraft && attachmentIds(draft.attachments) === attachmentIds(replyAttachments) && !uploading(replyAttachments)) return false;
  replyRestore ??= { body: draft.body, attachments: structuredClone(draft.attachments || []), ...(draft.unfinished ? { unfinished: true } : {}) };
  draft.body = replyDraft; draft.attachments = replyAttachments; draft.unfinished = true;
  return true;
}

/** Keeps the text of the open editors in saved drafts, marked unfinished, so
 * leaving an editor or opening another never loses it. A kept draft shares the
 * editor's attachments while the editor stays open. Returns whether a draft
 * changed; the caller saves the state. */
export function keepEditorText(): boolean {
  const kept = keepComposer();
  return keepReply() || kept;
}

// Puts back attachments in their own array, where a running upload still adds its file.
function restoredAttachments(current: Attachment[] | undefined, previous: Attachment[]): Attachment[] {
  if (!current) return structuredClone(previous);
  current.splice(0, current.length, ...structuredClone(previous));
  return current;
}

/** Closes the note composer. A note it kept its text in gets back what it held
 * before, or is removed when the composer added it. */
export function cancelCompose(): void {
  const restore = compose?.restore, index = compose?.editIndex;
  const note = index == null ? undefined : noteAt(index);
  compose = null;
  if (!restore || index == null || !note || note.exported || sendingDrafts.has(note)) return;
  if (restore.created) { state.comments.splice(index, 1); return; }
  note.body = restore.body; note.attachments = restoredAttachments(note.attachments, restore.attachments); note.mode = restore.mode || "personal";
  if (restore.unfinished) note.unfinished = true; else delete note.unfinished;
}

/** Closes the reply editor. A reply draft it kept its text in gets back what it
 * held before, or is removed when the editor added it. */
export function cancelReply(): void {
  const restore = replyRestore, id = replyEditId;
  closeReply();
  const drafts = Array.isArray(state.replyDrafts) ? state.replyDrafts : [];
  const draft = drafts.find((r) => r.id === id);
  if (!restore || !draft || sendingDrafts.has(draft.id)) return;
  if (restore.created) { state.replyDrafts = drafts.filter((r) => r !== draft); return; }
  draft.body = restore.body; draft.attachments = restoredAttachments(draft.attachments, restore.attachments);
  if (restore.unfinished) draft.unfinished = true; else delete draft.unfinished;
}

const newReplyId = (): string => `rd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
/** Records text typed into the open reply. */
export function setReplyDraft(text: string): void { replyDraft = text; replyDirty = true; }

export function captureEditor(): void {
  state.editor = { compose, replyTo, replyDraft, replyEditId, replyAttachments: replyTo ? replyAttachments : [],
    ...(replyTo && replyRestore ? { replyRestore } : {}) };
  for (const note of [...usableNotes(), compose].filter((item) => item !== null)) {
    const snapshot = draftSnapshots.get(note);
    if (snapshot) note.snapshot = snapshot;
  }
}

// Continue an artifact thread with a reviewer reply (server-backed).
// Save (or update) a reviewer reply as a local draft. Drafts are revisable
// and only sent to the artifact when the reviewer prepares feedback.
export function saveReplyDraft(threadId: string, body: string): void {
  if (!artifactThreadById(threadId)) return;
  if (!Array.isArray(state.replyDrafts)) state.replyDrafts = [];
  let savedId = replyEditId;
  if (replyEditId != null) {
    const draft = state.replyDrafts.find((r) => r.id === replyEditId);
    if (draft) { draft.body = body; draft.attachments = structuredClone(replyAttachments); delete draft.unfinished; }
  } else {
    savedId = newReplyId();
    state.replyDrafts.push({
      id: savedId,
      threadId,
      body,
      attachments: structuredClone(replyAttachments),
      createdAt: Date.now(),
    });
  }
  replyTo = null;
  replyDraft = ""; replyAttachments = [];
  replyEditId = null;
  replyDirty = false;
  replyRestore = null;
  persist();
  render();
  autoSendFeedback({ reply: savedId });
}

export function openComment(kind: NoteKind, id: string, stageId?: string): void {
  keepEditorText();
  const target: { kind: NoteKind; id: string; nodeId?: string | null; stageId?: string } = { kind, id };
  if (kind === "file" || kind === "line") target.nodeId = elementNodeId(kind, id);
  if (kind === "node" && stageId) target.stageId = stageId;
  closeReply();
  compose = {
    ...target,
    editIndex: null,
    mode: !data.remote && state.lastNoteMode === "feedback" ? "feedback" : "personal",
    body: "",
    dirty: false,
  };
  rememberDraftSnapshot(compose);
  if (kind === "line") state.openLineThreads[id] = true;
  else state.openThreads[threadStateKey(kind, id, stageId)] = true;
  // File notes live inside the file's open diff unit, so adding one opens it.
  if (kind === "file") {
    const entry = fileById.get(id);
    if (!state.activeFiles[id])
      state.activeFiles[id] = (entry?.file.memberships || [])[0]?.nodeId || null;
    setPendingHighlight({ id, nodeId: activeFileNodeId(id) });
  }
  persist();
  render();
  focusComposer();
}

// Edit a browser-local draft note in place. Exported notes are immutable.
export function openNoteEdit(index: number): void {
  const c = noteAt(index);
  if (!c || c.exported) return;
  keepEditorText();
  closeReply();
  compose = {
    kind: c.kind,
    id: c.id,
    stageId: c.stageId,
    nodeId: noteNodeId(c),
    editIndex: index,
    mode: c.mode || "personal",
    body: c.body ?? "",
    attachments: structuredClone(c.attachments || []),
    dirty: false,
  };
  // A running upload adds its file to the note's own array, so the editor shares
  // it, and Cancel puts back what the note held, as edits reach it at once.
  if (uploading(c.attachments) && c.attachments) {
    compose.restore = { body: c.body ?? "", mode: c.mode || "personal", attachments: compose.attachments ?? [], ...(c.unfinished ? { unfinished: true } : {}) };
    compose.attachments = c.attachments;
  }
  if (c.kind === "line") state.openLineThreads[c.id] = true;
  else state.openThreads[threadStateKey(c.kind, c.id, c.stageId)] = true;
  if (c.kind === "file" || c.kind === "line") {
    const entry = noteFileEntry(c.kind, c.id);
    if (entry && noteNodeId(c)) state.activeFiles[entry.id] = noteNodeId(c);
    if (entry) setPendingHighlight({ id: entry.id, nodeId: activeFileNodeId(entry.id) });
  }
  persist();
  render();
  focusComposer();
}

export function focusComposer(): void {
  requestAnimationFrame(() => {
    const root = state.notesOpen ? app.querySelector(".side.notes") : app.querySelector(".shell");
    const ta = root?.querySelector(".note-compose textarea, .tthread-reply textarea");
    if (ta instanceof HTMLElement) { ta.focus(); ta.scrollIntoView({ behavior: "smooth", block: "center" }); }
  });
}
