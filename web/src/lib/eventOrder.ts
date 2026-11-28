// イベントを「これから」と「過去」に分けて並べる。終わっていないものは、開始の早い順。終わったものは、新しい順
import type { EventDoc } from './events';

export function upcomingEvents(events: EventDoc[], now: Date): EventDoc[] {
  return events
    .filter((e) => e.endAt.toMillis() > now.getTime())
    .sort((a, b) => a.startAt.toMillis() - b.startAt.toMillis());
}

export function pastEvents(events: EventDoc[], now: Date): EventDoc[] {
  return events
    .filter((e) => e.endAt.toMillis() <= now.getTime())
    .sort((a, b) => b.startAt.toMillis() - a.startAt.toMillis());
}
