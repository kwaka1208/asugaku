// イベントの一覧（メンバー）。これからのイベントは開始の早い順、過去のイベントは新しい順に並べる
import { useQuery } from '@tanstack/react-query';
import { EventList } from '@/components/EventList';
import { useMember } from '@/components/RequireMember';
import { Loading, LoadError } from '@/components/Status';
import { eventKeys } from '@/lib/eventKeys';
import { pastEvents, upcomingEvents } from '@/lib/eventOrder';
import { listPublishedEvents } from '@/lib/events';
import { db } from '@/lib/firebase';
import { listMyRegistrations } from '@/lib/registrations';

export function EventsPage() {
  const me = useMember();
  const events = useQuery({ queryKey: eventKeys.published, queryFn: () => listPublishedEvents(db) });
  const mine = useQuery({ queryKey: eventKeys.myRegistrations(me.uid), queryFn: () => listMyRegistrations(db, me.uid) });

  if (events.isPending || mine.isPending) return <Loading />;
  if (events.isError || mine.isError) return <LoadError />;

  const now = new Date();
  const registered = new Set(mine.data.map((r) => r.eventId));
  const upcoming = upcomingEvents(events.data, now);
  const past = pastEvents(events.data, now);

  return (
    <main className="main">
      <h1>イベント</h1>

      <section className="stack" aria-labelledby="upcoming">
        <h2 id="upcoming" className="list-heading">
          これからのイベント
        </h2>
        {upcoming.length === 0 ? (
          <p>予定しているイベントはありません。</p>
        ) : (
          <EventList events={upcoming} registered={registered} now={now} />
        )}
      </section>

      {past.length > 0 && (
        <section className="stack" aria-labelledby="past">
          <h2 id="past" className="list-heading">
            過去のイベント
          </h2>
          <EventList events={past} registered={registered} now={now} />
        </section>
      )}
    </main>
  );
}
