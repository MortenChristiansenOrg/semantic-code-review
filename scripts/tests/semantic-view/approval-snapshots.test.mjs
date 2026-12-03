import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { beginStage, createRepository, initializeImplementation, organizeStage } from '../helpers/repository.mjs';
import { registerReview, captureReviewContext, captureApprovalSnapshot, captureApprovalSnapshots, compareApprovalSnapshot, createViewerDataSource, patchReviewState, reviewDirectory } from '../../src/semantic-view.ts';

function setup(t) {
  const repo = createRepository(t, 'approved-snapshot-'); initializeImplementation(repo);
  const review = registerReview(repo.root, 'test-implementation', 'Snapshot test');
  return { repo, review, context: captureReviewContext(review.id) };
}
function endpoint(repo, head = repo.git('rev-parse', 'HEAD'), file = 'code.txt') {
  return { stageId: 'stage', nodeId: 'node', path: file, baseRevision: head, headRevision: head, fileRevision: head, ownership: { nodeId: 'node', classification: 'behavior', hunks: [1] } };
}
const change = (key, value, before) => ({ path: ['approvals', key], before: before === undefined ? { present: false } : { present: true, value: before }, after: value === undefined ? { present: false } : { present: true, value } });

test('approved content survives loss of the original Git objects and compares across renames', (t) => {
  const { repo, context } = setup(t);
  const old = repo.commitFile('code.txt', 'approved content\n', 'Original review');
  const blob = repo.git('rev-parse', `${old}:code.txt`);
  const saved = captureApprovalSnapshot(context, endpoint(repo));
  repo.git('checkout', '--orphan', 'replacement'); repo.git('rm', '-rf', '.');
  const current = repo.commitFile('renamed.txt', 'current content\n', 'Restacked review');
  repo.git('branch', '-D', 'main'); repo.git('reflog', 'expire', '--expire=now', '--all'); repo.git('gc', '--prune=now');
  assert.notEqual(repo.result('git', ['cat-file', '-e', blob]).status, 0);
  const next = { ...endpoint(repo, current, 'renamed.txt'), previousPath: 'code.txt', ownership: { nodeId: 'node', classification: 'behavior', hunks: [2] } };
  const diff = compareApprovalSnapshot(context, saved.snapshotId, next);
  assert.deepEqual(diff.lines.filter((line) => line.t !== 'ctx').map(({ t, s }) => [t, s]), [['del', 'approved content'], ['add', 'current content']]);
  assert.equal(diff.approved.path, 'code.txt'); assert.equal(diff.current.path, 'renamed.txt');
  assert.equal(diff.baseChanged, true); assert.equal(diff.ownershipChanged, true);
  assert.throws(() => compareApprovalSnapshot(context, saved.snapshotId, { ...next, nodeId: 'other' }), /another file review/);
  const key = `m:${JSON.stringify(['stage', 'node', 'renamed.txt'])}`;
  patchReviewState(context.reviewId, context.generation, [change(key, { snapshotId: saved.snapshotId })]);
  repo.git('mv', 'renamed.txt', 'third.txt'); repo.git('commit', '-m', 'Second rename');
  const chained = compareApprovalSnapshot(context, saved.snapshotId, { ...endpoint(repo, undefined, 'third.txt'), previousPath: 'renamed.txt' });
  assert.equal(chained.approved.path, 'code.txt'); assert.equal(chained.current.path, 'third.txt');
  assert.throws(() => compareApprovalSnapshot(context, saved.snapshotId, endpoint(repo, undefined, 'unrelated.txt')), /another file review/);
});

test('a batch retains each file as a single capture would, and a file that cannot be read fails alone', (t) => {
  const { repo, context } = setup(t);
  const base = repo.commitFile('old name.txt', 'before\n', 'Base');
  // Enough long paths that listing them takes more than one ls-tree run.
  const many = Array.from({ length: 300 }, (_, i) => `nested/${'long-directory-name-'.repeat(3)}/file-${i}.txt`);
  for (const file of many) fs.mkdirSync(path.join(repo.root, path.dirname(file)), { recursive: true }), fs.writeFileSync(path.join(repo.root, file), `content ${file}\n`);
  repo.git('add', '.'); repo.git('mv', 'old name.txt', 'new name.txt');
  fs.writeFileSync(path.join(repo.root, 'copy.txt'), 'shared\n'); fs.writeFileSync(path.join(repo.root, 'same.txt'), 'shared\n');
  fs.writeFileSync(path.join(repo.root, 'binary.bin'), Buffer.from([0, 1, 2]));
  repo.git('add', '.'); repo.git('commit', '-m', 'Head');
  const head = repo.git('rev-parse', 'HEAD');
  const at = (file, extra = {}) => ({ ...endpoint(repo, head, file), baseRevision: base, ...extra });
  const endpoints = [at('new name.txt', { previousPath: 'old name.txt' }), at('copy.txt'), at('same.txt'), at('binary.bin'), at('absent.txt'),
    at('code.txt', { headRevision: '0'.repeat(40) }), ...many.map((file) => at(file))];
  const results = captureApprovalSnapshots(context, endpoints);
  assert.equal(results.length, endpoints.length);
  assert.match(results[5].error, /0{40}/);
  assert.ok(results.every((result, index) => index === 5 || /^[a-f0-9]{32}$/.test(result.snapshotId)));
  const stored = (result) => JSON.parse(fs.readFileSync(path.join(reviewDirectory(context.reviewId), 'snapshots', result.snapshotId + '.json'), 'utf8'));
  [0, 1, 2, 3, 4, endpoints.length - 1].forEach((index) => {
    const item = endpoints[index], batched = stored(results[index]), single = stored(captureApprovalSnapshot(context, item));
    assert.deepEqual({ ...batched, id: '', createdAt: '' }, { ...single, id: '', createdAt: '' }, item.path);
  });
  assert.equal(stored(results[0]).baseIdentity, `100644 blob ${repo.git('rev-parse', `${base}:old name.txt`)}`);
  assert.equal(Buffer.from(stored(results[2]).content.bytes, 'base64').toString(), 'shared\n');
  assert.equal(stored(results[3]).content.binary, true);
  assert.equal(stored(results[4]).content.exists, false);
  assert.equal(Buffer.from(stored(results.at(-1)).content.bytes, 'base64').toString(), `content ${many.at(-1)}\n`);
});

test('the tree entries a stage diff gave retain each file as reading the trees would', (t) => {
  const repo = createRepository(t, 'approved-known-');
  const lines = (text) => Array.from({ length: 20 }, (_, i) => `${text} ${i}\n`).join('');
  for (const [file, text] of [['modified.txt', 'before\n'], ['old name.txt', lines('moved')], ['script.sh', 'echo\n'], ['gone.txt', 'bye\n']]) repo.write(file, text);
  repo.git('add', '.'); repo.git('commit', '-m', 'Base');
  initializeImplementation(repo); beginStage(repo);
  repo.write('modified.txt', 'after\n'); repo.git('mv', 'old name.txt', 'new name.txt'); repo.write('new name.txt', `${lines('moved')}more\n`);
  repo.write('added.txt', 'new\n'); repo.git('rm', '-q', 'gone.txt'); fs.chmodSync(repo.path('script.sh'), 0o755);
  // Windows checkouts do not record the mode from the file.
  repo.git('add', '.'); repo.git('update-index', '--chmod=+x', 'script.sh');
  repo.git('commit', '-m', 'Stage'); organizeStage(repo); repo.semantic('stage', 'finish', '--id', 'implementation');
  const review = registerReview(repo.root, 'test-implementation', 'Known entries'), context = captureReviewContext(review.id);
  const source = createViewerDataSource(repo.root);
  const [stage] = source.implementationData().stages;
  const endpoints = stage.files.map((file) => ({ stageId: stage.id, nodeId: file.memberships[0].nodeId, path: file.path, previousPath: file.previousPath,
    baseRevision: stage.baseRevision, headRevision: stage.headRevision, fileRevision: file.revision, ownership: file.memberships[0] }));
  const known = endpoints.map((endpoint) => source.knownEntries(endpoint));
  // A deleted file may be a directory at the head, which only its tree says.
  assert.deepEqual(endpoints.map((endpoint, index) => [endpoint.path, Boolean(known[index])]).sort(),
    [['added.txt', true], ['gone.txt', false], ['modified.txt', true], ['new name.txt', true], ['script.sh', true]]);
  assert.equal(endpoints.find((endpoint) => endpoint.path === 'new name.txt').previousPath, 'old name.txt');
  // The diff pairs the file with its previous path only as the stage records it.
  assert.equal(source.knownEntries({ ...endpoints.find((endpoint) => endpoint.path === 'new name.txt'), previousPath: undefined }), undefined);
  const stored = (result) => { const { id, createdAt, ...snapshot } = JSON.parse(fs.readFileSync(path.join(reviewDirectory(context.reviewId), 'snapshots', result.snapshotId + '.json'), 'utf8')); return snapshot; };
  const read = captureApprovalSnapshots(context, endpoints), given = captureApprovalSnapshots(context, endpoints, known);
  assert.deepEqual(given.map(stored), read.map(stored));
  assert.match(given.map(stored).find((snapshot) => snapshot.endpoint.path === 'script.sh').content.mode, /^100755$/);
  // A replacement ref does not change what is retained, as the diff shows the object itself.
  const modified = endpoints.findIndex((endpoint) => endpoint.path === 'modified.txt');
  const original = repo.git('rev-parse', `${stage.headRevision}:modified.txt`);
  repo.write('other.txt', 'replaced\n');
  repo.git('replace', original, repo.git('hash-object', '-w', 'other.txt'));
  const [replacedRead] = captureApprovalSnapshots(context, [endpoints[modified]]), [replacedGiven] = captureApprovalSnapshots(context, [endpoints[modified]], [known[modified]]);
  for (const result of [replacedRead, replacedGiven]) assert.equal(Buffer.from(stored(result).content.bytes, 'base64').toString(), 'after\n');
});

test('a batch retains a path that became a directory, and an unreadable blob fails only its file', (t) => {
  const { repo, context } = setup(t);
  const base = repo.commitFile('config', 'old config\n', 'File');
  repo.git('rm', 'config'); fs.mkdirSync(path.join(repo.root, 'config'));
  fs.writeFileSync(path.join(repo.root, 'config', 'default.txt'), 'default\n');
  fs.writeFileSync(path.join(repo.root, 'broken.txt'), 'this blob is damaged below\n'.repeat(50));
  repo.git('add', '.'); repo.git('commit', '-m', 'Directory');
  const head = repo.git('rev-parse', 'HEAD');
  const at = (file) => ({ ...endpoint(repo, head, file), baseRevision: base });
  const endpoints = [at('config'), at('config/default.txt'), at('broken.txt')];
  const single = captureApprovalSnapshot(context, endpoints[0]);
  // Truncate the loose object: its header still reads, its content does not.
  const blob = repo.git('rev-parse', `${head}:broken.txt`), object = path.join(repo.root, '.git', 'objects', blob.slice(0, 2), blob.slice(2));
  fs.chmodSync(object, 0o644); fs.writeFileSync(object, fs.readFileSync(object).subarray(0, 20));
  const results = captureApprovalSnapshots(context, endpoints);
  const stored = (result) => JSON.parse(fs.readFileSync(path.join(reviewDirectory(context.reviewId), 'snapshots', result.snapshotId + '.json'), 'utf8'));
  assert.deepEqual({ ...stored(results[0]), id: '', createdAt: '' }, { ...stored(single), id: '', createdAt: '' });
  assert.match(stored(results[0]).content.unsupported, /submodules/);
  assert.match(stored(results[0]).baseIdentity, /^100644 blob /);
  assert.equal(Buffer.from(stored(results[1]).content.bytes, 'base64').toString(), 'default\n');
  assert.match(results[2].error, /unavailable/);
});

test('comparisons distinguish added, deleted, empty, and binary file states', (t) => {
  const { repo, context } = setup(t);
  const absent = captureApprovalSnapshot(context, endpoint(repo));
  repo.commitFile('code.txt', '', 'Empty file');
  const empty = compareApprovalSnapshot(context, absent.snapshotId, endpoint(repo), 0, 'changes', 'all');
  assert.equal(empty.approved.exists, false); assert.equal(empty.current.exists, true); assert.deepEqual(empty.lines, []);
  repo.commitFile('code.txt', 'added\n', 'Add content');
  assert.deepEqual(compareApprovalSnapshot(context, absent.snapshotId, endpoint(repo), 0, 'changes', 'all').lines.map((r) => r.t), ['add']);
  const added = captureApprovalSnapshot(context, endpoint(repo));
  repo.git('rm', 'code.txt'); repo.git('commit', '-m', 'Delete file');
  const deleted = compareApprovalSnapshot(context, added.snapshotId, endpoint(repo), 0, 'changes', 'all');
  assert.equal(deleted.current.exists, false); assert.deepEqual(deleted.lines.map((r) => r.t), ['del']);
  repo.commitFile('code.txt', '\0before', 'Binary file');
  const binary = captureApprovalSnapshot(context, endpoint(repo));
  repo.commitFile('code.txt', '\0after', 'Binary changed');
  const comparison = compareApprovalSnapshot(context, binary.snapshotId, endpoint(repo));
  assert.match(comparison.unsupported, /Binary/); assert.notEqual(comparison.approved.sha256, comparison.current.sha256);
});

test('comparison pages preserve all changed rows including source header-like text', (t) => {
  const { repo, context } = setup(t);
  repo.commitFile('code.txt', 'before\n', 'Before');
  const saved = captureApprovalSnapshot(context, endpoint(repo));
  repo.commitFile('code.txt', Array.from({ length: 1805 }, (_, i) => i === 0 ? '++ header-like source' : `line ${i}`).join('\n') + '\n', 'Large change');
  const rows = []; let offset = 0;
  do { const page = compareApprovalSnapshot(context, saved.snapshotId, endpoint(repo), offset, 'changes', 'all'); rows.push(...page.lines); offset = page.nextOffset; } while (offset !== null);
  assert.equal(rows.length, 1806); assert.equal(rows[1].s, '++ header-like source'); assert.equal(rows.at(-1).n, 1805);
});

test('a comparison shows changed line endings whatever core.autocrlf says', (t) => {
  const { repo, context } = setup(t);
  // The line endings are committed as they are.
  repo.git('config', 'core.autocrlf', 'false');
  repo.commitFile('code.txt', 'a\r\nb\r\n', 'Windows line endings');
  const saved = captureApprovalSnapshot(context, endpoint(repo));
  repo.commitFile('code.txt', 'a\nb\n', 'Unix line endings');
  repo.git('config', 'core.autocrlf', 'true');
  const rows = compareApprovalSnapshot(context, saved.snapshotId, endpoint(repo), 0, 'changes', 'all').lines;
  assert.deepEqual(rows.map((row) => [row.t, row.s]), [['del', 'a\r'], ['del', 'b\r'], ['add', 'a'], ['add', 'b']]);
});

test('saving approval removal releases only unreferenced snapshots and rejects missing content', (t) => {
  const { repo, review, context } = setup(t);
  repo.commitFile('code.txt', 'approved\n', 'Approved');
  const saved = captureApprovalSnapshot(context, endpoint(repo));
  const record = { rev: 'one', at: 1, snapshotId: saved.snapshotId };
  patchReviewState(review.id, review.generation, [change('one', record), change('two', record)]);
  const file = path.join(reviewDirectory(review.id), 'snapshots', saved.snapshotId + '.json');
  patchReviewState(review.id, review.generation, [change('one', undefined, record)]); assert.ok(fs.existsSync(file));
  patchReviewState(review.id, review.generation, [change('two', undefined, record)]); assert.equal(fs.existsSync(file), false);
  assert.throws(() => patchReviewState(review.id, review.generation, [change('one', record)]), /Approved content is unavailable/);
});


test('oversized approved and current blobs retain identity without storing misleading content hashes', (t) => {
  const { repo, context } = setup(t);
  repo.commitFile('code.txt', 'small\n', 'Small content');
  const small = captureApprovalSnapshot(context, endpoint(repo));
  const size = 20 * 1024 * 1024 + 1;
  repo.commitFile('code.txt', Buffer.alloc(size, 65), 'Oversized content');
  const largeEndpoint = endpoint(repo), large = captureApprovalSnapshot(context, largeEndpoint);
  const file = path.join(reviewDirectory(context.reviewId), 'snapshots', large.snapshotId + '.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(fs.statSync(file).size < 2000); assert.equal(saved.content.bytes, '');
  assert.equal(saved.content.size, size); assert.equal(saved.content.sha256, null);
  assert.equal(saved.content.objectId, repo.git('rev-parse', 'HEAD:code.txt'));
  const currentLarge = compareApprovalSnapshot(context, small.snapshotId, largeEndpoint);
  assert.match(currentLarge.unsupported, /20 MiB/); assert.equal(currentLarge.current.sha256, null);
  repo.commitFile('code.txt', 'small again\n', 'Small again');
  const approvedLarge = compareApprovalSnapshot(context, large.snapshotId, endpoint(repo));
  assert.match(approvedLarge.unsupported, /20 MiB/); assert.equal(approvedLarge.approved.size, size);
  assert.equal(approvedLarge.approved.sha256, null); assert.match(approvedLarge.current.sha256, /^[a-f0-9]{64}$/);
  // Content beyond what one Git run reads at once is checked before it is read.
  const larger = 33 * 1024 * 1024;
  repo.commitFile('code.txt', Buffer.alloc(larger, 66), 'Content larger than one read');
  const [largest] = captureApprovalSnapshots(context, [endpoint(repo)]);
  const retained = JSON.parse(fs.readFileSync(path.join(reviewDirectory(context.reviewId), 'snapshots', largest.snapshotId + '.json'), 'utf8'));
  assert.equal(retained.content.size, larger); assert.equal(retained.content.bytes, ''); assert.match(retained.content.unsupported, /20 MiB/);
});

test('full-file approval comparisons include unchanged context and reject unknown modes', (t) => {
  const {repo, context} = setup(t);
  const lines = Array.from({length: 30}, (_, i) => `line ${i}`);
  repo.commitFile('code.txt', lines.join('\n') + '\n', 'Before');
  const saved = captureApprovalSnapshot(context, endpoint(repo));
  assert.equal(compareApprovalSnapshot(context, saved.snapshotId, endpoint(repo), 0, 'full').lines.length, 30);
  lines[15] = 'updated line'; repo.commitFile('code.txt', lines.join('\n') + '\n', 'After');
  const changes = compareApprovalSnapshot(context, saved.snapshotId, endpoint(repo));
  assert.ok(!changes.lines.some(row => row.s === 'line 0'));
  const full = compareApprovalSnapshot(context, saved.snapshotId, endpoint(repo), 0, 'full');
  assert.equal(full.lines[0].s, 'line 0'); assert.equal(full.lines.at(-1).s, 'line 29');
  assert.throws(() => compareApprovalSnapshot(context, saved.snapshotId, endpoint(repo), 0, 'unknown'), /Invalid comparison view/);
});


test('base comparisons follow file content across restacks, including existing snapshots', (t) => {
  const { repo, context } = setup(t);
  const base = repo.commitFile('code.txt', 'base content\n', 'Base');
  repo.git('switch', '-c', 'stage');
  const head = repo.commitFile('code.txt', 'approved content\n', 'Stage');
  const approved = { ...endpoint(repo), baseRevision: base };
  const saved = captureApprovalSnapshot(context, approved);
  repo.git('switch', 'main');
  const nextBase = repo.commitFile('unrelated.txt', 'unrelated\n', 'Lower stage update');
  repo.git('switch', 'stage'); repo.git('rebase', 'main');
  assert.notEqual(repo.git('rev-parse', 'HEAD'), head);
  const current = { ...endpoint(repo), baseRevision: nextBase };
  let comparison = compareApprovalSnapshot(context, saved.snapshotId, current);
  assert.equal(comparison.baseChanged, false); assert.deepEqual(comparison.lines, []);
  const file = path.join(reviewDirectory(context.reviewId), 'snapshots', saved.snapshotId + '.json');
  const legacy = JSON.parse(fs.readFileSync(file, 'utf8')); delete legacy.baseIdentity;
  fs.writeFileSync(file, JSON.stringify(legacy));
  assert.equal(compareApprovalSnapshot(context, saved.snapshotId, current).baseChanged, false);
  // A changed base must still be reported even when the approved head is unchanged.
  const changedBase = repo.commitFile('code.txt', 'different base\n', 'Change base content');
  comparison = compareApprovalSnapshot(context, saved.snapshotId, { ...current, baseRevision: changedBase });
  assert.equal(comparison.baseChanged, true); assert.deepEqual(comparison.lines, []);
});

function restackedOntoNewBase(t, approvedStage, targetChange, currentStage) {
  const { repo, context } = setup(t);
  const lines = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
  const text = (edit) => { const next = [...lines]; edit(next); return next.join('\n') + '\n'; };
  const previousBase = repo.commitFile('code.txt', text(() => {}), 'Original base');
  const approvedHead = repo.commitFile('code.txt', text(approvedStage), 'Stage');
  const saved = captureApprovalSnapshot(context, { ...endpoint(repo, approvedHead), baseRevision: previousBase });
  const nextBase = repo.commitFile('code.txt', text(targetChange), 'Target branch advanced');
  const currentHead = repo.commitFile('code.txt', text(currentStage), 'Restacked stage');
  return { context, saved, current: { ...endpoint(repo, currentHead), baseRevision: nextBase } };
}
const changed = (comparison) => comparison.lines.filter((row) => row.t !== 'ctx').map(({ t, s }) => [t, s]);
const stageEdit = (next) => { next[1] = 'stage'; };
const targetEdit = (next) => { next[17] = 'target'; };

test('since-approval comparison attributes target branch edits to the base, not the stage', (t) => {
  const correction = (next) => { stageEdit(next); targetEdit(next); next[9] = 'correction'; };
  const { context, saved, current } = restackedOntoNewBase(t, stageEdit, targetEdit, correction);
  const stage = compareApprovalSnapshot(context, saved.snapshotId, current);
  assert.equal(stage.baseChanged, true); assert.equal(stage.baseChanges, 'excluded');
  assert.deepEqual(changed(stage), [['del', 'line 10'], ['add', 'correction']]);
  // Current line numbers keep feedback anchors valid.
  assert.equal(stage.lines.find((row) => row.t === 'add').n, 10);
  const all = compareApprovalSnapshot(context, saved.snapshotId, current, 0, 'changes', 'all');
  assert.equal(all.baseChanges, 'included');
  assert.deepEqual(changed(all), [['del', 'line 10'], ['add', 'correction'], ['del', 'line 18'], ['add', 'target']]);
  assert.throws(() => compareApprovalSnapshot(context, saved.snapshotId, current, 0, 'changes', 'other'), /Invalid comparison scope/);
});

test('a file changed only by the target branch shows no stage changes in either view', (t) => {
  const restacked = (next) => { stageEdit(next); targetEdit(next); };
  const { context, saved, current } = restackedOntoNewBase(t, stageEdit, targetEdit, restacked);
  const changes = compareApprovalSnapshot(context, saved.snapshotId, current);
  assert.equal(changes.baseChanges, 'excluded'); assert.deepEqual(changes.lines, []);
  const full = compareApprovalSnapshot(context, saved.snapshotId, current, 0, 'full');
  assert.equal(full.baseChanges, 'excluded'); assert.equal(full.lines.length, 20);
  assert.ok(full.lines.every((row) => row.t === 'ctx'));
});

test('overlapping base and stage edits stay whole and are reported as mixed', (t) => {
  const overlap = (next) => { next[1] = 'target'; };
  const resolved = (next) => { next[1] = 'resolved'; };
  const { context, saved, current } = restackedOntoNewBase(t, stageEdit, overlap, resolved);
  const comparison = compareApprovalSnapshot(context, saved.snapshotId, current);
  assert.equal(comparison.baseChanged, true); assert.equal(comparison.baseChanges, 'mixed');
  assert.deepEqual(changed(comparison), [['del', 'stage'], ['add', 'resolved']]);
});

test('an unchanged base reports no base changes', (t) => {
  const { repo, context } = setup(t);
  const base = repo.commitFile('code.txt', 'one\n', 'Base');
  const saved = captureApprovalSnapshot(context, { ...endpoint(repo), baseRevision: base });
  const head = repo.commitFile('code.txt', 'two\n', 'Correction');
  const comparison = compareApprovalSnapshot(context, saved.snapshotId, { ...endpoint(repo, head), baseRevision: base });
  assert.equal(comparison.baseChanged, false); assert.equal(comparison.baseChanges, 'none');
  assert.deepEqual(changed(comparison), [['del', 'one'], ['add', 'two']]);
});

test('a directory at the base path is no file there, so an approval of a file replacing it keeps an unchanged base', (t) => {
  const { repo, context } = setup(t);
  const absent = repo.commitFile('other.txt', 'other\n', 'No code.txt yet');
  repo.commitFile('code.txt/leaf.txt', 'leaf\n', 'A directory named code.txt');
  const directory = repo.git('rev-parse', 'HEAD');
  repo.git('rm', '-r', '--quiet', 'code.txt'); repo.commitFile('code.txt', 'approved content\n', 'Replace the directory with a file');
  const head = repo.git('rev-parse', 'HEAD');
  // Approved while the file was compared from a base without code.txt.
  const saved = captureApprovalSnapshot(context, { ...endpoint(repo, head), baseRevision: absent });
  const comparison = compareApprovalSnapshot(context, saved.snapshotId, { ...endpoint(repo, head), baseRevision: directory });
  assert.equal(comparison.baseChanged, false);
  assert.equal(comparison.baseChanges, 'none');
});
