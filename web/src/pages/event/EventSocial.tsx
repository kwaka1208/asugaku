// イベントの詳細：参加者の一覧と、このイベントについての話題
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Avatar } from '@/components/Avatar';
import { LoadError } from '@/components/Status';
import { useHealAttendees } from '@/components/useHealAttendees';
import { eventKeys } from '@/lib/eventKeys';
import { db } from '@/lib/firebase';
import { formatDateTime } from '@/lib/format';
import { listDirectory } from '@/lib/directory';
import { directoryKeys } from '@/lib/directoryKeys';
import { isAdminRole, type Member } from '@/lib/membership';
import { listEventTopics } from '@/lib/board';
import { boardKeys } from '@/lib/boardKeys';
import { isBoardEnabled } from '@/lib/group';
import { useSession } from '@/session/SessionProvider';
import {
listAttendees,
listRegistrations,type Registration
} from '@/lib/registrations';
import { adminEventsKey } from '@/pages/admin/adminEventsKey';

/** このイベントについての掲示板の話題と、話題を立てるリンク。掲示板を使わないグループでは出さない */
export function EventTopics({ eventId }: { eventId: string }) {
  const { state } = useSession();
  const enabled = state.status === 'ready' && state.session.kind === 'member' && isBoardEnabled(state.session.group);
  const topics = useQuery({ queryKey: boardKeys.eventTopics(eventId), queryFn: () => listEventTopics(db, eventId), enabled });
  if (!enabled || topics.isPending) return null;
  if (topics.isError) return <LoadError />;
  return (
    <section className="card stack" aria-labelledby="event-topics-title">
      <h2 className="card-title" id="event-topics-title">
        掲示板
      </h2>
      {topics.data.length === 0 ? (
        <p className="help">このイベントについての話題は、まだありません。持ち物の相談や、終わったあとの感想などに使えます。</p>
      ) : (
        <ul className="list">
          {topics.data.map((t) => (
            <li key={t.id}>
              <Link to={`/board/${t.id}`}>{t.title}</Link>
              <span className="help">
                {' '}
                ・ {t.nickname}
                {t.lastPostedAt && ` ・ ${formatDateTime(t.lastPostedAt.toDate())}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Link to={`/board/new?event=${eventId}`} className="button-secondary">
        このイベントについて話題を立てる
      </Link>
    </section>
  );
}

/** 参加者の一覧（メンバー全員が見られる）。ニックネーム、プロフィール画像、コメントを、申し込んだ順に出す */
export function Attendees({ eventId, me, registration }: { eventId: string; me: Member; registration: Registration | null }) {
  const attendees = useQuery({ queryKey: eventKeys.attendees(eventId), queryFn: () => listAttendees(db, eventId) });
  // 一覧にない申込を足す。管理者は全員の分を（申込者の一覧を読めるので）、ほかの人は自分の分だけを
  const isAdmin = isAdminRole(me.role);
  const registrations = useQuery({
    queryKey: [...adminEventsKey, eventId, 'registrations'],
    queryFn: () => listRegistrations(db, eventId),
    enabled: isAdmin,
  });
  useHealAttendees(eventId, isAdmin ? registrations.data : registration ? [registration] : [], attendees.data);
  // 画像はメンバー一覧から取る（ない人は頭文字）
  const directory = useQuery({ queryKey: directoryKeys.list, queryFn: () => listDirectory(db) });
  const photos = new Map((directory.data ?? []).map((e) => [e.uid, e.photo]));

  if (attendees.isPending) return null;
  if (attendees.isError) return <LoadError />;

  return (
    <section className="card stack" aria-labelledby="attendees-title">
      <h2 className="card-title" id="attendees-title">
        参加者（{attendees.data.length} 人）
      </h2>
      {attendees.data.length === 0 ? (
        <p>まだ申し込んだ人はいません。</p>
      ) : (
        <ul className="attendees">
          {attendees.data.map((a) => (
            <li key={a.uid} className="attendee">
              <Avatar nickname={a.nickname} photo={photos.get(a.uid) || undefined} size={36} />
              <div className="attendee-body">
                <div className="attendee-name">
                  {a.nickname}
                  {a.uid === me.uid && <span className="badge badge-self">あなた</span>}
                </div>
                {a.comment && <p className="attendee-comment pre-wrap">{a.comment}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
