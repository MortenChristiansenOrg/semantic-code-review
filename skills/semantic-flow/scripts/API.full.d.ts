/** CLI contract index. Read only the module needed for the current command.
 * shared: global options and shared vocabulary
 * implementation: init and specification add
 * stages: stage authoring and finalization
 * history: restack, validation, publication, preparation, archive
 * feedback: review thread operations
 * workflow: worktree selection and workflow helpers
 */
/** Non-empty origin identifier; provider names are not restricted. */
export type SpecificationSourceKind = string;
export type InsightKind = "decision" | "assumption" | "alternative" | "failed-attempt" | "risk" | "question";
export type DecisionCategory = "specification" | "engineering";
export type ValidationType = "automated" | "manual" | "analysis";
export type ValidationStatus = "passed" | "failed" | "not-run";
export type EvidenceKind = "screenshot" | "recording" | "terminal" | "http" | "log" | "output-file" | "measurement" | "report";
export type ChangeClassification = "behavior" | "refactor" | "test" | "documentation" | "configuration" | "dependency" | "migration" | "generated" | "chore" | "trivial";
export type FeedbackTargetKind = "specification" | "criterion" | "stage" | "node" | "insight" | "file" | "line";
export type DiffSide = "old" | "new";
export interface GlobalCliOptions {
    /** Prints command help without mutating repository state. */
    help?: true;
    /** Loads command options from one JSON object; camelCase and kebab-case keys are accepted. */
    input?: string;
}
export interface InitializeImplementationOptions {
    /** Stable kebab-case identifier for the complete implementation. */
    "implementation-id": string;
    /** Human-readable title for the complete body of work. */
    title: string;
    /** Concise summary of the implementation scope. */
    summary: string;
    /** Target branch revision immediately before the first semantic stage. @defaultValue "<target-branch>" */
    "base-revision"?: string;
    /** Branch into which the completed implementation is intended to merge. */
    "target-branch": string;
    /** Folder-like prefix shared by every stage branch. @defaultValue "semantic-flow/<implementation-id>" */
    "branch-prefix"?: string;
    /** Stable kebab-case identifier for the initial specification. */
    "specification-id": string;
    /** Human-readable title for the initial specification. */
    "specification-title": string;
    /** Concise description of the required behavior. */
    "specification-summary": string;
    /** Non-empty origin identifier, such as local, url, or a provider name. */
    "source-kind": SpecificationSourceKind;
    /** Identifier at the specification source, such as a story number. */
    "source-reference": string;
    /** Optional URL for the source specification. */
    "source-url"?: string;
    /** Acceptance criteria formatted as `<criterion-id>=<text>`; supply one entry per criterion. */
    criterion: readonly string[];
}
/**
 * Initializes a semantic implementation and its first specification.
 * @cli semantic-flow.mjs
 * @command implementation init
 */
export declare function initializeImplementation(options: InitializeImplementationOptions): void;
export interface AddSpecificationOptions {
    /** Stable kebab-case identifier for the specification. */
    "specification-id": string;
    /** Human-readable specification title. */
    "specification-title": string;
    /** Concise description of the required behavior. */
    "specification-summary": string;
    /** Non-empty origin identifier, such as local, url, or a provider name. */
    "source-kind": SpecificationSourceKind;
    /** Identifier at the specification source, such as a story number. */
    "source-reference": string;
    /** Optional URL for the source specification. */
    "source-url"?: string;
    /** Acceptance criteria formatted as `<criterion-id>=<text>`; supply one entry per criterion. */
    criterion: readonly string[];
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Adds another specification to the active implementation.
 * @cli semantic-flow.mjs
 * @command implementation specification add
 */
export declare function addSpecification(options: AddSpecificationOptions): void;
export interface BeginStageOptions {
    /** Emits stage branch, immutable revisions, worktree, and next action as JSON. */
    json?: true;
    /** Stable kebab-case identifier for the stage. */
    id: string;
    /** Human-readable stage title. */
    title: string;
    /** Coherent implementation intent for this stage. */
    summary: string;
    /** Explanation of why this stage boundary and approach exist. */
    rationale: string;
    /** Direct stage dependencies; omit when the stage has none. */
    "depends-on"?: readonly string[];
    /** Covered criteria formatted as `<specification-id>#<criterion-id>`. */
    "specification-ref": readonly string[];
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Creates the single active working stage before its code changes begin.
 * @cli semantic-flow.mjs
 * @command implementation stage begin
 */
export declare function beginStage(options: BeginStageOptions): void;
export interface SetStageOptions {
    /** Stage to update; omitted or `current` selects the only active stage. Required with `finalized`. */
    id?: string;
    /** Updates a finalized stage instead of the active working stage. */
    finalized?: true;
    /** Replacement stage title. */
    title?: string;
    /** Replacement implementation intent. */
    summary?: string;
    /** Replacement rationale. */
    rationale?: string;
    /** Complete replacement dependency list. */
    "depends-on"?: readonly string[];
    /** Complete replacement criterion coverage list. */
    "specification-ref"?: readonly string[];
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Updates stage metadata on the active working stage or, with `finalized`, on a finalized stage.
 * At least one field to update must be supplied. A finalized stage's commit
 * message takes a new title or summary at the next restack that covers it.
 * @cli semantic-flow.mjs
 * @command implementation stage set
 */
export declare function setStage(options: SetStageOptions): void;
export interface RecordStageInsightOptions {
    /** Optional code link, captured from the committed stage head; requires code-start. */
    "code-path"?: string;
    /** First line of the code target (one-based). */
    "code-start"?: string;
    /** Last line, inclusive; defaults to code-start. */
    "code-end"?: string;
    /** Stage receiving the insight; omitted or `current` selects the only active stage. */
    stage?: string;
    /** Insight shape, which determines the required conditional fields. */
    kind: InsightKind;
    /** Stable identifier within the selected insight collection. */
    "item-id": string;
    /** Replaces an existing insight with the same identifier. */
    replace?: true;
    /** Updates a finalized stage instead of the active working stage. */
    finalized?: true;
    /** Decision category; required when `kind` is `decision`. */
    category?: DecisionCategory;
    /** Decision or risk summary; required for those kinds. */
    summary?: string;
    /** Decision rationale; required when `kind` is `decision`. */
    rationale?: string;
    /** Assumption statement; required when `kind` is `assumption`. */
    statement?: string;
    /** Impact if an assumption is false; required when `kind` is `assumption`. */
    "risk-if-wrong"?: string;
    /** Rejected or failed approach; required for alternative and failed-attempt kinds. */
    approach?: string;
    /** Why an alternative was not selected; required when `kind` is `alternative`. */
    "reason-rejected"?: string;
    /** Observed result; required when `kind` is `failed-attempt`. */
    outcome?: string;
    /** Learning from a failed attempt; required when `kind` is `failed-attempt`. */
    lesson?: string;
    /** Optional response to a recorded risk. */
    mitigation?: string;
    /** Open question text; required when `kind` is `question`. */
    question?: string;
    /** Change nodes relevant to this item. Required once the stage is organized. */
    "node-ref"?: readonly string[];
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Records a decision, discovery, failure, risk, or question when it occurs.
 * Unrelated kind-specific parameters are rejected.
 * @cli semantic-flow.mjs
 * @command implementation stage record
 */
export declare function recordStageInsight(options: RecordStageInsightOptions): void;
export interface OrganizeStageOptions {
    /** Stage to organize; omitted or `current` selects the only active stage. */
    stage?: string;
    /** JSON document containing nodes and links from every recorded item to relevant nodes. */
    file: string;
    /** Reorganizes an already finalized stage. */
    finalized?: true;
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Post-processes a committed stage diff into descriptive change nodes.
 * Every changed file must belong to a node. Multi-node files must partition
 * their changed hunks or line ranges. With `finalized`, a corrected stage is
 * recorded at its new head, folded into one stage commit.
 * @cli semantic-flow.mjs
 * @command implementation stage organize
 */
export declare function organizeStage(options: OrganizeStageOptions): void;
export interface RecordValidationOptions {
    /** Optional code link, captured from the committed stage head; requires code-start. */
    "code-path"?: string;
    /** First line of the code target (one-based). */
    "code-start"?: string;
    /** Last line, inclusive; defaults to code-start. */
    "code-end"?: string;
    /** Stage receiving the validation evidence; omitted or `current` selects the only active stage. */
    stage?: string;
    /** Stable identifier for this validation evidence. */
    "item-id": string;
    /** How the validation was performed. */
    type: ValidationType;
    /** Observed validation outcome. */
    status: ValidationStatus;
    /** What was checked and what happened. */
    summary: string;
    /** Exact command used; required when `type` is `automated`. */
    command?: string;
    /** Change nodes relevant to this validation evidence. */
    "node-ref"?: readonly string[];
    /** Replaces validation evidence with the same identifier. */
    replace?: true;
    /** Updates a finalized stage instead of the active working stage. */
    finalized?: true;
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Records real validation evidence for a working or finalized stage.
 * @cli semantic-flow.mjs
 * @command implementation stage validation
 */
export declare function recordValidation(options: RecordValidationOptions): void;
export interface RecordEvidenceOptions {
    /** Optional code link, captured from the committed stage head; requires code-start. */
    "code-path"?: string;
    /** First line of the code target (one-based). */
    "code-start"?: string;
    /** Last line, inclusive; defaults to code-start. */
    "code-end"?: string;
    /** Stage receiving the evidence; omitted or `current` selects the only active stage. */
    stage?: string;
    /** Stable identifier for this evidence. */
    "item-id": string;
    /** What the evidence is. Prefer screenshot or recording when the change has visible output. */
    kind: EvidenceKind;
    /** What the evidence demonstrates. */
    summary: string;
    /** File to copy into the artifact, as `path` or `path=caption`. */
    file?: readonly string[];
    /** Capture of the earlier behavior for a before/after comparison, as `path` or `path=caption`. */
    before?: readonly string[];
    /** Capture of the new behavior for a before/after comparison, as `path` or `path=caption`. */
    after?: readonly string[];
    /** Small textual evidence stored in the stage document, such as terminal output. */
    inline?: string;
    /** How to reproduce the capture: a URL, command, or steps. */
    reproduction?: string;
    /** Acceptance criteria this evidence supports; each must be addressed by the stage. */
    "specification-ref"?: readonly string[];
    /** Change nodes relevant to this evidence. */
    "node-ref"?: readonly string[];
    /** Replaces evidence with the same identifier and removes its unused files. */
    replace?: true;
    /** Updates a finalized stage instead of the active working stage. */
    finalized?: true;
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Records a capture from exercising the committed stage head. Requires the stage branch checked out and a clean worktree.
 * @cli semantic-flow.mjs
 * @command implementation stage evidence
 */
export declare function recordEvidence(options: RecordEvidenceOptions): void;
export interface RemoveEvidenceOptions {
    /** Stage holding the evidence; omitted or `current` selects the only active stage. */
    stage?: string;
    /** Evidence identifier. */
    "item-id": string;
    /** Updates a finalized stage instead of the active working stage. */
    finalized?: true;
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Removes evidence and its unused files, for example a capture containing sensitive data.
 * @cli semantic-flow.mjs
 * @command implementation stage evidence-remove
 */
export declare function removeEvidence(options: RemoveEvidenceOptions): void;
export interface RecordNoEvidenceOptions {
    /** Stage to update; omitted or `current` selects the only active stage. */
    stage?: string;
    /** Why evidence is not feasible, such as a pure refactor. */
    reason?: string;
    /** Clears a recorded reason. */
    remove?: true;
    /** Updates a finalized stage instead of the active working stage. */
    finalized?: true;
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Records why a stage has no evidence, or clears that reason.
 * @cli semantic-flow.mjs
 * @command implementation stage no-evidence
 */
export declare function recordNoEvidence(options: RecordNoEvidenceOptions): void;
export interface FinishStageOptions {
    /** Emits the finalized stage snapshot and next action as JSON. */
    json?: true;
    /** Working stage to finalize; omitted or `current` selects the only active stage. */
    id?: string;
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Finalizes a working stage against the current stage branch head, folding the
 * stage's commits into one commit whose message is the stage title and summary,
 * with the other authors of the folded commits as co-authors.
 * @cli semantic-flow.mjs
 * @command implementation stage finish
 */
export declare function finishStage(options: FinishStageOptions): void;
export interface DiscardStageOptions {
    /** Working stage to delete without reverting implementation files; omitted or `current` selects the only active stage. */
    id?: string;
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Deletes an unfinished working stage without reverting code changes.
 * @cli semantic-flow.mjs
 * @command implementation stage discard
 */
export declare function discardStage(options: DiscardStageOptions): void;
export interface RemoveStageOptions {
    /** Emits the rebuilt stages, kept items, resolved threads and dependency changes as JSON. */
    json?: true;
    /** Finalized empty stage to remove. */
    id: string;
    /** Implementation the stage belongs to; refused when this worktree works on another one. */
    "implementation-id"?: string;
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Removes a finalized stage that changes nothing, such as one a restack or a
 * correction emptied. The stages above it are rebuilt on the stage below with
 * unchanged content, and its branch is deleted in the same transaction. Its
 * document, with its insights and evidence, is kept under `removed-stages/`,
 * and its ID cannot be reused. Refused while a thread on the stage is not
 * resolved; its resolved threads stay readable but can no longer be replied to
 * or reopened. Refused for the only stage, with a pending restack or a working
 * stage, while its branch is checked out in another worktree, and while a Git
 * operation such as a merge, cherry-pick, rebase or bisect is in progress in
 * this worktree with the stage's branch or a rebuilt head checked out.
 * @cli semantic-flow.mjs
 * @command implementation stage remove
 */
export declare function removeStage(options: RemoveStageOptions): void;
export interface RecordStageBatchOptions {
    /** Stage to update; omitted selects the active working stage. */
    stage?: string;
    /** Updates a finalized stage; requires its explicit ID. */
    finalized?: true;
    /**
     * Insight options, or validation options with `kind: "validation"`, one object per item, excluding stage/finalized.
     * In `--input` JSON, give the array itself: `{"items": [{...}]}`. Only `--items` on the command line takes it as JSON text.
     */
    items: readonly object[] | string;
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/** Atomically records multiple observed insights and validation evidence for one stage.
 * @cli semantic-flow.mjs
 * @command implementation stage record-batch
 */
export declare function recordStageBatch(options: RecordStageBatchOptions): void;
export interface OrganizationPlanOptions {
    /** Stage to inspect; omitted selects the active working stage. */
    stage?: string;
    /** Inspects the checked-out finalized stage instead. */
    finalized?: true;
    /** Includes ordered zero-context hunk coordinates for shared-file ownership. */
    selectors?: true;
}
/** Emits the current committed file inventory, revisions, and unlinked item IDs as JSON.
 * @cli semantic-flow.mjs
 * @command implementation stage plan
 */
export declare function organizationPlan(options?: OrganizationPlanOptions): void;
export interface TargetInsightOptions {
    /** Omitted or current selects the active working stage. */
    stage?: string;
    /** Target a finalized stage by explicit ID. */
    finalized?: true;
    /** Insight collection, validation, or evidence. */
    collection: "decisions" | "assumptions" | "alternatives" | "failedAttempts" | "risks" | "openQuestions" | "validation" | "evidence";
    /** Existing insight identifier. */
    "item-id": string;
    /** Remove the optional link while preserving the insight. */
    remove?: true;
    /** Optional code link, captured from the committed stage head; requires code-start. */
    "code-path"?: string;
    /** First line of the code target (one-based). */
    "code-start"?: string;
    /** Last line, inclusive; defaults to code-start. */
    "code-end"?: string;
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/** Attach or retarget after reviewing an insight against committed code, or remove its link.
 * @cli semantic-flow.mjs
 * @command implementation stage target
 */
export declare function targetInsight(options: TargetInsightOptions): void;
export interface RestackOptions {
    /** Earliest edited stage. Its recorded branch must be checked out. Mutually exclusive with `base`. */
    from?: string;
    /** Replacement trunk revision, usually the current target branch head. Mutually exclusive with `from`. */
    base?: string;
    /** Completes the pending restack once its conflict is resolved and staged in the reported worktree. Moves refs only if the target, stage and artifact refs are unchanged since the restack began. */
    continue?: true;
    /** Discards the pending restack and its worktree; no ref has moved. With the `claim` of the round that started the restack, accepted even after another agent took that round over. */
    abort?: true;
    /** Emits exact old and new revisions for every refreshed stage. */
    json?: true;
    /** Feedback round (`claim` from the feedback preflight or wait) this change belongs to. Required while a listening agent answers a round; refused once another agent took the round over. */
    claim?: string;
}
/**
 * Accepts edited stage branches, folds each into one stage commit again, and
 * replays every branch above the earliest one by cherry-picking its stage commit
 * in a scratch worktree outside the user's checkouts. Each stage commit's
 * message is rebuilt from the stage's current title and summary, keeping its
 * trailers and authors. A stage whose changes the
 * target already contains becomes a marked empty commit. On a conflict, no ref
 * moves: the restack is recorded as pending and the worktree keeps normal Git
 * conflict state for `continue` or `abort`.
 * @cli semantic-flow.mjs
 * @command implementation restack
 */
export declare function restack(options: RestackOptions): void;
export interface PublishArtifactOptions {
    /** Metadata commit message. @defaultValue "Publish <implementation-id> semantic implementation" */
    message?: string;
}
/**
 * Commits validated semantic metadata to the metadata branch.
 * @cli semantic-flow.mjs
 * @command implementation publish
 */
export declare function publishArtifact(options?: PublishArtifactOptions): void;
export interface ValidateStackOptions {
    /** Emits machine-readable local stack information. */
    json?: true;
}
/**
 * Verifies stage branches and prints their local base chain.
 * @cli semantic-flow.mjs
 * @command implementation validate-stack
 */
export declare function validateStack(options?: ValidateStackOptions): void;
export interface PrepareBranchOptions {
    /** Local cumulative branch. Required for the first preparation and when rebinding. */
    branch?: string;
    /** Takes ownership of an existing branch and replaces its current tip with the reviewed head. */
    adopt?: true;
    /** Replaces the implementation's existing cumulative branch binding. Requires `branch`. */
    rebind?: true;
}
/**
 * Creates or updates the bound cumulative implementation branch and publishes
 * matching metadata without changing the worktree.
 * @cli semantic-flow.mjs
 * @command implementation prepare-branch
 */
export declare function prepareBranch(options: PrepareBranchOptions): void;
export interface ArchiveImplementationOptions {
    /** The commit, or the range `<base>..<head>`, that landed the work on the
     * target branch, as the reviewer supplied it. Without it, landing is found by
     * ancestry or recorded as unknown. */
    landed?: string;
    /** Archive commit message. @defaultValue "Archive <implementation-id> semantic implementation" */
    message?: string;
}
/**
 * Archives a finished implementation under `refs/semantic-review/archive/<implementation-id>`:
 * a commit on top of the published metadata commit that adds the landing
 * record. Publishes the current artifact first when the metadata branch does not
 * hold it, then removes the active artifact. Adds nothing to the target branch,
 * needs no checkout and never deletes stage branches. Landing is the supplied
 * commits, else found when the target branch contains the final stage head,
 * else unknown; an unknown landing may come with a suggested match.
 * @cli semantic-flow.mjs
 * @command implementation archive
 */
export declare function archiveImplementation(options?: ArchiveImplementationOptions): void;
export interface ArchiveLandingOptions {
    /** Implementation ID of the archive. */
    id: string;
    /** The commit, or the range `<base>..<head>`, that landed the work, as the
     * reviewer supplied it. Without it, an unknown landing is replaced only when
     * the target branch now contains the final stage head. */
    landed?: string;
}
/**
 * Records where an archived implementation landed, replacing the archive's
 * landing record. Refused once the archive is shared.
 * @cli semantic-flow.mjs
 * @command implementation archive landing
 */
export declare function recordArchiveLanding(options: ArchiveLandingOptions): void;
export interface ShareArchiveOptions {
    /** Implementation ID of the archive. */
    id: string;
    /** Tag message. @defaultValue "Semantic implementation <implementation-id>, <landing>" */
    message?: string;
}
/**
 * Shares an archive as the annotated tag `semantic-review-archive/<implementation-id>`
 * and prints the command that pushes it. The tag is created once and never
 * moved, so the archive's landing record cannot change afterwards. Pushing
 * the tag sends the artifact, its evidence and the stage commits.
 * @cli semantic-flow.mjs
 * @command implementation archive share
 */
export declare function shareArchive(options: ShareArchiveOptions): void;
export interface ExportImplementationOptions {
    /** New or empty directory to write the artifact's files into. Without it, the artifact is printed as JSON. */
    destination?: string;
}
/**
 * Shows the active artifact in its full form, with the branch, base revision
 * and file inventory of each stage derived from Git, for inspection. Prints
 * one JSON object, or writes the files that publication would store plus any
 * working stage. Changing the written files does not change the artifact.
 * @cli semantic-flow.mjs
 * @command implementation export
 */
export declare function exportImplementation(options?: ExportImplementationOptions): void;
export interface ValidateArtifactOptions {
    /** Validates JSON schemas only and skips semantic and Git validation. The
     * recorded commits must still exist, because the stage inventories that the
     * schemas validate are derived from them. */
    "schema-only"?: true;
    /** Applies the stricter completion and publication validation gate. */
    publish?: true;
}
/**
 * Validates schemas, references, dependencies, artifact state, and Git state.
 * `schema-only` and `publish` are mutually exclusive.
 * @cli semantic-flow.mjs
 * @command implementation validate
 */
export declare function validateArtifact(options?: ValidateArtifactOptions): void;
/**
 * Initializes mutable feedback state for the active semantic implementation.
 * @cli semantic-flow.mjs
 * @command feedback init
 */
export declare function initializeFeedback(): void;
export interface AddFeedbackThreadOptions {
    /** Stable identifier for the open feedback thread. */
    id: string;
    /** Stable identifier for the opening user comment. */
    "comment-id": string;
    /** Opening change instruction or question. */
    body?: string;
    /** Managed attachment IDs from `attachment add`; repeat the option for multiple files. */
    attachments?: string[];
    /** Human-readable label for the anchor. */
    label: string;
    /** Anchor shape, which determines the required conditional fields. */
    "target-kind": FeedbackTargetKind;
    /** Specification identifier for specification and criterion targets. */
    specification?: string;
    /** Criterion identifier for criterion targets. */
    criterion?: string;
    /** Stage identifier for stage, node, insight, file, and line targets. */
    stage?: string;
    /** Change node identifier for a node target. */
    node?: string;
    /** Insight collection name for an insight target. */
    collection?: string;
    /** Insight identifier for an insight target. */
    item?: string;
    /** Repository path for file and line targets. A line target names the file by its path in the stage on both sides, also for a removed line of a renamed file. */
    path?: string;
    /** Diff side for a line target: `old` counts the line in the stage's base, `new` in the stage head. */
    side?: DiffSide;
    /** Positive line number for a line target. */
    line?: string;
    /** Stage responsible for resolving the thread when it differs from the anchor stage; required for specification and criterion targets, which have none. */
    "assigned-stage"?: string;
}
/**
 * Adds an open feedback thread with an opening user comment.
 * Target-specific parameters are required by `target-kind`.
 * @cli semantic-flow.mjs
 * @command feedback thread add
 */
export declare function addFeedbackThread(options: AddFeedbackThreadOptions): void;
export interface AddFeedbackThreadsOptions {
    /** Commits valid items together and emits JSON accepted/rejected indexes; global failures still abort. */
    partial?: true;
    /**
     * One object per thread, with the options of `thread add` as kebab-case keys.
     * In `--input` JSON, give the array itself: `{"threads": [{...}]}`. Only `--threads` on the command line takes it as JSON text.
     */
    threads: readonly object[] | string;
}
/**
 * Adds several feedback threads as one locked and validated mutation.
 * Without `partial`, no thread is kept when any input is invalid.
 * With `partial`, valid inputs commit together and rejected indexes are returned.
 * @cli semantic-flow.mjs
 * @command feedback thread add-batch
 */
export declare function addFeedbackThreads(options: AddFeedbackThreadsOptions): void;
export interface NextFeedbackOptions {
    /** Emits machine-readable JSON instead of text. */
    json?: true;
    /** Omits repeated metadata and reports stale and automatic re-anchoring status, and where a current line thread's line now stands (`currentLine`). Requires `json`. */
    compact?: true;
    /** Claims the returned threads for one round, skipping threads another round is answering. Emits `{claim, claimedElsewhere, stages}`. Requires `json`. */
    claim?: true;
    /** Listening session that owns the claim. Requires `claim`. */
    session?: string;
}
/**
 * Lists open feedback threads awaiting an agent reply, grouped by stage.
 * A thread awaits a reply while a user comment follows the comment its latest
 * agent reply answered.
 * @cli semantic-flow.mjs
 * @command feedback next
 */
export declare function nextFeedback(options?: NextFeedbackOptions): void;
export interface ReplyFeedbackThreadOptions {
    /** Open feedback thread being continued. */
    id: string;
    /** Stable identifier for the new comment. */
    "comment-id": string;
    /** Comment text. */
    body?: string;
    /** Managed attachment IDs from `attachment add`; repeat the option for multiple files. */
    attachments?: string[];
    /** Comment author; defaults to `user`. Implementation agents reply with `agent`. */
    author?: "user" | "agent";
    /** Agent replies only: the round (`claim` from the feedback preflight) this reply belongs to. The reply then answers through the comment that round claimed, even if the round was replaced. */
    claim?: string;
}
/**
 * Appends a comment to an open thread. Replying to a resolved thread reopens
 * it — closing a conversation is always the reviewer's decision. An agent reply
 * records the user comment it answers; comments added while its round ran stay queued.
 * @cli semantic-flow.mjs
 * @command feedback thread reply
 */
export declare function replyFeedbackThread(options: ReplyFeedbackThreadOptions): void;
export interface ReplyFeedbackThreadsOptions {
    /** Commits valid replies together and emits JSON accepted/rejected indexes; global failures still abort. */
    partial?: true;
    /**
     * One object per reply, with the options of `thread reply` as kebab-case keys.
     * In `--input` JSON, give the array itself: `{"replies": [{...}]}`. Only `--replies` on the command line takes it as JSON text.
     */
    replies: readonly object[] | string;
    /** Round for every reply that does not name its own `claim`, except replies with `author: "user"`; a reply that omits `author` is refused. */
    claim?: string;
}
/**
 * Appends several replies as one locked and validated mutation.
 * Without `partial`, no reply is kept when any input is invalid.
 * With `partial`, valid replies commit together and rejected indexes are returned.
 * @cli semantic-flow.mjs
 * @command feedback thread reply-batch
 */
export declare function replyFeedbackThreads(options: ReplyFeedbackThreadsOptions): void;
export interface ResolveFeedbackThreadOptions {
    /** Open feedback thread being resolved. */
    id: string;
    /** Stable identifier for an optional reviewer closing comment. */
    "comment-id"?: string;
    /** Optional reviewer closing note; required with `comment-id`. */
    body?: string;
}
/**
 * Marks an open thread resolved. Resolution is a reviewer decision; the agent
 * never closes a thread. A closing note is optional.
 * @cli semantic-flow.mjs
 * @command feedback thread resolve
 */
export declare function resolveFeedbackThread(options: ResolveFeedbackThreadOptions): void;
export interface ReopenFeedbackThreadOptions {
    /** Resolved feedback thread to reopen. */
    id: string;
}
/**
 * Reopens a resolved thread so the conversation can continue.
 * @cli semantic-flow.mjs
 * @command feedback thread reopen
 */
export declare function reopenFeedbackThread(options: ReopenFeedbackThreadOptions): void;
export interface ValidateFeedbackOptions {
    /** Requires every feedback thread to be resolved. */
    "require-resolved"?: true;
}
/**
 * Validates feedback schemas, targets, stage snapshots, and thread states.
 * @cli semantic-flow.mjs
 * @command feedback validate
 */
export declare function validateFeedback(options?: ValidateFeedbackOptions): void;
export interface AddAttachmentOptions {
    /** Local file to copy into this review (maximum 20 MiB). */
    file: string;
    /** Media type; defaults to application/octet-stream; raster images are detected. */
    "media-type"?: string;
}
/** Stores a local context file and emits its metadata and resolvable localPath as JSON.
 * @cli semantic-flow.mjs
 * @command feedback attachment add
 */
export declare function addAttachment(options: AddAttachmentOptions): void;
export interface ShowAttachmentOptions {
    /** Managed attachment identity within this review. */
    id: string;
}
/** Resolves a managed attachment to metadata and a localPath for agent access.
 * @cli semantic-flow.mjs
 * @command feedback attachment show
 */
export declare function showAttachment(options: ShowAttachmentOptions): void;
export interface AskReviewerOptions {
    /** Stable request identifier; repeating identical content is a no-op. */
    id: string;
    /** Plain-language question about a problem that is not about one feedback thread. */
    body: string;
    /** Optional answer the reviewer can pick; repeat for up to six choices. The reviewer can always write a different answer. */
    choice?: string[];
    /** Feedback round (`claim`) this question belongs to. Required while an agent listens to the review; refused once another agent took the round over. */
    claim?: string;
}
/** Shows a question in the viewer. The answer is returned in `responses` by the next `semantic-flow feedback` call.
 * @cli semantic-flow.mjs
 * @command feedback agent ask
 */
export declare function askReviewer(options: AskReviewerOptions): void;
export interface ReportAgentProgressOptions {
    /** Short description of the running round's current work, shown in the viewer. */
    body: string;
    /** Feedback round (`claim`) whose work this describes. Required while an agent listens to the review; refused once another agent took the round over. */
    claim?: string;
}
/** Updates the progress note of the feedback round in progress.
 * @cli semantic-flow.mjs
 * @command feedback agent progress
 */
export declare function reportAgentProgress(options: ReportAgentProgressOptions): void;
export interface SelectSemanticFlowImplementationOptions {
    /** Repository or worktree used to discover linked semantic implementation artifacts. */
    project?: string;
    /** Selects one artifact by its implementation ID when several linked worktrees contain implementations. */
    "implementation-id"?: string;
}
export interface InspectSemanticFlowOptions {
    /** Repository or worktree used to discover linked semantic implementation artifacts. */
    project?: string;
    /** Selects one artifact by its implementation ID when several linked worktrees contain implementations. */
    "implementation-id"?: string;
    /** Emits machine-readable repository, candidate, and selected artifact details, including each candidate's user-local feedbackDirectory. */
    json?: true;
}
/**
 * Finds semantic implementation artifacts in the selected repository and its linked worktrees.
 * This command does not fail when no artifact exists.
 * @cli semantic-flow.mjs
 * @command inspect
 */
export declare function inspectSemanticFlow(options?: InspectSemanticFlowOptions): void;
export interface ValidateSemanticFlowOptions {
    /** Includes the validated local branch chain without another validation call. */
    stack?: true;
    /** Emits the validated worktree, stage revisions, and working stage IDs as JSON. */
    json?: true;
    /** Repository or worktree used to discover linked semantic implementation artifacts. */
    project?: string;
    /** Selects one artifact by its implementation ID when several linked worktrees contain implementations. */
    "implementation-id"?: string;
    /** Applies the stricter artifact publication validation gate. */
    publish?: true;
}
/**
 * Resolves one active artifact, validates it, and validates feedback when present.
 * @cli semantic-flow.mjs
 * @command validate
 */
export declare function validateSemanticFlow(options?: ValidateSemanticFlowOptions): void;
export interface SemanticFlowStatusOptions {
    /** Repository or worktree used to discover linked semantic implementation artifacts. */
    project?: string;
    /** Selects one artifact by its implementation ID when several linked worktrees contain implementations. */
    "implementation-id"?: string;
    /** Emits the complete machine-readable status snapshot. */
    json?: true;
}
/**
 * Reports lifecycle state, criterion coverage, evidence, feedback, metadata,
 * and validation results for one active semantic implementation.
 * @cli semantic-flow.mjs
 * @command status
 */
export declare function semanticFlowStatus(options?: SemanticFlowStatusOptions): void;
export interface ReviewSemanticFlowOptions {
    /** Repository used to discover the branch's remote. */
    project?: string;
    /** Selects a local implementation; mutually exclusive with branch. */
    "implementation-id"?: string;
    /** Reviews a remote branch in private local storage, with personal notes only. Accepts remote/branch. */
    branch?: string;
}
/**
 * Resolves one active artifact or remote branch and launches its local review viewer.
 * @cli semantic-flow.mjs
 * @command review
 */
export declare function reviewSemanticFlow(options?: ReviewSemanticFlowOptions): void;
export interface SemanticFlowFeedbackOptions {
    /** Repository or worktree used to discover linked semantic implementation artifacts. */
    project?: string;
    /** Selects one artifact by its implementation ID when several linked worktrees contain implementations. */
    "implementation-id"?: string;
    /** Emits a compact machine-readable preflight and pending-feedback snapshot. */
    json?: true;
    /** Listens for the next feedback round instead of returning immediately. Requires `json`. */
    wait?: true;
    /** Continues the listening session returned by an earlier wait; omit to start a new session. Requires `wait`. */
    session?: string;
    /** Maximum seconds to wait before returning `timedOut` (default 540). Requires `wait`. */
    timeout?: string;
}
/**
 * Resolves one active artifact, automatically restacks a clean finalized stack
 * after its target branch advances, validates it, and lists feedback awaiting
 * an agent reply. The result also reports the artifact worktree and local
 * changes. Returned threads are claimed for this round (`claim`); threads
 * another round is answering are counted in `claimedElsewhere`. Answers to
 * `agent ask` questions are returned in `responses`.
 *
 * With `wait`, it heartbeats as the review's listening agent and returns when
 * feedback arrives, a question is answered, the session stops (`stopped` with
 * `reason`), or the timeout passes (`timedOut`). Every result includes `session`.
 * A round's result also has `leftoverWork`: null, or the work the implementation
 * does not record that an earlier round or the reviewer left. `movedStages`
 * lists, in stage order, each finalized stage whose branch has commits after its
 * recorded head (`stageId`, `branch`,
 * `recordedHead`, `head`); `pendingRestack` is null or the `stageId` and
 * `worktree` of a restack stopped at a conflict. The round's `stages` still show
 * the recorded heads. While leftover work exists the target branch is not
 * restacked, and no other validation failure is reported this way. While another
 * round runs, the wait keeps listening instead, since the work may be that round's.
 * A wait with `session` first validates the work of the round it finished, apart
 * from an advanced target, and fails on it, keeping the session; while another
 * round runs, it accepts unrecorded work, which may be that round's.
 * @cli semantic-flow.mjs
 * @command feedback
 */
export declare function semanticFlowFeedback(options?: SemanticFlowFeedbackOptions): void;
export interface SyncSemanticFlowOptions {
    /** Repository or worktree used to discover linked semantic implementation artifacts. */
    project?: string;
    /** Selects one artifact by its implementation ID when several linked worktrees contain implementations. */
    "implementation-id"?: string;
    /** Uses the current local target head without fetching or requiring an upstream. */
    local?: true;
    /** Emits target revisions, restacked stages, checkout, and pending feedback anchors as JSON. */
    json?: true;
}
/**
 * Fetches the recorded target branch's configured upstream, fast-forwards the
 * local target, and restacks a clean finalized implementation. Preserves a
 * locally ahead target, rejects divergence, and refreshes pending feedback
 * anchors without replying. Application tests remain the agent's responsibility.
 * @cli semantic-flow.mjs
 * @command sync
 */
export declare function syncSemanticFlow(options?: SyncSemanticFlowOptions): void;
export interface RefreshTargetOptions {
    /** Repository or worktree whose branch is refreshed; defaults to the current directory. */
    project?: string;
    /** Local target branch that new work will start from. */
    "target-branch": string;
    /** Emits the previous and current target revisions and the upstream as JSON. */
    json?: true;
}
/**
 * Before new work, fetches the target branch's configured upstream and
 * fast-forwards the local branch, through its checkout when one exists.
 * Preserves a locally ahead target, rejects divergence and a dirty target
 * checkout, and reports `upstream: null` when the branch has no upstream.
 * @cli semantic-flow.mjs
 * @command refresh-target
 */
export declare function refreshTarget(options: RefreshTargetOptions): void;
export interface SemanticFlowVersionOptions {
    /** Emits machine-readable installed skill and format versions. */
    json?: true;
}
/**
 * Reports the installed skill, artifact format, and feedback format versions.
 * @cli semantic-flow.mjs
 * @command version
 */
export declare function semanticFlowVersion(options?: SemanticFlowVersionOptions): void;
export interface UpdateSemanticFlowOptions {
    /** Installs a particular published version, normal or prerelease, instead of the latest release. */
    version?: string;
    /** Allows an explicit --version to replace a newer installation for recovery. */
    "allow-downgrade"?: true;
    /** Includes prereleases when choosing the newest release; never with --source. */
    prerelease?: true;
    /** Explicit contributor mode: maintained semantic-code-review source repository. */
    source?: string;
    /** Builds the current source checkout without pulling; requires explicit approval for questionable source state. */
    "use-current-source"?: true;
}
/**
 * Installs a verified GitHub release, or builds an explicitly selected contributor source.
 * Replaces the installed skill without changing target repository artifacts.
 * Restarts a matching running viewer at the same URL without opening another tab.
 * @cli semantic-flow.mjs
 * @command update
 */
export declare function updateSemanticFlow(options?: UpdateSemanticFlowOptions): void;
export interface PrepareSemanticFlowOptions {
    /** Emits the prepared worktree and validated stack as JSON. */
    json?: true;
    /** Repository or artifact worktree; defaults to the current repository. */
    project?: string;
    /** Selects an implementation across linked worktrees. */
    "implementation-id"?: string;
    /** Optional cumulative branch; omit to prepare the existing stage stack. */
    branch?: string;
}
/** Validates artifact and resolved feedback once, publishes metadata, and prepares local refs.
 * @cli semantic-flow.mjs
 * @command prepare
 */
export declare function prepareSemanticFlow(options?: PrepareSemanticFlowOptions): void;
export interface ArchiveSemanticFlowOptions {
    /** Repository or artifact worktree; defaults to the current repository. */
    project?: string;
    /** Selects an implementation across linked worktrees. */
    "implementation-id"?: string;
    /** The commit, or the range `<base>..<head>`, that landed the work, as the reviewer supplied it. */
    landed?: string;
    /** Emits the archived implementation, its landing record and validated stack as JSON. */
    json?: true;
}
/** Validates the artifact and resolved feedback, then archives it under its archive ref with a landing record. Never touches the target branch.
 * @cli semantic-flow.mjs
 * @command archive
 */
export declare function archiveSemanticFlow(options?: ArchiveSemanticFlowOptions): void;
