// イベントのカードの一覧。イベントの一覧とトップページで使う
import { Link } from 'react-router';
import { EventBadge } from '@/components/EventBadge';
import type { EventDoc } from '@/lib/events';
import { formatEventDate } from '@/lib/format';
import { registrationStatus } from '@/lib/registrations';

export function EventList({ events, registered, now }: { events: EventDoc[]; registered: Set<string>; now: Date }) {
  return (
    <ul className="list">
      {events.map((event) => (
        <li key={event.id}>
          <Link to={`/events/${event.id}`} className="card card-link">
            <div className="badges">
              <EventBadge status={registrationStatus(event, registered.has(event.id), now)} />
            </div>
            <h3 className="card-title">{event.title}</h3>
            <dl className="summary">
              <dt>日時</dt>
              <dd>{formatEventDate(event.startAt.toDate(), event.endAt.toDate())}</dd>
              <dt>会場</dt>
              <dd>{event.venue}</dd>
            </dl>
          </Link>
        </li>
      ))}
    </ul>
  );
}
