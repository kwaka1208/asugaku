import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { pastEvents, upcomingEvents } from '../../web/src/lib/eventOrder';
import type { EventDoc } from '../../web/src/lib/events';

const at = (s: string) => new Date(s);
const ev = (id: string, start: string, end: string): EventDoc => ({
  id,
  title: id,
  body: '',
  startAt: Timestamp.fromDate(at(start)),
  endAt: Timestamp.fromDate(at(end)),
  deadlineAt: Timestamp.fromDate(at(start)),
  venue: '',
  address: '',
  online: false,
  capacity: null,
  published: true,
  cancelled: false,
  registrationCount: 0,
  createdAt: null,
  updatedAt: null,
});

const events = [
  ev('later', '2026-12-20T10:00', '2026-12-20T12:00'),
  ev('done', '2026-11-01T10:00', '2026-11-01T12:00'),
  ev('now', '2026-12-01T09:00', '2026-12-01T12:00'),
  ev('soon', '2026-12-05T10:00', '2026-12-05T12:00'),
  ev('older', '2026-10-01T10:00', '2026-10-01T12:00'),
];
const now = at('2026-12-01T10:00');

describe('イベントの並べ方', () => {
  it('これからのイベントは、終わっていないものを開始の早い順に並べる（開催中も含む）', () => {
    expect(upcomingEvents(events, now).map((e) => e.id)).toEqual(['now', 'soon', 'later']);
  });

  it('過去のイベントは、終わったものを新しい順に並べる', () => {
    expect(pastEvents(events, now).map((e) => e.id)).toEqual(['done', 'older']);
  });

  it('終わった時刻ちょうどは過去に入れる', () => {
    const end = at('2026-12-01T12:00');
    expect(upcomingEvents(events, end).map((e) => e.id)).not.toContain('now');
    expect(pastEvents(events, end).map((e) => e.id)).toContain('now');
  });
});
