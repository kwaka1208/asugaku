// マイページ（メンバー）。自分の情報と、申し込んだイベント（これから・参加した）を表示する。
// 「あなたの情報」で、本名とニックネーム、メンバー一覧に出す画像・自己紹介・URL をまとめて編集する。退会もここで行う。キャンセルはイベントの詳細画面で行う
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useMember } from '@/components/RequireMember';
import { Loading, LoadError } from '@/components/Status';
import { isPermissionDenied } from '@/lib/errors';
import { eventKeys } from '@/lib/eventKeys';
import { getEvent, type EventDoc } from '@/lib/events';
import { db } from '@/lib/firebase';
import { profileSyncEventIds, splitMyEvents, withdrawCancelTargets } from '@/lib/myPage';
import { listMyRegistrations } from '@/lib/registrations';
import { MailPrefs } from './me/MailPrefs';
import { Profile } from './me/Profile';
import { Withdraw } from './me/Withdraw';
import { MyEventList } from './me/MyEventList';

/** 自分の申込と、そのイベントを読む。下書きに戻されたなどで読めないイベントは null にする */
async function loadMyEvents(uid: string) {
  const registrations = await listMyRegistrations(db, uid);
  const entries = await Promise.all(
    registrations.map(async (r): Promise<[string, EventDoc | null]> => {
      try {
        return [r.eventId, await getEvent(db, r.eventId)];
      } catch (e) {
        if (isPermissionDenied(e)) return [r.eventId, null];
        throw e;
      }
    }),
  );
  return { registrations, events: new Map(entries) };
}

export function MyPage() {
  const me = useMember();
  const data = useQuery({ queryKey: eventKeys.myPage(me.uid), queryFn: () => loadMyEvents(me.uid) });

  if (data.isPending) return <Loading />;
  if (data.isError) return <LoadError />;

  const now = new Date();
  const { upcoming, past, hiddenCount } = splitMyEvents(data.data.registrations, data.data.events, now);
  const syncEventIds = profileSyncEventIds(data.data.registrations, data.data.events, now);
  const cancelTargets = withdrawCancelTargets(data.data.registrations, data.data.events, now);
  // 退会の確認で、キャンセルされるイベントの名前を見せる（開始前のもの）
  const cancelTitles = upcoming.filter(({ event }) => cancelTargets.cancel.includes(event.id)).map(({ event }) => event.title);

  return (
    <main className="main">
      <h1>マイページ</h1>

      <section className="stack" aria-labelledby="my-upcoming">
        <h2 id="my-upcoming" className="list-heading">
          これから参加するイベント
        </h2>
        {upcoming.length === 0 ? (
          <div className="card">
            <p>申し込んでいるイベントはありません。</p>
            <Link to="/events" className="button-secondary">
              イベントの一覧へ
            </Link>
          </div>
        ) : (
          <MyEventList items={upcoming} />
        )}
      </section>

      {past.length > 0 && (
        <section className="stack" aria-labelledby="my-past">
          <h2 id="my-past" className="list-heading">
            参加したイベント
          </h2>
          <MyEventList items={past} />
        </section>
      )}

      {hiddenCount > 0 && <p className="help">非公開になったイベントが {hiddenCount} 件あります。</p>}

      <Profile me={me} syncEventIds={syncEventIds} />

      <MailPrefs me={me} />

      <Withdraw me={me} targets={cancelTargets} cancelTitles={cancelTitles} />
    </main>
  );
}
