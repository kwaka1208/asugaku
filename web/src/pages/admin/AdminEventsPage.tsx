// イベントの一覧（管理者）。下書きも含めて、開始日時の新しい順に並べる。
// 前にこの一覧を見たあとの申込があるイベントには「新しい申込」を付ける。一覧を見たら、メニューの新着の数を 0 に戻す
import { NotifyHealth } from '@/components/NotifyHealth';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useAdminMember } from '@/components/RequireAdmin';
import { noticeKeys, useNoticeState } from '@/components/useNotices';
import { Loading, LoadError } from '@/components/Status';
import { listAllEvents, type EventDoc } from '@/lib/events';
import { db } from '@/lib/firebase';
import { formatEventDate } from '@/lib/format';
import { badgeText, listNewRegistrations, markSeen } from '@/lib/notices';
import { adminEventsKey } from './adminEventsKey';

export function AdminEventsPage() {
  const me = useAdminMember();
  const events = useQuery({ queryKey: adminEventsKey, queryFn: () => listAllEvents(db) });
  // 「新しい申込」は、この画面を開く前に見たところから数える（メニューのバッジと同じ読み込みを使う）
  const seen = useNoticeState(me.uid);
  const [since, setSince] = useState<number | null>(null);
  if (seen && since === null) setSince(seen.registrations);
  const newRegs = useQuery({
    queryKey: noticeKeys.registrations(since ?? 0),
    queryFn: () => listNewRegistrations(db, since ?? 0),
    enabled: since !== null,
  });

  useEffect(() => {
    const latest = Math.max(0, ...(newRegs.data ?? []).map((r) => r.createdAt));
    if (latest > 0) void markSeen(db, me.uid, 'registrations', latest).catch(() => {});
  }, [newRegs.data, me.uid]);

  const newCounts = new Map<string, number>();
  for (const r of newRegs.data ?? []) {
    if (r.uid !== me.uid) newCounts.set(r.eventId, (newCounts.get(r.eventId) ?? 0) + 1);
  }
  // イベントの保存のあと、お知らせのメールを作れなかったとき（EventEditPage）
  const announceFailed = (useLocation().state as { announceFailed?: boolean } | null)?.announceFailed === true;

  if (events.isPending) return <Loading />;
  if (events.isError) return <LoadError />;

  return (
    <main className="main">
      <h1>イベント管理</h1>
      <NotifyHealth />
      {announceFailed && (
        <p className="error" role="alert">
          イベントは保存しましたが、お知らせのメールを作れませんでした。「メール」の画面から、宛先を選んで送ってください。
        </p>
      )}
      <Link to="/admin/events/new" className="button-primary">
        新しいイベントを作る
      </Link>
      {events.data.length === 0 ? (
        <p>イベントはまだありません。</p>
      ) : (
        <ul className="list">
          {events.data.map((event) => (
            <li key={event.id}>
              <AdminEventItem event={event} newCount={newCounts.get(event.id) ?? 0} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function AdminEventItem({ event, newCount }: { event: EventDoc; newCount: number }) {
  return (
    <Link to={`/admin/events/${event.id}`} className="card card-link">
      <div className="badges">
        {event.published ? <span className="badge">公開中</span> : <span className="badge badge-draft">下書き</span>}
        {event.cancelled && <span className="badge badge-cancelled">中止</span>}
        {newCount > 0 && (
          <span className="badge badge-new">
            新しい申込 {badgeText(newCount)} 人
          </span>
        )}
      </div>
      <h2 className="card-title">{event.title}</h2>
      <dl className="summary">
        <dt>日時</dt>
        <dd>{formatEventDate(event.startAt.toDate(), event.endAt.toDate())}</dd>
        <dt>会場</dt>
        <dd>{event.venue}</dd>
        <dt>申込</dt>
        <dd>
          {event.registrationCount} 人{event.capacity === null ? '（定員なし）' : ` / 定員 ${event.capacity} 人`}
          {event.waitlistCount ? `・キャンセル待ち ${event.waitlistCount} 人` : ''}
        </dd>
      </dl>
    </Link>
  );
}
