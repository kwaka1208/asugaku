import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import type { Registration } from '../../web/src/lib/registrations';
import { rosterCsv, rosterFileName } from '../../web/src/lib/roster';

const reg = (over: Partial<Registration>): Registration => ({
  uid: 'u1',
  realName: '山田 花子',
  nickname: 'はなこ',
  email: 'hanako@example.com',
  createdAt: Timestamp.fromDate(new Date('2026-12-01T09:30:00Z')),
  ...over,
});

describe('名簿', () => {
  it('申込の順に番号を振り、申込日時は日本時間で出す', () => {
    const csv = rosterCsv([
      reg({ comment: '少し遅れます', attended: true, paid: true }),
      reg({ uid: 'u2', realName: '鈴木 一郎', nickname: 'いちろう', email: 'ichiro@example.com', createdAt: null }),
    ]);
    const lines = csv.replace(/^﻿/, '').trimEnd().split('\r\n');
    expect(lines[0]).toBe('番号,名前（本名）,ニックネーム,メールアドレス,申込日時（日本時間）,コメント,出欠,集金');
    expect(lines[1]).toBe('1,山田 花子,はなこ,hanako@example.com,2026-12-01 18:30,少し遅れます,出席,済み');
    expect(lines[2]).toBe('2,鈴木 一郎,いちろう,ichiro@example.com,,,未確認,');
  });

  it('印の欄の見出しは、イベントで決めた名前にする', () => {
    const csv = rosterCsv([reg({ paid: true })], '同意書');
    const lines = csv.replace(/^\uFEFF/, '').trimEnd().split('\r\n');
    expect(lines[0].endsWith(',出欠,同意書')).toBe(true);
    expect(lines[1].endsWith(',済み')).toBe(true);
  });

  it('表計算ソフトで式として動かないようにする', () => {
    const csv = rosterCsv([reg({ comment: '=1+1' })]);
    expect(csv).toContain(",'=1+1,");
  });

  it('ファイル名はイベントの ID から作る', () => {
    expect(rosterFileName('ev1')).toBe('roster-ev1.csv');
  });
});
