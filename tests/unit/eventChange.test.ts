import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { changeMail, changedItemLabel, eventChanges } from '../../web/src/lib/eventChange';
import type { EventDoc, EventInput } from '../../web/src/lib/events';

const start = new Date('2026-12-05T10:00:00+09:00');
const end = new Date('2026-12-05T12:00:00+09:00');
const saved: EventDoc = {
  id: 'ev1',
  title: '冬の勉強会',
  body: '',
  startAt: Timestamp.fromDate(start),
  endAt: Timestamp.fromDate(end),
  deadlineAt: Timestamp.fromDate(start),
  venue: '中部公民館',
  address: '奈良市三条本町',
  online: false,
  capacity: 10,
  published: true,
  cancelled: false,
  registrationCount: 3,
  createdAt: null,
  updatedAt: null,
};
const input: EventInput = {
  title: '冬の勉強会',
  body: '',
  startAt: start,
  endAt: end,
  deadlineAt: null,
  venue: '中部公民館',
  address: '奈良市三条本町',
  online: false,
  onlineAccess: '',
  capacity: 10,
  published: true,
  cancelled: false,
};
const url = 'https://example.github.io/events/events/ev1';

describe('イベントの変更の見つけ方', () => {
  it('申込者に関わる項目が変わっていなければ、何もない', () => {
    expect(eventChanges(saved, '', input)).toEqual([]);
    // タイトル・本文・定員の変更は知らせない
    expect(eventChanges(saved, '', { ...input, title: '別', body: '本文', capacity: 20 })).toEqual([]);
  });

  it('日時・締切・会場・住所の変更を見つける', () => {
    const later = new Date(start.getTime() + 60 * 60 * 1000);
    expect(eventChanges(saved, '', { ...input, startAt: later, endAt: new Date(end.getTime() + 3600000) })).toEqual([
      'date',
      'deadline',
    ]);
    expect(eventChanges(saved, '', { ...input, deadlineAt: new Date(start.getTime() - 86400000) })).toEqual(['deadline']);
    expect(eventChanges(saved, '', { ...input, venue: '西部公民館', address: '奈良市西' })).toEqual(['venue', 'address']);
  });

  it('オンラインに変えたとき、オンラインの接続先を変えたときを見つける', () => {
    const online = { ...input, online: true, venue: 'オンライン', address: '', onlineAccess: 'https://meet.example.com/a' };
    expect(eventChanges(saved, '', online)).toEqual(['online', 'onlineAccess']);
    const savedOnline = { ...saved, online: true, venue: 'オンライン', address: '' };
    expect(eventChanges(savedOnline, 'https://meet.example.com/a', online)).toEqual([]);
    expect(eventChanges(savedOnline, 'https://meet.example.com/a', { ...online, onlineAccess: 'https://meet.example.com/b' })).toEqual([
      'onlineAccess',
    ]);
  });

  it('項目の名前', () => {
    expect(changedItemLabel('date')).toBe('日時');
    expect(changedItemLabel('onlineAccess')).toBe('接続先');
  });
});

describe('変更・中止のメール', () => {
  it('変更のメールに、変わったところと新しい内容、ページの URL を載せる', () => {
    const mail = changeMail({ ...input, venue: '西部公民館' }, ['venue'], url, false);
    expect(mail.subject).toBe('【変更】冬の勉強会');
    expect(mail.body).toContain('変わったところ：会場');
    expect(mail.body).toContain('会場：西部公民館');
    expect(mail.body).toContain('地図：https://www.google.com/maps/search/');
    expect(mail.body).toContain(url);
  });

  it('オンラインの変更のメールには、接続先を載せる', () => {
    const online = { ...input, online: true, venue: 'オンライン', address: '', onlineAccess: 'https://meet.example.com/a' };
    const mail = changeMail(online, ['online', 'onlineAccess'], url, false);
    expect(mail.body).toContain('接続先：\nhttps://meet.example.com/a');
    expect(mail.body).not.toContain('地図：');
  });

  it('中止のメール', () => {
    const mail = changeMail(input, [], url, true);
    expect(mail.subject).toBe('【中止】冬の勉強会');
    expect(mail.body).toContain('中止になりました');
    expect(mail.body).toContain('キャンセルの手続きは要りません');
    expect(mail.body).toContain(url);
  });
});
