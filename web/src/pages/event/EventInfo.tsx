// イベントの詳細：地図・カレンダーへの追加・オンラインの接続先
import { useQuery } from '@tanstack/react-query';
import { PostBody } from '@/components/PostBody';
import { eventKeys } from '@/lib/eventKeys';
import { getOnlineAccess, type EventDoc } from '@/lib/events';
import { db } from '@/lib/firebase';
import { googleCalendarUrl, icsFileName, icsText, mapUrl } from '@/lib/calendar';
import { eventPageUrl } from '@/lib/announce';
import { downloadText } from '@/lib/download';

/** 住所の後ろに置く、地図を開くリンク（別のタブで開く） */
export function MapLink({ address }: { address: string }) {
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
export function AddToCalendar({ event }: { event: EventDoc }) {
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
export function OnlineAccess({ event, canRead, uid }: { event: EventDoc; canRead: boolean; uid: string }) {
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
