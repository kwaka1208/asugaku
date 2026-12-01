// トップページ。グループ名・管理者の名前・説明（Markdown）と、ログインのボタンを出す。誰でも見られる
// メンバーには、ログインのボタンの代わりに、これからのイベントを出す。
// 一番下に、ヘルプへのリンクを出す（管理者には、管理者向けのヘルプも）。
// ログインする前の人には、特権管理者が書いたメッセージ（guestMessage）を、説明の下に区切り線を入れて出す
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { EventList } from '@/components/EventList';
import { LoginButton } from '@/components/LoginButton';
import { Markdown } from '@/components/Markdown';
import { LoadError, Loading } from '@/components/Status';
import { eventKeys } from '@/lib/eventKeys';
import { upcomingEvents } from '@/lib/eventOrder';
import { listPublishedEvents } from '@/lib/events';
import { splitLinks } from '@/lib/linkify';
import { db } from '@/lib/firebase';
import { isAdminRole } from '@/lib/membership';
import { listMyRegistrations } from '@/lib/registrations';
import { homePathFor } from '@/lib/session';
import { useSession } from '@/session/SessionProvider';

/** トップページに出す、これからのイベントの数。残りはイベントの一覧で見る */
const TOP_EVENTS = 3;

export function TopPage() {
  const { state } = useSession();
  const navigate = useNavigate();
  // マイページから退会してきたとき
  const withdrawn = (useLocation().state as { withdrawn?: boolean } | null)?.withdrawn === true;
  // このページでログインしたときだけ、ログイン後の画面へ移す（戻ってきた人は移さない）
  const [justLoggedIn, setJustLoggedIn] = useState(false);

  useEffect(() => {
    if (!justLoggedIn || state.status !== 'ready') return;
    const path = homePathFor(state.session);
    if (path !== '/') navigate(path);
  }, [justLoggedIn, state, navigate]);

  if (state.status === 'loading') return <Loading />;
  if (state.status === 'error') return <LoadError />;
  const { session } = state;

  if (session.kind === 'no-group') {
    return (
      <main className="main">
        <section className="card">
          <h1 className="card-title">グループはまだありません</h1>
          <p>このサイトには、まだグループが作られていません。グループを作った人が特権管理者になります。</p>
          <Link to="/setup" className="button-primary">
            グループを作成
          </Link>
        </section>
      </main>
    );
  }

  const { group } = session;
  return (
    <main className="main">
      <section className="intro">
        <h1>{group.name}</h1>
        <p className="owner">管理者：{group.ownerName}</p>
        {group.description && <Markdown text={group.description} className="group-description" />}
        {session.kind === 'guest' && group.guestMessage?.trim() && (
          <>
            <hr className="intro-divider" />
            <p className="description guest-message">
              {splitLinks(group.guestMessage.trim()).map((part, i) =>
                part.url ? (
                  <a key={i} href={part.text} target="_blank" rel="noopener noreferrer">
                    {part.text}
                  </a>
                ) : (
                  part.text
                ),
              )}
            </p>
          </>
        )}
      </section>

      {session.kind === 'member' ? (
        <UpcomingEvents uid={session.member.uid} />
      ) : (
        <section className="card">
          {withdrawn && (
            <p className="notice" role="status">
              退会しました。ご参加ありがとうございました。
            </p>
          )}
          {session.kind === 'guest' && (
            <>
              <p>このグループのページは、参加しているメンバーだけが見られます。Google アカウントでログインしてください。</p>
              <ol className="steps">
                <li>
                  ログインのボタンを押すと、Google
                  の画面が開きます。使うアカウントを選び、このサイトへのログインを確認する画面が出たら、続行してください。
                </li>
                <li>
                  はじめての方は、ログインのあとに参加申し込みの画面が出ます。名前とニックネーム、申し込みの理由を入れて送ってください。
                </li>
                <li>
                  管理者が申し込みを承認すると、イベントを見たり申し込んだりできるようになります。承認されるまでは、ページを見られません。承認されるとメールでお知らせします。
                </li>
              </ol>
              <LoginButton onLoggedIn={() => setJustLoggedIn(true)} />
            </>
          )}
          {session.kind === 'newcomer' && (
            <>
              <p>このグループに参加するには、申し込みが必要です。</p>
              <Link to="/join" className="button-primary">
                参加を申し込む
              </Link>
            </>
          )}
          {session.kind === 'pending' && (
            <>
              <p>参加の申し込みを受け付けました。管理者の承認をお待ちください。</p>
              <Link to="/join" className="button-secondary">
                申し込みの内容を見る
              </Link>
            </>
          )}
        </section>
      )}

      <p className="top-help">
        使い方は <Link to="/help">ヘルプ</Link> をご覧ください。
        {session.kind === 'member' && isAdminRole(session.member.role) && (
          <>
            管理者の操作は <Link to="/admin/help">管理者向けのヘルプ</Link> にあります。
          </>
        )}
      </p>
    </main>
  );
}

/** メンバー向けの、これからのイベント（開始の早い順に TOP_EVENTS 件まで）と、一覧へのボタン */
function UpcomingEvents({ uid }: { uid: string }) {
  // イベントの一覧と同じキーなので、一覧に移っても読み直さない
  const events = useQuery({ queryKey: eventKeys.published, queryFn: () => listPublishedEvents(db) });
  const mine = useQuery({ queryKey: eventKeys.myRegistrations(uid), queryFn: () => listMyRegistrations(db, uid) });

  let content;
  if (events.isPending || mine.isPending) {
    content = <div className="skeleton" style={{ height: 80 }} aria-busy="true" />;
  } else if (events.isError || mine.isError) {
    content = <p role="alert">イベントを読み込めませんでした。通信状況を確認して、再読み込みしてください。</p>;
  } else {
    const now = new Date();
    const registered = new Set(mine.data.map((r) => r.eventId));
    const upcoming = upcomingEvents(events.data, now);
    content =
      upcoming.length === 0 ? (
        <p>予定しているイベントはありません。</p>
      ) : (
        <>
          <EventList events={upcoming.slice(0, TOP_EVENTS)} registered={registered} now={now} />
          {upcoming.length > TOP_EVENTS && (
            <p className="more">ほかに {upcoming.length - TOP_EVENTS} 件のイベントがあります。</p>
          )}
        </>
      );
  }

  return (
    <section className="stack" aria-labelledby="upcoming">
      <h2 id="upcoming" className="list-heading">
        これからのイベント
      </h2>
      {content}
      <div className="actions">
        <Link to="/events" className="button-secondary">
          すべてのイベントを見る
        </Link>
      </div>
    </section>
  );
}
