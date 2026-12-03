// イベントの詳細（メンバー）。本文（Markdown）を表示し、申込とキャンセルができる。
// 下書きは管理者だけが読める（ほかの人には「見つかりません」と出る）
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { EventBadge } from '@/components/EventBadge';
import { Markdown } from '@/components/Markdown';
import { useMember } from '@/components/RequireMember';
import { Loading, LoadError } from '@/components/Status';
import { isPermissionDenied } from '@/lib/errors';
import { eventKeys } from '@/lib/eventKeys';
import { getEvent, type EventDoc } from '@/lib/events';
import { db } from '@/lib/firebase';
import { formatDateTime, formatEventDate } from '@/lib/format';
import { isAdminRole, type Member } from '@/lib/membership';
import {
getMyRegistration,registrationStatus,
type Registration
} from '@/lib/registrations';
import { MapLink, AddToCalendar, OnlineAccess } from './event/EventInfo';
import { RegistrationPanel } from './event/RegistrationPanel';
import { EventTopics, Attendees } from './event/EventSocial';

export function EventDetailPage() {
  const { id = '' } = useParams();
  const me = useMember();
  const event = useQuery({
    queryKey: eventKeys.detail(id),
    // 下書きを参加者が開いたときは権限のエラーになるので、「見つかりません」と同じに扱う
    queryFn: async () => {
      try {
        return await getEvent(db, id);
      } catch (e) {
        if (isPermissionDenied(e)) return null;
        throw e;
      }
    },
  });
  const registration = useQuery({
    queryKey: eventKeys.myRegistration(id, me.uid),
    queryFn: () => getMyRegistration(db, id, me.uid),
    enabled: !!event.data,
  });

  if (event.isPending) return <Loading />;
  if (event.isError) return <LoadError />;
  if (!event.data) {
    return (
      <main className="main">
        <section className="card">
          <h1 className="card-title">イベントが見つかりません</h1>
          <p>URL が間違っているか、イベントが削除された可能性があります。</p>
          <Link to="/events" className="button-secondary">
            イベントの一覧へ
          </Link>
        </section>
      </main>
    );
  }
  if (registration.isPending) return <Loading />;
  if (registration.isError) return <LoadError />;

  return <EventDetail event={event.data} registration={registration.data} me={me} />;
}

function EventDetail({ event, registration, me }: { event: EventDoc; registration: Registration | null; me: Member }) {
  const registered = !!registration;
  const status = registrationStatus(event, registered, new Date());
  const start = event.startAt.toDate();
  const deadline = event.deadlineAt.toDate();
  const remaining = event.capacity === null ? null : Math.max(event.capacity - event.registrationCount, 0);

  return (
    <main className="main">
      <p className="back">
        <Link to="/events">← イベントの一覧</Link>
      </p>
      <article className="stack-lg">
        <div className="badges">
          <EventBadge status={status} />
        </div>
        <h1>{event.title}</h1>
        {event.cancelled && (
          <p className="notice notice-cancelled" role="status">
            このイベントは中止になりました。
          </p>
        )}
        <section className="card" aria-label="イベントの情報">
          <dl className="summary">
            <dt>日時</dt>
            <dd>{formatEventDate(start, event.endAt.toDate())}</dd>
            <dt>会場</dt>
            <dd>
              {event.venue}
              {event.address && (
                <span className="address">
                  {event.address}
                  <MapLink address={event.address} />
                </span>
              )}
            </dd>
            {event.online && (
              <>
                <dt>接続先</dt>
                <dd>
                  <OnlineAccess event={event} canRead={registered || isAdminRole(me.role)} uid={me.uid} />
                </dd>
              </>
            )}
            <dt>定員</dt>
            <dd>
              {event.capacity === null
                ? '定員なし'
                : `${event.capacity} 人（残り ${remaining} 人${event.waitlistCount ? `、キャンセル待ち ${event.waitlistCount} 人` : ''}）`}
            </dd>
            <dt>申込の締切</dt>
            <dd>{deadline.getTime() === start.getTime() ? '開始日時まで' : formatDateTime(deadline)}</dd>
          </dl>
          {/* 説明は、日時や会場の下、同じ枠の最後に置く */}
          {event.body && <Markdown text={event.body} className="event-body" />}
          {status !== 'ended' && status !== 'draft' && status !== 'cancelled' && <AddToCalendar event={event} />}
        </section>

        <RegistrationPanel event={event} status={status} me={me} comment={registration?.comment} registered={registered} />

        {event.published && <Attendees eventId={event.id} me={me} registration={registration} />}
        {event.published && <EventTopics eventId={event.id} />}

        {isAdminRole(me.role) && (
          <Link to={`/admin/events/${event.id}`} className="button-secondary">
            このイベントを編集する（申込者を見る）
          </Link>
        )}
      </article>
    </main>
  );
}
