import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import {
  copyForm,
  emptyEventForm,
  eventToForm,
  formToInput,
  fromLocalInput,
  toLocalInput,
  withStartAt,
  type EventFormValues,
} from '../../web/src/lib/eventForm';
import type { EventDoc } from '../../web/src/lib/events';

const valid: EventFormValues = {
  ...emptyEventForm,
  title: ' はじめてのプログラミング ',
  body: '持ち物：ノートパソコン',
  startAt: '2026-12-05T10:00',
  endAt: '2026-12-05T12:00',
  venue: '中部公民館',
  capacity: '10',
  published: true,
};

function errorsOf(values: EventFormValues, count = 0): string[] {
  const result = formToInput(values, count);
  return result.ok ? [] : result.errors;
}

describe('日時の変換', () => {
  it('datetime-local の値と Date を行き来できる', () => {
    const date = fromLocalInput('2026-12-05T09:05');
    expect(date).toEqual(new Date(2026, 11, 5, 9, 5));
    expect(toLocalInput(date!)).toBe('2026-12-05T09:05');
  });

  it('形が違う値や、ない日付は null になる', () => {
    expect(fromLocalInput('')).toBeNull();
    expect(fromLocalInput('2026-12-05')).toBeNull();
    expect(fromLocalInput('2026-02-30T10:00')).toBeNull();
  });
});

describe('フォームの値を保存する値にする', () => {
  it('前後の空白を除き、定員を数にする', () => {
    const result = formToInput(valid);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.input.title).toBe('はじめてのプログラミング');
    expect(result.input.capacity).toBe(10);
    expect(result.input.startAt).toEqual(new Date(2026, 11, 5, 10, 0));
    expect(result.input.published).toBe(true);
  });

  it('締切と定員が空なら、締切は null（開始日時）、定員は null（定員なし）になる', () => {
    const result = formToInput({ ...valid, deadlineAt: '', capacity: '' });
    expect(result.ok && result.input.deadlineAt).toBeNull();
    expect(result.ok && result.input.capacity).toBeNull();
  });

  it('必須の項目がないと、それぞれ伝える', () => {
    expect(errorsOf(emptyEventForm)).toEqual([
      'タイトルを入力してください。',
      '会場を入力してください。',
      '開始日時を入力してください。',
      '終了日時を入力してください。',
    ]);
  });

  it('終了が開始以前、締切が開始より後なら受け付けない', () => {
    expect(errorsOf({ ...valid, endAt: valid.startAt })).toEqual(['終了日時は、開始日時より後にしてください。']);
    expect(errorsOf({ ...valid, deadlineAt: '2026-12-05T10:01' })).toEqual(['締切は、開始日時より前にしてください。']);
    expect(errorsOf({ ...valid, deadlineAt: valid.startAt })).toEqual([]);
  });

  it('定員は 1〜10000 の整数だけ受け付ける', () => {
    for (const capacity of ['0', '10001', '1.5', '-1', 'abc']) {
      expect(errorsOf({ ...valid, capacity })).toHaveLength(1);
    }
    expect(errorsOf({ ...valid, capacity: '10000' })).toEqual([]);
  });

  it('編集のとき、定員を今の申込数より少なくできない', () => {
    expect(errorsOf({ ...valid, capacity: '5' }, 5)).toEqual([]);
    expect(errorsOf({ ...valid, capacity: '4' }, 5)).toEqual([
      'すでに 5 人が申し込んでいるため、定員を 5 人より少なくできません。',
    ]);
    expect(errorsOf({ ...valid, capacity: '' }, 5)).toEqual([]);
  });

  it('文字数の上限を超えると受け付けない', () => {
    expect(errorsOf({ ...valid, title: 'あ'.repeat(101) })).toHaveLength(1);
    expect(errorsOf({ ...valid, address: 'あ'.repeat(201) })).toHaveLength(1);
    expect(errorsOf({ ...valid, checkLabel: 'あ'.repeat(21) })).toHaveLength(1);
  });

  it('印を付ける欄の名前は、前後の空白を除く。空でもよい', () => {
    const named = formToInput({ ...valid, checkLabel: ' 同意書 ' });
    expect(named.ok && named.input.checkLabel).toBe('同意書');
    const empty = formToInput(valid);
    expect(empty.ok && empty.input.checkLabel).toBe('');
  });
});

describe('オンライン', () => {
  it('オンラインなら、会場は「オンライン」、住所は空にし、接続先を残す', () => {
    const result = formToInput({ ...valid, venue: '', address: '奈良', online: true, onlineAccess: ' https://meet.example.com/abc ' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.input.venue).toBe('オンライン');
    expect(result.input.address).toBe('');
    expect(result.input.online).toBe(true);
    expect(result.input.onlineAccess).toBe('https://meet.example.com/abc');
  });

  it('オンラインでなければ、接続先は保存しない', () => {
    const result = formToInput({ ...valid, online: false, onlineAccess: 'https://meet.example.com/abc' });
    expect(result.ok && result.input.onlineAccess).toBe('');
  });

  it('接続先は空でもよいが、長すぎると受け付けない', () => {
    expect(errorsOf({ ...valid, online: true, onlineAccess: '' })).toEqual([]);
    expect(errorsOf({ ...valid, online: true, onlineAccess: 'a'.repeat(1001) })).toEqual([
      '接続先は 1000 文字以内にしてください。',
    ]);
  });
});

describe('保存されたイベントを編集フォームの値にする', () => {
  const start = new Date(2026, 11, 5, 10, 0);
  const event: EventDoc = {
    id: 'ev',
    title: 'タイトル',
    body: '',
    startAt: Timestamp.fromDate(start),
    endAt: Timestamp.fromDate(new Date(2026, 11, 5, 12, 0)),
    deadlineAt: Timestamp.fromDate(start),
    venue: '会場',
    address: '',
    online: false,
    capacity: null,
    published: false,
    cancelled: false,
    registrationCount: 0,
    createdAt: null,
    updatedAt: null,
  };

  it('締切が開始日時と同じなら空、定員なしなら空にする', () => {
    const form = eventToForm(event);
    expect(form.deadlineAt).toBe('');
    expect(form.capacity).toBe('');
    expect(form.startAt).toBe('2026-12-05T10:00');
  });

  it('オンラインのイベントは、会場を空にし、読んだ接続先を入れる', () => {
    const form = eventToForm({ ...event, online: true, venue: 'オンライン' }, 'https://meet.example.com/abc');
    expect(form.online).toBe(true);
    expect(form.venue).toBe('');
    expect(form.onlineAccess).toBe('https://meet.example.com/abc');
  });

  it('締切が別なら、その日時を入れる', () => {
    const form = eventToForm({ ...event, deadlineAt: Timestamp.fromDate(new Date(2026, 11, 1, 23, 59)), capacity: 8 });
    expect(form.deadlineAt).toBe('2026-12-01T23:59');
    expect(form.capacity).toBe('8');
  });
});

describe('開始日時を選んだとき', () => {
  it('空から選ぶと時刻を 12:00 にし、終了日時に 2 時間後を入れる', () => {
    const next = withStartAt(emptyEventForm, '2026-12-05T09:37');
    expect(next.startAt).toBe('2026-12-05T12:00');
    expect(next.endAt).toBe('2026-12-05T14:00');
  });

  it('入れてある開始日時を変えたときは、時刻をそのまま使う', () => {
    const next = withStartAt({ ...emptyEventForm, startAt: '2026-12-05T12:00' }, '2026-12-05T10:30');
    expect(next.startAt).toBe('2026-12-05T10:30');
    expect(next.endAt).toBe('2026-12-05T12:30');
  });

  it('終了日時を入れてあれば変えない', () => {
    const next = withStartAt({ ...emptyEventForm, endAt: '2026-12-06T18:00' }, '2026-12-05T09:00');
    expect(next.startAt).toBe('2026-12-05T12:00');
    expect(next.endAt).toBe('2026-12-06T18:00');
  });

  it('2 時間後が翌日になるときも正しく入れる', () => {
    const next = withStartAt({ ...emptyEventForm, startAt: '2026-12-05T12:00' }, '2026-12-31T23:00');
    expect(next.endAt).toBe('2027-01-01T01:00');
  });

  it('開始日時を消したときは、終了日時を入れない', () => {
    const next = withStartAt({ ...emptyEventForm, startAt: '2026-12-05T12:00' }, '');
    expect(next).toEqual(emptyEventForm);
  });
});

describe('イベントの複製', () => {
  const source: EventFormValues = {
    ...valid,
    startAt: '2026-11-07T10:00',
    endAt: '2026-11-07T12:00',
    deadlineAt: '2026-11-06T18:00',
  };

  it('曜日・時刻・長さ・締切までの間隔を保って、開始が今より後になる週まで進め、下書きにする', () => {
    // 11/7（土）の回を、12/2 に複製すると、12/5（土）になる
    const copied = copyForm(source, new Date(2026, 11, 2, 9, 0));
    expect(copied.startAt).toBe('2026-12-05T10:00');
    expect(copied.endAt).toBe('2026-12-05T12:00');
    expect(copied.deadlineAt).toBe('2026-12-04T18:00');
    expect(copied.published).toBe(false);
    expect(copied.title).toBe(source.title);
    expect(copied.venue).toBe(source.venue);
  });

  it('元が先の日付なら、1 週間後にする', () => {
    const copied = copyForm(source, new Date(2026, 10, 1));
    expect(copied.startAt).toBe('2026-11-14T10:00');
  });

  it('進めた締切がもう過ぎていれば、締切を空にする', () => {
    // 12/5（土）10:00 の回の締切は 12/4 18:00。12/4 の 20 時に複製すると締切は過ぎている
    expect(copyForm(source, new Date(2026, 11, 4, 20, 0)).deadlineAt).toBe('');
  });

  it('締切が空なら空のまま', () => {
    expect(copyForm({ ...source, deadlineAt: '' }, new Date(2026, 10, 1)).deadlineAt).toBe('');
  });

  it('月をまたいでも日付を正しく進める', () => {
    const copied = copyForm({ ...source, startAt: '2026-12-26T10:00', endAt: '2026-12-26T12:00', deadlineAt: '' }, new Date(2026, 11, 27));
    expect(copied.startAt).toBe('2027-01-02T10:00');
  });
});
