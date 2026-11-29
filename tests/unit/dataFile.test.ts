import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import {
  DataFileError,
  dataFileName,
  decodeValue,
  encodeValue,
  isDataPath,
  parseDataFile,
  remapOwner,
  sortForImport,
  summarize,
  textToTimestamp,
  timestampToText,
  type DataFile,
} from '../../web/src/lib/dataFile';

function file(overrides: Partial<DataFile> = {}): DataFile {
  return {
    format: 'fireside-data',
    version: 1,
    exportedAt: '2026-11-29T00:00:00.000Z',
    ownerUid: 'old',
    ownerEmail: 'owner@example.com',
    documents: [
      { path: 'group/profile', data: { name: '会', ownerUid: 'old' } },
      { path: 'members/old', data: { uid: 'old', role: 'owner' } },
      { path: 'members/a', data: { uid: 'a', role: 'member' } },
      { path: 'events/e/registrations/old', data: { uid: 'old' } },
      { path: 'events/e', data: { title: 'e' } },
      { path: 'mails/m', data: { createdByUid: 'old', recipients: [{ uid: 'old' }, { uid: 'a' }], deliveredUids: ['old'] } },
    ],
    ...overrides,
  };
}

describe('日時', () => {
  it('ナノ秒まで、文字にして戻せる', () => {
    const t = new Timestamp(1764374400, 123456789);
    expect(timestampToText(t)).toBe('2025-11-29T00:00:00.123456789Z');
    expect(textToTimestamp(timestampToText(t)).isEqual(t)).toBe(true);
    expect(textToTimestamp('2025-11-29T00:00:00Z').isEqual(new Timestamp(1764374400, 0))).toBe(true);
  });

  it('形の違う文字は受け付けない', () => {
    expect(() => textToTimestamp('2025-11-29')).toThrow(DataFileError);
  });
});

describe('値の変換', () => {
  it('入れ子の中の日時も変換し、ほかの値はそのまま', () => {
    const t = new Timestamp(1, 5);
    const value = { a: t, b: [t, 'x', 1, null], c: { d: true } };
    const encoded = encodeValue(value);
    expect(encoded).toEqual({
      a: { $timestamp: '1970-01-01T00:00:01.000000005Z' },
      b: [{ $timestamp: '1970-01-01T00:00:01.000000005Z' }, 'x', 1, null],
      c: { d: true },
    });
    expect(decodeValue(JSON.parse(JSON.stringify(encoded)))).toEqual(value);
  });
});

describe('ファイルの確かめ', () => {
  it('書き出したファイルを受け付ける', () => {
    expect(parseDataFile(JSON.stringify(file())).ownerUid).toBe('old');
  });

  it.each([
    ['JSON でない', 'not json'],
    ['fireside のファイルでない', JSON.stringify({ format: 'other' })],
    ['版が違う', JSON.stringify(file({ version: 2 as 1 }))],
    ['対象でないパスがある', JSON.stringify(file({ documents: [...file().documents, { path: 'group/import', data: {} }] }))],
    ['同じパスが 2 つある', JSON.stringify(file({ documents: [...file().documents, { path: 'members/a', data: {} }] }))],
    ['グループの情報がない', JSON.stringify(file({ documents: file().documents.filter((d) => d.path !== 'group/profile') }))],
    ['特権管理者が合わない', JSON.stringify(file({ ownerUid: 'a' }))],
    [
      '特権管理者が 2 人いる',
      JSON.stringify(file({ documents: [...file().documents, { path: 'members/b', data: { role: 'owner' } }] })),
    ],
  ])('%s ファイルは受け付けない', (_, text) => {
    expect(() => parseDataFile(text)).toThrow(DataFileError);
  });

  it('対象のパス', () => {
    expect(isDataPath('topics/t/replies/r')).toBe(true);
    expect(isDataPath('events/e/private/online')).toBe(true);
    expect(isDataPath('events/e/private/other')).toBe(false);
    expect(isDataPath('relinks/u')).toBe(false);
  });
});

describe('特権管理者の uid の置き換え', () => {
  it('パスと値の中の uid を置き換え、ほかの人の uid はそのまま', () => {
    const docs = remapOwner(file(), 'new');
    expect(docs.map((d) => d.path)).toContain('members/new');
    expect(docs.map((d) => d.path)).toContain('events/e/registrations/new');
    expect(docs.find((d) => d.path === 'mails/m')?.data).toEqual({
      createdByUid: 'new',
      recipients: [{ uid: 'new' }, { uid: 'a' }],
      deliveredUids: ['new'],
    });
    expect(docs.find((d) => d.path === 'group/profile')?.data.ownerUid).toBe('new');
    expect(docs.find((d) => d.path === 'members/a')?.data.uid).toBe('a');
  });

  it('同じ uid なら、何も変えない', () => {
    expect(remapOwner(file(), 'old')).toEqual(file().documents);
  });
});

describe('ほか', () => {
  it('取り込むときは members を先に、サブコレクションを親より後に書く', () => {
    expect(sortForImport(file().documents).map((d) => d.path)).toEqual([
      'group/profile',
      'members/old',
      'members/a',
      'events/e',
      'events/e/registrations/old',
      'mails/m',
    ]);
  });

  it('あらましを数える', () => {
    expect(summarize(file())).toMatchObject({ groupName: '会', members: 2, events: 1, registrations: 1, mails: 1, topics: 0 });
  });

  it('ファイル名', () => {
    expect(dataFileName(new Date(2026, 10, 9))).toBe('fireside-2026-11-09.json');
  });
});
