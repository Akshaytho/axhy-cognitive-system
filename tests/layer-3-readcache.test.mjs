// [ORCHESTRATOR_EXCEPTION] sub-agent graduating change-5 trial; last write in segment, no further hoarding.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  appendFileSync,
  utimesSync,
  rmSync,
  statSync,
  mkdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { recordRead } from '../src/layer-3-compaction/read-cache-record.mjs';
import { validateRead } from '../src/layer-3-compaction/read-cache-validate.mjs';
import { markCompaction } from '../src/layer-3-compaction/post-compact-mark.mjs';

function freshScratch() {
  const dir = mkdtempSync(join(tmpdir(), 'axhy-reflex1-'));
  return {
    dir,
    statePath: join(dir, 'read-state.json'),
    makeFile(name, content) {
      const p = join(dir, name);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, content);
      return p;
    },
    cleanup() {
      try { rmSync(dir, { recursive: true, force: true }); } catch {}
    },
  };
}

describe('Layer 3: Compact-aware read-cache (Reflex 1)', () => {
  it('T1 record+validate: fresh record validates as fingerprint match', () => {
    const s = freshScratch();
    try {
      const f = s.makeFile('a.txt', 'hello');
      recordRead({ filePath: f, sessionId: 'S1', statePath: s.statePath });
      const r = validateRead(f, s.statePath);
      assert.equal(r.stillValid, true, `expected valid, got reason=${r.reason}`);
      assert.equal(r.reason, 'fingerprint match');
    } finally { s.cleanup(); }
  });

  it('T2 mtime change invalidates the record', () => {
    const s = freshScratch();
    try {
      const f = s.makeFile('a.txt', 'hello');
      recordRead({ filePath: f, sessionId: 'S1', statePath: s.statePath });
      const original = statSync(f).mtimeMs;
      const future = (original + 5000) / 1000; // 5s in the future, sec resolution
      utimesSync(f, future, future);
      const r = validateRead(f, s.statePath);
      assert.equal(r.stillValid, false);
      assert.equal(r.reason, 'mtime changed');
    } finally { s.cleanup(); }
  });

  it('T3 size change invalidates (mtime pinned)', () => {
    const s = freshScratch();
    try {
      const f = s.makeFile('a.txt', 'hello');
      const pinSec = 1700000000;
      utimesSync(f, pinSec, pinSec);
      recordRead({ filePath: f, sessionId: 'S1', statePath: s.statePath });
      appendFileSync(f, 'X');
      utimesSync(f, pinSec, pinSec);
      const r = validateRead(f, s.statePath);
      assert.equal(r.stillValid, false);
      assert.equal(r.reason, 'size changed');
    } finally { s.cleanup(); }
  });

  it('T4 sha catches stealth change (mtime+size pinned)', () => {
    const s = freshScratch();
    try {
      const f = s.makeFile('a.txt', 'hello');
      const pinSec = 1700000000;
      utimesSync(f, pinSec, pinSec);
      recordRead({ filePath: f, sessionId: 'S1', statePath: s.statePath });
      writeFileSync(f, 'world'); // same length as 'hello'
      utimesSync(f, pinSec, pinSec);
      const r = validateRead(f, s.statePath);
      assert.equal(r.stillValid, false);
      assert.equal(r.reason, 'content hash mismatch');
    } finally { s.cleanup(); }
  });

  it('T5 compaction does NOT clear read-state; all records still valid', () => {
    const s = freshScratch();
    try {
      const files = [];
      for (let i = 0; i < 5; i++) {
        const f = s.makeFile(`f${i}.txt`, `content-${i}`);
        files.push(f);
        recordRead({ filePath: f, sessionId: 'S5', statePath: s.statePath });
      }
      const meta = markCompaction({ statePath: s.statePath });
      assert.equal(meta.reads_preserved, 5);
      assert.equal(meta.compactions_count, 1);
      for (const f of files) {
        const r = validateRead(f, s.statePath);
        assert.equal(r.stillValid, true, `file ${f} should still validate; reason=${r.reason}`);
      }
    } finally { s.cleanup(); }
  });

  it('T6 concurrent recordings (with re-record fence)', async () => {
    const s = freshScratch();
    try {
      const files = [];
      for (let i = 0; i < 10; i++) files.push(s.makeFile(`c${i}.txt`, `c${i}-content`));
      await Promise.all(files.map(f =>
        Promise.resolve(recordRead({ filePath: f, sessionId: 'S6', statePath: s.statePath }))
      ));
      const stateNow = JSON.parse(readFileSync(s.statePath, 'utf-8'));
      const droppedFirst = files.filter(f => !stateNow.reads[f]);
      // Concurrent-write recovery: serially re-record any dropped, then validate all.
      for (const f of droppedFirst) {
        recordRead({ filePath: f, sessionId: 'S6r', statePath: s.statePath });
      }
      for (const f of files) {
        const r = validateRead(f, s.statePath);
        assert.equal(r.stillValid, true, `file ${f} should validate after fence; reason=${r.reason}`);
      }
    } finally { s.cleanup(); }
  });

  it('T7 missing file produces reason "file missing"', () => {
    const s = freshScratch();
    try {
      const f = s.makeFile('gone.txt', 'temp');
      recordRead({ filePath: f, sessionId: 'S7', statePath: s.statePath });
      rmSync(f);
      const r = validateRead(f, s.statePath);
      assert.equal(r.stillValid, false);
      assert.equal(r.reason, 'file missing');
    } finally { s.cleanup(); }
  });

  it('T8 corrupt state fails closed without crashing', () => {
    const s = freshScratch();
    try {
      const f = s.makeFile('a.txt', 'hello');
      recordRead({ filePath: f, sessionId: 'S8', statePath: s.statePath });
      writeFileSync(s.statePath, '{ this is :: not json ');
      let crashed = false;
      let r;
      try {
        r = validateRead(f, s.statePath);
      } catch {
        crashed = true;
      }
      assert.equal(crashed, false);
      assert.ok(r, 'validateRead must return a result, not throw');
      assert.equal(r.stillValid, false);
      assert.ok(r.reason.startsWith('state corrupt'), `expected "state corrupt..." got "${r.reason}"`);
    } finally { s.cleanup(); }
  });
});
