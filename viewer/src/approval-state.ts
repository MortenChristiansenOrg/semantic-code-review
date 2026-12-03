// Approvals of files, steps and stages: whether each still holds for the
// implementation as it now stands, and the changes the reviewer makes to them.
import type { ApprovalEndpoint, ApprovalRecord, ApprovalSnapshotResult, ChangeNode } from "../../scripts/src/shared/viewer-protocol";
import * as api from "./api";
import { aggregateApprovalState, type ApprovalState } from "./approvals";
import { data } from "./context";
import { activeFileNodeId, approvalEntry, fileApprovalKey, fileBaseRevision, flatFiles, nodeFileApprovals, nodeFileList, stageById, stageFileApprovals, stageOf } from "./lookups";
import { errorMessage, failureOf, isRecord } from "./narrow";
import { render } from "./render";
import { markReviewEnded } from "./saved-reviews";
import { endedElsewhere, persist, persistedState, reviewEnded, reviewEndOf, saveError, saveState, saveTimer, state, stateChanges } from "./state";
import type { MembershipEntry, ViewerFile, ViewerStage } from "./types";

/** Approval changes in progress, by approval ID. */
export const approvalOps = new Map<string, Promise<void>>();

export const approvalErrors = new Map<string, string>();
/** Approvals the end of the review cut off before they were saved, by approval ID:
 * what each approved, which the notice of the ended review lists. */
export const approvalsNotSaved = new Map<string, string>();
/** Thrown when the review ended before an approval was saved. */
class ApprovalCutOff extends Error {}
/** What each approval change not saved when another tab or session ended the
 * review changed: those the end cut off while they were made, and those made
 * but not saved yet, such as stage approvals and removals, which only schedule
 * a save that the end cancels. */
export function unsavedApprovalChanges(): string[] {
  const labels = new Map(approvalsNotSaved);
  if (!endedElsewhere) return [...labels.values()];
  const saved = isRecord(persistedState.approvals) ? persistedState.approvals : {};
  for (const id of new Set([...Object.keys(saved), ...Object.keys(state.approvals)])) {
    if (labels.has(id) || JSON.stringify(saved[id]) === JSON.stringify(state.approvals[id])) continue;
    // A record moved on from a file's previous path names nothing shown.
    const label = approvalEntry(id)?.file.path ?? stageById.get(id)?.title;
    if (label) labels.set(id, Object.hasOwn(state.approvals, id) ? label : `${label} (approval removed)`);
  }
  return [...labels.values()];
}

/* ---- helpers ---------------------------------------------------------- */
/* File approvals are scoped to a node and observe the complete file plus its ownership.
   Changes outside owned ranges conservatively make that approval stale too. */
export function revisionFor(id: string): string | null {
  const entry = approvalEntry(id);
  if (!entry?.file.revision) return null;
  // The entry stays the same object while its file and ownership do.
  const known = revisions.get(entry);
  if (known !== undefined) return known;
  const m = entry.membership;
  // An unknown classification keys the approval as recorded, as it did before the server narrowed it.
  const revision = JSON.stringify([entry.file.revision, m.classification ?? m.recordedClassification, m.hunks || null, m.lineRanges || null]);
  revisions.set(entry, revision);
  return revision;
}
const revisions = new WeakMap<MembershipEntry, string>();
export function approvalRevision(rec: ApprovalRecord): string | null {
  const known = recordRevisions.get(rec);
  if (known && known.rev === rec.rev) return known.revision;
  const revision = readApprovalRevision(rec);
  recordRevisions.set(rec, { rev: rec.rev, revision });
  return revision;
}
/** Each record's revision, as read from the `rev` it had. */
const recordRevisions = new WeakMap<ApprovalRecord, { rev: ApprovalRecord["rev"]; revision: string | null }>();
function readApprovalRevision(rec: ApprovalRecord): string | null {
  // Older approvals included the base commit, although the file revision
  // already identifies both sides of the diff. Preserve their ownership key.
  try {
    const parts: unknown = JSON.parse(String(rec.rev));
    if (Array.isArray(parts) && parts.length === 5) return JSON.stringify([parts[0], ...parts.slice(2)]);
  } catch { /* Unknown records remain stale. */ }
  return rec.rev;
}
export function approvalEndpoint(entry: MembershipEntry): ApprovalEndpoint {
  return { stageId: entry.stage.id, nodeId: entry.nodeId, path: entry.file.path,
    baseRevision: fileBaseRevision(entry), headRevision: entry.stage.headRevision, fileRevision: entry.file.revision, ownership: structuredClone(entry.membership) };
}
/** The approval of `id` as the server last saved it. */
function storedApproval(id: string): unknown {
  const approvals = persistedState.approvals;
  return isRecord(approvals) ? approvals[id] : undefined;
}
export function changeApproval(id: string, kind: string | undefined): Promise<void> | undefined {
  if (approvalOps.has(id)) return;
  const stage = kind === "stage" ? stageById.get(id) : null;
  if (stage && !stageNodesApproved(stage)) return;
  const entry = approvalEntry(id), rev = revisionFor(id), previousId = previousApprovalId(id);
  if (!stage && !rev) return;
  const remove = approvalState(id) === "approved";
  // Approving a file retains its content first.
  if (entry && !remove) return approveFiles([id]);
  const operation = Promise.resolve().then(() => {
    try {
      if (previousId) delete state.approvals[previousId];
      if (remove) delete state.approvals[id];
      else state.approvals[id] = { rev, at: Date.now() } satisfies ApprovalRecord;
      approvalErrors.delete(id);
      if (previousId) approvalErrors.delete(previousId);
      persist();
    } catch (error) { approvalErrors.set(id, `${stage?.title || id}: ${errorMessage(error)}`); }
    finally { approvalOps.delete(id); reconcileApprovals(); render(); }
  });
  approvalOps.set(id, operation); render();
  return operation;
}
/** Files per snapshot request, which the server accepts at most, and per save. */
const APPROVALS_PER_REQUEST = 200;
/** JSON characters per request of the changes that saving its approvals sends,
 * which keeps a save well within the 8 MiB the server accepts. */
const SAVED_CHARS_PER_REQUEST = 2 * 1024 * 1024;
/** The approvals split into requests of at most 200 files and 2 MiB of changes to save. */
function approvalRequests(approvals: readonly FileApproval[]): FileApproval[][] {
  const requests: FileApproval[][] = [];
  let current: FileApproval[] = [], chars = 0;
  const saved = (id: string | null) => id && Object.hasOwn(state.approvals, id) ? { [id]: state.approvals[id] } : {};
  for (const approval of approvals) {
    // The changes this approval's save sends, with a stand-in for the snapshot ID.
    const after = { rev: approval.rev, at: Date.now(), ...approvalEndpoint(approval.entry), snapshotId: "0".repeat(32) } satisfies ApprovalRecord;
    const size = JSON.stringify(stateChanges({ ...saved(approval.previousId), ...saved(approval.id) }, { [approval.id]: after }, ["approvals"])).length;
    if (current.length && (current.length === APPROVALS_PER_REQUEST || chars + size > SAVED_CHARS_PER_REQUEST)) { requests.push(current); current = []; chars = 0; }
    current.push(approval); chars += size;
  }
  if (current.length) requests.push(current);
  return requests;
}
/** A file approval being made. */
interface FileApproval { id: string; entry: MembershipEntry; rev: string; previousId: string | null }
/**
 * Approves files, up to 200 at a time: retains their content with one request, records
 * each approval whose content was retained, and saves them together. A file whose
 * content could not be retained stays unapproved with its error shown, while the
 * others are approved. Files approved or being changed already are skipped. Each
 * approved file's diff collapses once its approval is stored; a review that ended
 * meanwhile saves nothing more, and its approvals are listed as not saved.
 */
export function approveFiles(ids: readonly string[]): Promise<void> | undefined {
  const approvals = ids.flatMap((id): FileApproval[] => {
    const entry = approvalEntry(id), rev = revisionFor(id);
    return entry && rev && !approvalOps.has(id) && approvalState(id) !== "approved" ? [{ id, entry, rev, previousId: previousApprovalId(id) }] : [];
  });
  if (!approvals.length) return;
  /** The approvals not finished yet: neither failed alone nor stored. */
  const pending = new Set(approvals);
  // Approvals made while others are captured wait for them, so that no save
  // carries the approvals of more than one request.
  const operation = fileApprovals.then(async () => {
    try {
      // The review ended while these approvals waited for others.
      if (reviewEnded) throw new ApprovalCutOff();
      for (const batch of approvalRequests(approvals)) {
        let results: ApprovalSnapshotResult[];
        try {
          const response = await api.captureApprovalSnapshots(batch.map(({ entry }) => approvalEndpoint(entry)));
          const body = await response.json();
          if (!response.ok || !body.ok) {
            const failure = failureOf(body), end = reviewEndOf(failure);
            if (end) { markReviewEnded(end, true); throw new ApprovalCutOff(); }
            throw new Error(failure.error || "Could not retain approved content.");
          }
          results = body.results;
        } catch (error) {
          if (error instanceof ApprovalCutOff || reviewEnded) throw error;
          // A request that failed fails its own files; the next request may succeed.
          for (const approval of batch) { pending.delete(approval); approvalErrors.set(approval.id, `${approval.entry.file.path}: ${errorMessage(error)}`); }
          continue;
        }
        // The review ended while the content was retained; nothing saves it now,
        // and the notice of the ended review lists what was not saved.
        if (reviewEnded) throw new ApprovalCutOff();
        const retained = batch.flatMap((approval, index) => {
          const result = results[index];
          if (result && !("error" in result)) return [{ approval, snapshotId: result.snapshotId }];
          pending.delete(approval);
          approvalErrors.set(approval.id, `${approval.entry.file.path}: ${result?.error || "Could not retain approved content."}`);
          return [];
        });
        const recorded = retained.map(({ approval, snapshotId }) => {
          const { id, entry, rev, previousId } = approval;
          if (previousId) delete state.approvals[previousId];
          state.approvals[id] = { rev, at: Date.now(), ...approvalEndpoint(entry), snapshotId } satisfies ApprovalRecord;
          delete state.approvalComparisons[id];
          approvalErrors.delete(id);
          if (previousId) approvalErrors.delete(previousId);
          return approval;
        });
        if (!recorded.length) continue;
        persist();
        // An older save may already be in flight. Wait until these approvals are
        // stored before collapsing their diffs; a failed save leaves them open.
        const stored = () => recorded.every(({ id }) => JSON.stringify(storedApproval(id)) === JSON.stringify(state.approvals[id]));
        do {
          clearTimeout(saveTimer);
          await saveState();
          // A review that ended saves nothing more.
          if (reviewEnded && !stored()) throw new ApprovalCutOff();
          if (saveError) throw new Error(saveError);
        } while (!stored());
        recorded.forEach((approval) => pending.delete(approval));
        // A review that ended after the save shows no diff to collapse, and saves no more approvals.
        if (reviewEnded) { if (pending.size) throw new ApprovalCutOff(); return; }
        let collapsed = false;
        for (const { entry } of recorded) if (activeFileNodeId(entry.id) === entry.nodeId) { delete state.activeFiles[entry.id]; collapsed = true; }
        if (collapsed) persist();
        if (pending.size) render();
      }
    } catch (error) {
      for (const { id, entry } of pending) {
        if (error instanceof ApprovalCutOff || reviewEnded) approvalsNotSaved.set(id, entry.file.path);
        else approvalErrors.set(id, `${entry.file.path}: ${errorMessage(error)}`);
      }
    }
    finally { approvals.forEach(({ id }) => approvalOps.delete(id)); reconcileApprovals(); render(); }
  });
  fileApprovals = operation.catch(() => undefined);
  approvals.forEach(({ id }) => approvalOps.set(id, operation));
  // Rendering the approvals as pending waits for their request to be sent, which
  // starts once nothing else is captured, so the request need not wait for the render.
  queueMicrotask(render);
  return operation;
}
/** The last file approval started; it settles once it is stored or failed. */
let fileApprovals: Promise<void> = Promise.resolve();
// Approvals follow the implementation they were given for. Run whenever the
// implementation or the approvals change: when the viewer starts, adopts a
// snapshot, or finishes an approval change.
export function reconcileApprovals(): void {
  retainApprovalRenames();
  revokeInvalidStageApprovals();
}
// Retain each observed rename edge by moving the reference, never the captured endpoint.
export function retainApprovalRenames(): void {
  let changed = false;
  for (const { stage, file } of flatFiles) for (const membership of file.memberships || []) {
    const id = fileApprovalKey(stage.id, membership.nodeId, file.path), previousId = previousApprovalId(id);
    const previousError = previousId ? approvalErrors.get(previousId) : undefined;
    if (previousId && previousError !== undefined) {
      if (!approvalErrors.has(id)) approvalErrors.set(id, previousError);
      approvalErrors.delete(previousId);
    }
    if (!approvalRecord(id) && previousId && approvalRecord(previousId)) {
      state.approvals[id] = state.approvals[previousId]; delete state.approvals[previousId]; changed = true;
    }
  }
  if (changed) persist();
}
export function previousApprovalId(id: string): string | null {
  const entry = approvalEntry(id);
  return entry?.file.kind === "renamed" && entry.file.previousPath
    ? fileApprovalKey(entry.stage.id, entry.nodeId, entry.file.previousPath) : null;
}
// Commit IDs change after an amend/rebase. The newest occurrence can still use
// the reviewer's last full-file sign-off, while historical approvals stay put.
export function remotePreviousApprovalId(id: string): string | null {
  if (!data.remote) return null;
  const entry = approvalEntry(id);
  if (!entry?.stage.id.startsWith("commit-") || entry.nodeId !== "changes") return null;
  const index = flatFiles.findIndex((item) => item.id === entry.id);
  if (flatFiles.slice(index + 1).some((item) => item.file.path === entry.file.path || item.file.previousPath === entry.file.path)) return null;
  const paths = [entry.file.path, entry.file.previousPath, ...(entry.file.previousPaths || [])].filter((path): path is string => Boolean(path));
  // Only valid records pass the filter, so each one sorted has a time.
  const savedAt = (key: string) => approvalRecord(key)?.at ?? 0;
  return Object.keys(state.approvals).filter((key) => {
    if (key === id || !key.startsWith("m:")) return false;
    try {
      const parts: unknown = JSON.parse(key.slice(2));
      if (!Array.isArray(parts)) return false;
      const [stageId, nodeId, filePath] = parts;
      const saved = approvalRecord(key);
      return typeof stageId === "string" && stageId.startsWith("commit-") && nodeId === "changes" && typeof filePath === "string" && paths.includes(filePath) &&
        saved?.snapshotId && saved.stageId === stageId && saved.nodeId === nodeId && saved.path === filePath;
    } catch { return false; }
  }).sort((a, b) => savedAt(b) - savedAt(a))[0] || null;
}
export function approvalRecord(id: string): ApprovalRecord | null {
  const rec = state.approvals[id];
  if (!rec || typeof rec !== "object" || !Number.isFinite(rec.at)) return null;
  if (id.startsWith("m:")) return typeof rec.rev === "string" && rec.rev.length > 0 ? rec : null;
  return stageById.has(id) && rec.rev === null ? rec : null;
}
/** The approval states of files and of nodes read while a page model is built, when one is. */
let modelStates: Map<string, ApprovalState> | null = null, modelNodeStates: Map<string, ApprovalState> | null = null;
/** Builds a page model. Building reads approvals only, and reads the state of
 * each file several times, so each state is worked out once while it builds. */
export function buildingModel<T>(build: () => T): T {
  if (modelStates) return build();
  modelStates = new Map(); modelNodeStates = new Map();
  try { return build(); } finally { modelStates = null; modelNodeStates = null; }
}
export function approvalState(id: string): ApprovalState {
  const known = modelStates?.get(id);
  if (known) return known;
  const result = currentApprovalState(id);
  modelStates?.set(id, result);
  return result;
}
function currentApprovalState(id: string): ApprovalState {
  const rec = approvalRecord(id);
  if (rec) {
    if (id.startsWith("m:")) return approvalRevision(rec) === revisionFor(id) && rec.path === approvalEntry(id)?.file.path ? "approved" : "stale";
    return "approved";
  }
  // An approval inherited from before a rename can never still match the file
  // as it stands now, so surface it as stale to prompt a fresh look.
  const prevId = previousApprovalId(id);
  if (prevId && approvalRecord(prevId) || remotePreviousApprovalId(id)) return "stale";
  return "none";
}
export const approved = (id: string): boolean => approvalState(id) === "approved";
export function nodeApprovalState(stage: ViewerStage, node: ChangeNode): ApprovalState {
  const key = `${stage.id}\0${node.id}`, known = modelNodeStates?.get(key);
  if (known) return known;
  const result = aggregateApprovalState(nodeFileApprovals(stage, node).map(approvalState));
  modelNodeStates?.set(key, result);
  return result;
}
export function stageNodesApproved(stage: ViewerStage): boolean {
  return stage.nodes.every((node) => nodeApprovalState(stage, node) === "approved");
}
export function stageApprovalState(stage: ViewerStage): ApprovalState {
  return stageNodesApproved(stage) ? approvalState(stage.id) : "none";
}
export function stageApproved(stage: ViewerStage): boolean {
  return stageApprovalState(stage) === "approved";
}
export function revokeInvalidStageApprovals(): void {
  let changed = false;
  data.stages.forEach((stage) => {
    if (state.approvals[stage.id] && !stageNodesApproved(stage)) {
      delete state.approvals[stage.id];
      changed = true;
    }

  });
  if (changed) persist();
}

export function acceptanceStatus(ref: string): { key: "uncovered" | "approved" | "pending"; stages: number[] } {
  const stages = data.stages
    .map((s, i) => ({ s, i }))
    .filter((x) => (x.s.specificationRefs || []).includes(ref));
  if (!stages.length) return { key: "uncovered", stages: [] };
  // An empty stage has nothing to approve: it neither holds a criterion back
  // nor covers one on its own.
  const counted = stages.filter((x) => !x.s.empty);
  if (!counted.length) return { key: "uncovered", stages: [] };
  const allApproved = counted.every((x) => stageApproved(x.s));
  return { key: allApproved ? "approved" : "pending", stages: counted.map((x) => x.i + 1) };
}

/** The stages with something to approve: every stage but the empty ones. */
export const approvableStages = (): ViewerStage[] => data.stages.filter((s) => !s.empty);
export function reviewable(): number {
  let n = 0;
  approvableStages().forEach((s) => { n += 1 + s.nodes.length + stageFileApprovals(s).length; });
  return n;
}
export function approvedCount(): number {
  let n = 0;
  approvableStages().forEach((s) => {
    if (stageApproved(s)) n += 1;
    s.nodes.forEach((node) => { if (nodeApprovalState(s, node) === "approved") n += 1; });
    stageFileApprovals(s).forEach((key) => { if (approved(key)) n += 1; });
  });
  return n;
}
export const pct = (): number => reviewable() ? Math.round((approvedCount() / reviewable()) * 100) : 0;

// A group's unapproved or stale file approvals that can be captured now.
export function groupPendingApprovals(stage: ViewerStage, node: ChangeNode, files: ViewerFile[]): string[] {
  return files.map((f) => fileApprovalKey(stage.id, node.id, f.path))
    .filter((id) => !approved(id) && revisionFor(id) && !approvalOps.has(id));
}
export function approveGroup(stageId: string | undefined, nodeId: string | undefined, group: string | undefined): Promise<void> | undefined {
  const stage = stageOf(stageId), node = stage?.nodes.find((n) => n.id === nodeId);
  if (!stage || !node) return;
  const files = nodeFileList(stage, node).filter((f) => (f.project || "Other") === group);
  return approveFiles(groupPendingApprovals(stage, node, files));
}
