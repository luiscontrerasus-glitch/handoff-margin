import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

const fixtureDirectory = new URL('../benchmark/fixtures/', import.meta.url);
const fixtureFiles = (await readdir(fixtureDirectory)).filter((name) => name.endsWith('.json'));
assert(fixtureFiles.length > 0, 'Expected at least one benchmark fixture');

let evidenceCount = 0;
for (const file of fixtureFiles.sort()) {
  const fixture = JSON.parse(await readFile(new URL(file, fixtureDirectory), 'utf8'));
  const documents = new Map(fixture.documents.map((document) => [document.id, document]));
  const tasks = new Map(fixture.tasks.map((task) => [task.id, task]));

  assert.equal(documents.size, fixture.documents.length, `${file}: duplicate document IDs`);
  assert.equal(tasks.size, fixture.tasks.length, `${file}: duplicate task IDs`);

  for (const document of documents.values()) {
    const blockIds = new Set(document.blocks.map((block) => block.id));
    assert.equal(blockIds.size, document.blocks.length, `${file}: duplicate blocks in ${document.id}`);
  }

  for (const finding of fixture.findings) {
    assert(tasks.has(finding.taskId), `${file}: finding ${finding.id} points to an unknown task`);
  }

  for (const record of [...fixture.tasks, ...fixture.findings]) {
    assert(record.evidence.length > 0, `${file}: missing evidence for ${record.id}`);

    for (const span of record.evidence) {
      const label = `${file}: ${record.id} / ${span.documentId} / ${span.blockId}`;
      const block = documents.get(span.documentId)?.blocks.find((item) => item.id === span.blockId);
      assert(block, `${label}: unknown source block`);
      assert.equal(span.page, block.page, `${label}: source page mismatch`);
      assert(Number.isInteger(span.start) && Number.isInteger(span.end), `${label}: non-integer range`);
      assert(span.start >= 0 && span.start < span.end, `${label}: empty or invalid range`);
      assert(span.end <= block.text.length, `${label}: range exceeds source text`);
      assert.equal(block.text.slice(span.start, span.end), span.quote, `${label}: quote mismatch`);
      evidenceCount += 1;
    }
  }
}

console.log(`Checked ${evidenceCount} evidence ranges across ${fixtureFiles.length} fixture(s).`);
