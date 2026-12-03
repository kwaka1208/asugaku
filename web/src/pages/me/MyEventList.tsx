// マイページ：申し込んだイベント・参加したイベントの一覧
import { Link } from 'react-router';
import { formatEventDate } from '@/lib/format';
import { type MyEvent } from '@/lib/myPage';

export function MyEventList({ items }: { items: MyEvent[] }) {
  return (
    <ul className="list">
      {items.map(({ event }) => (
        <li key={event.id}>
          <Link to={`/events/${event.id}`} className="card card-link">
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
