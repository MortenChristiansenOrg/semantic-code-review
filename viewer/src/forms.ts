// The page's forms: editor text, note and reply drafts, and agent answers.
import type { NoteMode } from "../../scripts/src/shared/viewer-protocol";
import { agentAnswers, answerAgent, autoSendFeedback, sendingDrafts, setAutoSendPreferred } from "./agent";
import { uploadOps } from "./attachments";
import { compose, composedNote, keepEditorText, replyAttachments, saveReplyDraft, setCompose, setReplyDraft } from "./editor";
import { render } from "./render";
import { persist, state } from "./state";
import { isNoteMode } from "./stored-state";
import { noteAt } from "./threads";
import type { Note } from "./types";


// Keep unsent editor text in state for persistence and live updates.

/** Where the pointer is pressed, or null while it is not. */
let pressed: Element | null = null;
/** An editor left while the pointer was pressed, kept once the press ends. */
let leftWhilePressed: Element | null = null;
// Keeps the text of an editor the reviewer left as an unfinished draft.
function keepLeftEditor(form: Element): void {
  if (form.isConnected && form.contains(document.activeElement)) return;
  if (keepEditorText()) { persist(); render(); }
}
function releasePointer(): void {
  pressed = null;
  const form = leftWhilePressed;
  leftWhilePressed = null;
  // Keeping the draft moves the editor, so it waits until the click the press
  // makes has landed where it was aimed; that click may keep the draft itself.
  if (form) setTimeout(() => keepLeftEditor(form));
}

/** Keeps editor text in state and saves submitted notes, replies and answers. */
export function installForms(): void {
  document.addEventListener("pointerdown", (e) => { pressed = e.target instanceof Element ? e.target : null; }, true);
  document.addEventListener("pointerup", releasePointer, true);
  document.addEventListener("pointercancel", releasePointer, true);
  // A release outside the window may never arrive.
  document.addEventListener("pointermove", (e) => { if (pressed && !e.buttons) releasePointer(); }, true);
  window.addEventListener("blur", () => { if (pressed) releasePointer(); });
  // Leaving a note or reply editor keeps its text as an unfinished draft in the notes.
  document.addEventListener("focusout", (e) => {
    const form = e.target instanceof Element ? e.target.closest("form[data-note-form], form[data-reply-form]") : null;
    if (!form || (e.relatedTarget instanceof Node && form.contains(e.relatedTarget))) return;
    // A button pressed in the form may not take focus (Safari), and the press's
    // own click may close the editor, so a press is waited out wherever it is.
    if (pressed) { leftWhilePressed = form; return; }
    // Switching to another window or tab leaves focus in the form, so wait to see where it went.
    setTimeout(() => keepLeftEditor(form));
  });
  document.addEventListener("input", (e) => {
    const t = e.target;
    // Every field below is a textarea.
    if (!(t instanceof HTMLTextAreaElement)) return;
    if (compose && t.matches('.note-compose textarea[name="nc-body"]')) {
      compose.body = t.value;
      compose.dirty = true;
      persist(true);
    } else if (t.matches('.tthread-reply textarea[name="reply-body"]')) {
      setReplyDraft(t.value);
      persist(true);
    } else if (t.matches(".agent-answer textarea")) {
      const answer = t.closest("[data-agent-answer]");
      if (answer instanceof HTMLElement && answer.dataset.id !== undefined) agentAnswers.set(answer.dataset.id, t.value);
    }
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    // Both fields below are inputs.
    if (!(t instanceof HTMLInputElement)) return;
    if (t.matches('.notes-auto-send input[name="auto-send"]')) {
      setAutoSendPreferred(t.checked);
      render();
      return;
    }
    if (compose && t.matches('.note-compose input[name="nc-mode"]') && t.checked && isNoteMode(t.value)) {
      compose.mode = t.value;
      compose.dirty = true;
      persist(); render();
    }
  });
  document.addEventListener("submit", (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement)) return;
    const field = form.querySelector("textarea");
    if (form.matches("[data-note-form]")) {
      e.preventDefault();
      if (!field) return;
      const body = field.value.trim();
      const checked = form.querySelector('input[name="nc-mode"]:checked');
      const chosen = checked instanceof HTMLInputElement ? checked.value : "";
      const mode: NoteMode = isNoteMode(chosen) ? chosen : "personal";
      if (uploadOps.size || !compose || (!body && !compose.attachments?.length)) return;
      let saved: Note | null = null;
      if (compose) {
        if (compose.editIndex != null) {
          const c = noteAt(compose.editIndex);
          if (c && !c.exported && !sendingDrafts.has(c)) {
            c.body = body; c.mode = mode; c.attachments = structuredClone(compose.attachments || []); delete c.unfinished; saved = c;
          }
        } else {
          const note = composedNote(compose, body, mode);
          state.comments.push(note);
          saved = note;
        }
        state.lastNoteMode = mode;
      }
      setCompose(null);
      persist();
      render();
      if (saved && mode === "feedback") autoSendFeedback({ note: saved });
      return;
    }
    const id = form.dataset.id;
    if (form.matches("[data-agent-answer]")) {
      e.preventDefault();
      if (field && id !== undefined) void answerAgent(id, field.value);
      return;
    }
    if (form.matches("[data-reply-form]")) {
      e.preventDefault();
      if (!field || id === undefined) return;
      const body = field.value.trim();
      if (!uploadOps.size && (body || replyAttachments.length)) saveReplyDraft(id, body);
      return;
    }
  });
}
