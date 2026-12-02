import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import {
  attendanceRate,
  csvFileName,
  detailsCsv,
  eventsCsv,
  membersCsv,
  summarize,
  toCsv,
  type AttendanceRecord,
} from '../../web/src/lib/attendance';
import type { EventDoc } from '../../web/src/lib/events';
import type { Member } from '../../web/src/lib/membership';

const now = new Date('2026-12-02T12:00:00+09:00');
const at = (iso: string) => Timestamp.fromDate(new Date(iso));

function event(id: string, start: string): EventDoc {
  return {
    id,
    title: `${id} の会`,
    body: '',
    startAt: at(start),
    endAt: Timestamp.fromMillis(at(start).toMillis() + 3600_000),
    deadlineAt: at(start),
    venue: '公民館',
    address: '',
    online: false,
    capacity: null,
    published: true,
    registrationCount: 0,
    createdAt: null,
    updatedAt: null,
  } as unknown as EventDoc;
}

function member(uid: string, realName: string): Member {
  return { uid, role: 'member', realName, nickname: uid, email: `${uid}@example.com`, joinedAt: null } as unknown as Member;
}

const rec = (eventId: string, uid: string, attended: boolean | null, realName = `${uid} 本名`): AttendanceRecord => ({
  eventId,
  uid,
  realName,
  nickname: uid,
  email: `${uid}@example.com`,
  attended,
});

const events = [
  event('old', '2026-06-01T10:00:00+09:00'),
  event('e1', '2026-11-01T10:00:00+09:00'),
  event('e2', '2026-11-20T10:00:00+09:00'),
  event('future', '2026-12-10T10:00:00+09:00'),
];
const members = [member('alice', '山田 花子'), member('bob', '鈴木 太郎'), member('carol', '田中 みどり')];
const records = [
  rec('old', 'alice', true),
  rec('e1', 'alice', true),
  rec('e2', 'alice', false),
  rec('e1', 'bob', null),
  rec('e2', 'bob', true),
  rec('e1', 'gone', true, '佐藤 退会'),
  rec('future', 'alice', null),
];

describe('出欠の集計', () => {
  it('開始日時を過ぎたイベントだけを、メンバーごと・イベントごとに数える', () => {
    const s = summarize(events, records, members, now);
    expect(s.events.map((e) => e.event.id)).toEqual(['e2', 'e1', 'old']);
    const e1 = s.events.find((e) => e.event.id === 'e1')!;
    expect(e1).toMatchObject({ registered: 3, attended: 2, absent: 0, unchecked: 1 });
    const alice = s.members.find((m) => m.uid === 'alice')!;
    expect(alice).toMatchObject({ registered: 3, attended: 2, absent: 1, unchecked: 0, former: false });
  });

  it('申込のないメンバーも 0 件で並べ、もうメンバーでない人は最後に、申込の名前で出す', () => {
    const s = summarize(events, records, members, now);
    expect(s.members.map((m) => m.uid)).toEqual(['alice', 'bob', 'carol', 'gone']);
    expect(s.members.at(-1)).toMatchObject({ realName: '佐藤 退会', former: true, attended: 1 });
    expect(s.members.find((m) => m.uid === 'carol')).toMatchObject({ registered: 0 });
  });

  it('期間で絞り込める', () => {
    const s = summarize(events, records, members, now, new Date('2026-10-01T00:00:00+09:00'));
    expect(s.events.map((e) => e.event.id)).toEqual(['e2', 'e1']);
    expect(s.members.find((m) => m.uid === 'alice')).toMatchObject({ registered: 2, attended: 1 });
  });

  it('出席率は、出席 ÷（出席＋欠席）。どちらもなければ出さない', () => {
    expect(attendanceRate({ registered: 4, attended: 3, absent: 1, unchecked: 0 })).toBe(0.75);
    expect(attendanceRate({ registered: 2, attended: 0, absent: 0, unchecked: 2 })).toBeNull();
  });
});

describe('CSV', () => {
  it('BOM を付け、CRLF で区切り、カンマ・改行・引用符を含む値を囲む', () => {
    expect(toCsv([['a,b', 'c"d', 'e\nf', 1]])).toBe('﻿"a,b","c""d","e\nf",1\r\n');
  });

  it('式として動く値の前に \' を付ける', () => {
    expect(toCsv([['=SUM(A1)', '+1', '-x', '@a', 'ok']])).toBe("﻿'=SUM(A1),'+1,'-x,'@a,ok\r\n");
  });

  it('メンバーごと・イベントごと・出欠の一覧を書き出す', () => {
    const s = summarize(events, records, members, now);
    const m = membersCsv(s).split('\r\n');
    expect(m[0]).toBe('﻿名前（本名）,ニックネーム,メールアドレス,申込,出席,欠席,未確認,出席率,備考');
    expect(m[1]).toBe('山田 花子,alice,alice@example.com,3,2,1,0,67%,');
    expect(m).toContain('佐藤 退会,gone,gone@example.com,1,1,0,0,100%,退会・削除済み');
    expect(m).toContain('田中 みどり,carol,carol@example.com,0,0,0,0,,');
    expect(eventsCsv(s).split('\r\n')[1]).toBe('2026-11-20,e2 の会,2,1,1,0,50%');
    const d = detailsCsv(s).split('\r\n');
    expect(d[0]).toBe('﻿日付,イベント,名前（本名）,ニックネーム,メールアドレス,出欠');
    expect(d).toContain('2026-11-01,e1 の会,鈴木 太郎,bob,bob@example.com,未確認');
  });

  it('ファイル名に日本時間の日付を入れる', () => {
    expect(csvFileName('members', new Date('2026-12-01T20:00:00Z'))).toBe('attendance-members-20261202.csv');
  });
});
