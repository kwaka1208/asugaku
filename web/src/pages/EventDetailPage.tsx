// イベントの詳細（メンバー）。本文（Markdown）を表示し、申込とキャンセルができる。
// 下書きは管理者だけが読める（ほかの人には「見つかりません」と出る）
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { EventBadge } from '@/components/EventBadge';
import { Markdown } from '@/components/Markdown';
import { PostBody } from '@/components/PostBody';
import { useMember } from '@/components/RequireMember';
import { Avatar } from '@/components/Avatar';
import { Loading, LoadError } from '@/components/Status';
import { TextField } from '@/components/TextField';
import { useHealAttendees } from '@/components/useHealAttendees';
import { isPermissionDenied } from '@/lib/errors';
import { eventKeys } from '@/lib/eventKeys';
import { getEvent, getOnlineAccess, type EventDoc } from '@/lib/events';
import { db } from '@/lib/firebase';
import { formatDateTime, formatEventDate } from '@/lib/format';
import { googleCalendarUrl, icsFileName, icsText, mapUrl } from '@/lib/calendar';
import { eventPageUrl } from '@/lib/announce';
import { downloadText } from '@/lib/download';
import { listDirectory } from '@/lib/directory';
import { directoryKeys } from '@/lib/directoryKeys';
import { isAdminRole, type Member } from '@/lib/membership';
import { listEventTopics } from '@/lib/board';
import { boardKeys } from '@/lib/boardKeys';
import { isBoardEnabled } from '@/lib/group';
import { useSession } from '@/session/SessionProvider';
import { LIMITS } from '@/lib/limits';
import {
  cancelRegistration,
  getMyRegistration,
  listAttendees,
  listRegistrations,
  register,
  registrationStatus,
  type Registration,
} from '@/lib/registrations';
import { getMyWaitlistEntry, joinWaitlist, leaveWaitlist } from '@/lib/waitlist';
import { adminEventsKey } from '@/pages/admin/adminEventsKey';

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

/** 住所の後ろに置く、地図を開くリンク（別のタブで開く） */
function MapLink({ address }: { address: string }) {
  const url = mapUrl(address);
  if (!url) return null;
  return (
    <>
      {' '}
      <a href={url} target="_blank" rel="noopener noreferrer" className="map-link">
        地図を開く
      </a>
    </>
  );
}

/**
 * カレンダーに追加する。Google カレンダーは予定の作成の画面を開き、それ以外（iPhone のカレンダー、Outlook など）には
 * .ics ファイルを渡す。オンラインの接続先は載せず、イベントのページの URL を載せる
 */
function AddToCalendar({ event }: { event: EventDoc }) {
  const url = eventPageUrl(location.origin, import.meta.env.BASE_URL, event.id);
  const data = {
    id: event.id,
    title: event.title,
    startAt: event.startAt.toDate(),
    endAt: event.endAt.toDate(),
    venue: event.venue,
    address: event.address,
  };
  function downloadIcs() {
    downloadText(icsText(data, url, location.hostname, new Date()), icsFileName(data), 'text/calendar;charset=utf-8');
  }
  return (
    <div className="calendar-add" role="group" aria-label="カレンダーに追加">
      <span className="calendar-add-label">カレンダーに追加</span>
      <a className="button-secondary button-small" href={googleCalendarUrl(data, url)} target="_blank" rel="noopener noreferrer">
        Google カレンダー
      </a>
      <button type="button" className="button-secondary button-small" onClick={downloadIcs}>
        ほかのカレンダー（.ics）
      </button>
    </div>
  );
}

/** オンラインの接続先。読めるのは申し込んだ人と管理者だけなので、ほかの人には申し込むと見られることを伝える */
function OnlineAccess({ event, canRead, uid }: { event: EventDoc; canRead: boolean; uid: string }) {
  const access = useQuery({
    queryKey: eventKeys.onlineAccess(event.id, uid),
    queryFn: () => getOnlineAccess(db, event.id),
    enabled: canRead,
  });
  if (!canRead) return <span className="help">申し込んだ人だけに表示します。</span>;
  if (access.isPending) return <span className="help">読み込み中…</span>;
  if (access.isError) return <span className="error">接続先を読み込めませんでした。再読み込みしてください。</span>;
  if (!access.data) return <span className="help">決まりしだい、ここに表示します。</span>;
  return <PostBody text={access.data} />;
}

interface RegistrationPanelProps {
  event: EventDoc;
  status: ReturnType<typeof registrationStatus>;
  me: Member;
  /** 申し込んだときに書いたコメント */
  comment?: string;
  /** 申し込んでいるか */
  registered: boolean;
}

function RegistrationPanel({ event, status, me, comment, registered }: RegistrationPanelProps) {
  const queryClient = useQueryClient();
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [draft, setDraft] = useState('');
  // 成功しても失敗しても読み直す（ほかの人の申込で、定員や申込数が変わっていることがあるため）
  const refetch = async () => {
    await queryClient.invalidateQueries({ queryKey: eventKeys.all });
    await queryClient.invalidateQueries({ queryKey: adminEventsKey });
  };
  const apply = useMutation({ mutationFn: () => register(db, event.id, me, draft), onSettled: refetch });
  const cancel = useMutation({
    mutationFn: () => cancelRegistration(db, event.id, me.uid),
    onSettled: async () => {
      setConfirmingCancel(false);
      await refetch();
    },
  });
  const busy = apply.isPending || cancel.isPending;
  const startText = formatDateTime(event.startAt.toDate());

  const errorMessage = apply.isError
    ? isPermissionDenied(apply.error)
      ? '申し込めませんでした。定員に達したか、締切を過ぎた可能性があります。'
      : '申し込めませんでした。通信状況を確認して、もう一度お試しください。'
    : cancel.isError
      ? isPermissionDenied(cancel.error)
        ? 'キャンセルできませんでした。開始日時を過ぎた可能性があります。'
        : 'キャンセルできませんでした。通信状況を確認して、もう一度お試しください。'
      : null;

  return (
    <section className="card" aria-label="申込">
      {errorMessage && (
        <p className="error" role="alert">
          {errorMessage}
        </p>
      )}
      {status === 'open' && (
        <>
          <TextField
            label="コメント"
            value={draft}
            onChange={setDraft}
            maxLength={LIMITS.registrationComment}
            disabled={busy}
            multiline
            rows={3}
            help={`ひとことや、連絡があれば書いてください（任意。${LIMITS.registrationComment} 文字まで）。コメントは参加者の一覧に出て、メンバー全員が見られます。アレルギーや持病など、健康のことは書かずに、メニューの「問い合わせ」から管理者に伝えてください。`}
          />
          <button type="button" className="button-primary" disabled={busy} onClick={() => apply.mutate()}>
            申し込む
          </button>
        </>
      )}
      {status === 'registered' &&
        (confirmingCancel ? (
          <div className="confirm" role="group" aria-label="キャンセルの確認">
            <p>このイベントへの申し込みをキャンセルします。よろしいですか？</p>
            <div className="actions">
              <button type="button" className="button-danger" disabled={busy} onClick={() => cancel.mutate()}>
                キャンセルする
              </button>
              <button type="button" className="button-secondary" disabled={busy} onClick={() => setConfirmingCancel(false)}>
                やめる
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="done">申し込み済みです。</p>
            {comment && <MyComment comment={comment} />}
            <p className="help">キャンセルできるのは、開始日時（{startText}）までです。</p>
            <button type="button" className="button-secondary" disabled={busy} onClick={() => setConfirmingCancel(true)}>
              申し込みをキャンセルする
            </button>
          </>
        ))}
      {status === 'registered-started' && (
        <>
          <p className="done">申し込み済みです。</p>
          {comment && <MyComment comment={comment} />}
        </>
      )}
      {status === 'full' && <WaitlistPanel event={event} me={me} onChanged={refetch} />}
      {status === 'closed' && <p>申し込みは締め切りました。</p>}
      {status === 'ended' && <p>このイベントは終了しました。</p>}
      {status === 'draft' && <p>下書きのため、申し込めません。管理者だけが見られます。</p>}
      {status === 'cancelled' && (
        <>
          <p>このイベントは中止になったため、申し込めません。</p>
          {registered && <p className="help">申し込んでいた方の、キャンセルの手続きは要りません。</p>}
        </>
      )}
    </section>
  );
}

/**
 * 満員のときのキャンセル待ち。登録すると、空きが出たときに管理者が古い順に繰り上げる。
 * 繰り上がると、申し込み済みになり、受付のメールが届く
 */
function WaitlistPanel({ event, me, onChanged }: { event: EventDoc; me: Member; onChanged: () => Promise<void> }) {
  const queryClient = useQueryClient();
  const key = ['waitlist', event.id, me.uid];
  const entry = useQuery({ queryKey: key, queryFn: () => getMyWaitlistEntry(db, event.id, me.uid) });
  const [confirming, setConfirming] = useState(false);
  const settled = async () => {
    setConfirming(false);
    await queryClient.invalidateQueries({ queryKey: key });
    await onChanged();
  };
  const join = useMutation({ mutationFn: () => joinWaitlist(db, event.id, me), onSettled: settled });
  const leave = useMutation({ mutationFn: () => leaveWaitlist(db, event.id, me.uid), onSettled: settled });
  const busy = join.isPending || leave.isPending;

  if (entry.isPending) return <p className="help">読み込み中…</p>;
  if (entry.isError) return <LoadError />;

  const error = join.isError
    ? isPermissionDenied(join.error)
      ? 'キャンセル待ちに登録できませんでした。締切を過ぎたか、空きが出て申し込めるようになった可能性があります。再読み込みしてください。'
      : 'キャンセル待ちに登録できませんでした。通信状況を確認して、もう一度お試しください。'
    : leave.isError
      ? 'キャンセル待ちを取り消せませんでした。通信状況を確認して、もう一度お試しください。'
      : null;

  return (
    <div className="stack">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {entry.data ? (
        confirming ? (
          <div className="confirm" role="group" aria-label="取り消しの確認">
            <p>キャンセル待ちを取り消します。よろしいですか？</p>
            <div className="actions">
              <button type="button" className="button-danger" disabled={busy} onClick={() => leave.mutate()}>
                取り消す
              </button>
              <button type="button" className="button-secondary" disabled={busy} onClick={() => setConfirming(false)}>
                やめる
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="done">キャンセル待ちに登録しています。</p>
            <p className="help">
              空きが出たら、管理者が登録の早い順に繰り上げます。繰り上がると申し込み済みになり、メールでお知らせします。
            </p>
            <button type="button" className="button-secondary" disabled={busy} onClick={() => setConfirming(true)}>
              キャンセル待ちを取り消す
            </button>
          </>
        )
      ) : (
        <>
          <p>定員に達したため、申し込みを締め切りました。</p>
          <p className="help">
            キャンセル待ちに登録すると、空きが出たときに、管理者が登録の早い順に繰り上げます。繰り上がったら、メールでお知らせします。
          </p>
          <button type="button" className="button-primary" disabled={busy} onClick={() => join.mutate()}>
            キャンセル待ちに登録する
          </button>
        </>
      )}
    </div>
  );
}

/** このイベントについての掲示板の話題と、話題を立てるリンク。掲示板を使わないグループでは出さない */
function EventTopics({ eventId }: { eventId: string }) {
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

/** 申し込んだときに書いたコメント（本人に見せる） */
function MyComment({ comment }: { comment: string }) {
  return (
    <dl className="summary">
      <dt>コメント</dt>
      <dd className="pre-wrap">{comment}</dd>
    </dl>
  );
}

/** 参加者の一覧（メンバー全員が見られる）。ニックネーム、プロフィール画像、コメントを、申し込んだ順に出す */
function Attendees({ eventId, me, registration }: { eventId: string; me: Member; registration: Registration | null }) {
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
