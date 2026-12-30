import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { compareLessonNumbers, numberFromName, parseLessonNumber, stripNumberPrefix, uploadNumber } from '../lessonNumber';
import { validateManifest } from '../lessonFormat';
import { parseLessonUpload } from '../lessonPackage';
import { buildLessonTree } from '../lessonTree';

describe('parseLessonNumber', () => {
  it('accepts 1–4 parts and drops leading zeros', () => {
    expect(parseLessonNumber('1.1')).toBe('1.1');
    expect(parseLessonNumber(' 01.02 ')).toBe('1.2');
    expect(parseLessonNumber('3.10')).toBe('3.10');
    expect(parseLessonNumber(7)).toBe('7');
    expect(parseLessonNumber('1.2.3.4')).toBe('1.2.3.4');
  });
  it('refuses anything else', () => {
    for (const v of ['', '1.', '.1', '1..2', '1.a', '1.2.3.4.5', '1234.1', '1,1', null, undefined]) expect(parseLessonNumber(v)).toBeNull();
  });
});

describe('numberFromName', () => {
  it('reads a number at the start of a file or folder name', () => {
    expect(numberFromName('1.1 איך מחשב חושב.zip')).toBe('1.1');
    expect(numberFromName('3.10_nested-loops.html')).toBe('3.10');
    expect(numberFromName('2.4-and-or/')).toBe('2.4');
    expect(numberFromName('lessons/1.11.html')).toBe('1.11');
    expect(numberFromName('folder/4.2 פעולות/')).toBe('4.2');
  });
  it('needs a dot and a separator after it', () => {
    expect(numberFromName('2026 lessons.zip')).toBeNull();
    expect(numberFromName('lesson-1.2.html')).toBeNull();
    expect(numberFromName('index.html')).toBeNull();
    expect(numberFromName('1.2abc.html')).toBeNull();
  });
});

describe('stripNumberPrefix', () => {
  it('drops a leading copy of the same number only', () => {
    expect(stripNumberPrefix('1.1 איך מחשב חושב?', '1.1')).toBe('איך מחשב חושב?');
    expect(stripNumberPrefix('1.1 - איך מחשב חושב?', '1.1')).toBe('איך מחשב חושב?');
    expect(stripNumberPrefix('1.2 משהו', '1.1')).toBe('1.2 משהו');
    expect(stripNumberPrefix('איך מחשב חושב?', '1.1')).toBe('איך מחשב חושב?');
    expect(stripNumberPrefix('1.1', '1.1')).toBe('1.1');
  });
});

describe('uploadNumber', () => {
  it('manifest first, then names, then title', () => {
    expect(uploadNumber({ manifest: { lessonNumber: '2.3' }, names: ['1.1 x.zip'], title: '4.4 y' })).toEqual({ number: '2.3', from: 'manifest' });
    expect(uploadNumber({ manifest: {}, names: ['1.1 x.zip', 'index.html'], title: '4.4 y' })).toEqual({ number: '1.1', from: 'name' });
    expect(uploadNumber({ manifest: null, names: ['x.zip'], title: '4.4 y' })).toEqual({ number: '4.4', from: 'title' });
    expect(uploadNumber({ manifest: null, names: ['x.zip'], title: 'y' })).toEqual({ number: null, from: null });
  });
});

describe('compareLessonNumbers', () => {
  it('sorts part by part, unnumbered last', () => {
    const list = ['1.10', null, '2.1', '1.9', '1.1', '1', '1.11'];
    expect([...list].sort(compareLessonNumbers)).toEqual(['1', '1.1', '1.9', '1.10', '1.11', '2.1', null]);
  });
});

describe('manifest lessonNumber', () => {
  it('kept when valid, a note (not an error) when not', () => {
    expect(validateManifest({ lessonNumber: '1.10' })).toMatchObject({ manifest: { lessonNumber: '1.10' }, problems: [], notes: [] });
    expect(validateManifest({ lessonNumber: 'abc' })).toMatchObject({ problems: [], notes: ['manifest_lesson_number'] });
    expect(validateManifest({ lessonNumber: 'abc' }).manifest.lessonNumber).toBeUndefined();
  });
});

const page = (title, manifest) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${manifest ? `<script type="application/json" id="hevanti-manifest">${JSON.stringify(manifest)}</script>` : ''}</head><body><p>x</p></body></html>`;
const zipOf = async (name, parts) => {
  const zip = new JSZip();
  for (const [k, v] of Object.entries(parts)) zip.file(k, v);
  return new File([await zip.generateAsync({ type: 'uint8array' })], name);
};

describe('upload reads the number', () => {
  it('from the HTML file name, into the stored manifest; the title stays as written', async () => {
    const [r] = await parseLessonUpload(new File([page('איך מחשב חושב?', { lessonId: 'cs-1-1' })], '1.1 איך מחשב חושב.html'));
    expect(r.ok).toBe(true);
    expect(r.lessonNumber).toBe('1.1');
    expect(r.manifest.lessonNumber).toBe('1.1');
    expect(r.title).toBe('איך מחשב חושב?');
  });
  it('from the manifest before the name', async () => {
    const [r] = await parseLessonUpload(new File([page('x', { lessonId: 'cs-2-3', lessonNumber: '2.3' })], '9.9 x.html'));
    expect(r.lessonNumber).toBe('2.3');
  });
  it('a title "1.4 משתנים" gives 1.4 and the title loses the copy; the key comes from the full title as before', async () => {
    const [r] = await parseLessonUpload(new File([page('1.4 משתנים')], 'lesson.html'));
    expect(r.lessonNumber).toBe('1.4');
    expect(r.title).toBe('משתנים');
    expect(r.lessonKey).toBe('1-4-משתנים');
  });
  it('a ZIP with several numbered files: each lesson its own number', async () => {
    const res = await parseLessonUpload(await zipOf('ch1.zip', {
      '1.1 algorithms.html': page('איך מחשב חושב?', { lessonId: 'cs-a' }),
      '1.2 first.html': page('התוכנית הראשונה שלי', { lessonId: 'cs-b' }),
    }));
    expect(res.map((r) => r.lessonNumber)).toEqual(['1.1', '1.2']);
  });
  it('no number anywhere: none, and the manifest has no lessonNumber', async () => {
    const [r] = await parseLessonUpload(new File([page('x', { lessonId: 'cs-z' })], 'x.html'));
    expect(r.lessonNumber).toBeNull();
    expect(r.manifest.lessonNumber).toBeUndefined();
  });
  it('a bad manifest number is a warning, the lesson still uploads (number from the name)', async () => {
    const [r] = await parseLessonUpload(new File([page('x', { lessonId: 'cs-y', lessonNumber: 'one' })], '3.2 x.html'));
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain('manifest_lesson_number');
    expect(r.lessonNumber).toBe('3.2');
  });
});

describe('tree order', () => {
  it('within a topic: by number, then unnumbered oldest first', () => {
    const topics = [{ id: 'U', parent_id: null, title: 'U', position: 1, is_archived: false }];
    const L = (id, n, created_at) => ({ id, title: id, topicIds: ['U'], lesson_number: n, created_at });
    const tree = buildLessonTree(topics, [L('a', '1.10', '2026-01-01'), L('b', null, '2026-01-02'), L('c', '1.2', '2026-01-03'), L('d', '1.9', '2026-01-04'), L('e', null, '2026-01-01')]);
    expect(tree.units[0].lessons.map((l) => l.id)).toEqual(['c', 'd', 'a', 'e', 'b']);
  });
});
