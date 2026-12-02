import { describe, expect, it } from 'vitest';
import { googleCalendarUrl, icsFileName, icsText, locationText, mapUrl, utcStamp } from '../../web/src/lib/calendar';

const event = {
  id: 'ev1',
  title: '冬の勉強会, 第2回; 持ち物あり',
  startAt: new Date('2026-12-05T10:00:00+09:00'),
  endAt: new Date('2026-12-05T12:30:00+09:00'),
  venue: '中部公民館',
  address: '奈良市三条本町',
};
const url = 'https://example.github.io/events/events/ev1';

describe('カレンダー', () => {
  it('日時を UTC の形にする', () => {
    expect(utcStamp(event.startAt)).toBe('20261205T010000Z');
    expect(utcStamp(event.endAt)).toBe('20261205T033000Z');
  });

  it('場所は、会場と住所をつなぐ。住所がなければ会場だけ', () => {
    expect(locationText(event)).toBe('中部公民館 奈良市三条本町');
    expect(locationText({ venue: 'オンライン', address: '' })).toBe('オンライン');
  });

  it('.ics に、日時・場所・ページの URL を入れ、記号を逃がす', () => {
    const folded = icsText(event, url, 'example.github.io', new Date('2026-12-01T00:00:00Z'));
    // 長い行は折り返してあるので、ほどいてから確かめる
    const ics = folded.replace(/\r\n /g, '');
    const lines = ics.split('\r\n');
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(ics).toContain('UID:ev1@example.github.io');
    expect(ics).toContain('DTSTAMP:20261201T000000Z');
    expect(ics).toContain('DTSTART:20261205T010000Z');
    expect(ics).toContain('DTEND:20261205T033000Z');
    expect(ics).toContain('SUMMARY:冬の勉強会\\, 第2回\\; 持ち物あり');
    expect(ics).toContain('LOCATION:中部公民館 奈良市三条本町');
    expect(ics).toContain(`URL:${url}`);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('.ics の長い行は 75 バイトで折り返す', () => {
    const ics = icsText({ ...event, title: 'あ'.repeat(60) }, url, 'example.github.io', new Date());
    const encoder = new TextEncoder();
    for (const line of ics.split('\r\n')) expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    // 折り返しをほどくと、元のタイトルに戻る
    expect(ics.replace(/\r\n /g, '')).toContain(`SUMMARY:${'あ'.repeat(60)}`);
  });

  it('.ics のファイル名はイベントの ID から作る', () => {
    expect(icsFileName(event)).toBe('event-ev1.ics');
  });

  it('Google カレンダーの URL に、タイトル・日時・場所を入れる', () => {
    const u = new URL(googleCalendarUrl(event, url));
    expect(u.origin + u.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(u.searchParams.get('action')).toBe('TEMPLATE');
    expect(u.searchParams.get('text')).toBe(event.title);
    expect(u.searchParams.get('dates')).toBe('20261205T010000Z/20261205T033000Z');
    expect(u.searchParams.get('location')).toBe('中部公民館 奈良市三条本町');
    expect(u.searchParams.get('details')).toContain(url);
  });
});

describe('地図', () => {
  it('住所から地図の URL を作る', () => {
    expect(mapUrl('奈良市三条本町 1-1')).toBe(
      'https://www.google.com/maps/search/?api=1&query=%E5%A5%88%E8%89%AF%E5%B8%82%E4%B8%89%E6%9D%A1%E6%9C%AC%E7%94%BA%201-1',
    );
  });

  it('住所がなければ null', () => {
    expect(mapUrl('')).toBeNull();
    expect(mapUrl('  ')).toBeNull();
  });
});
