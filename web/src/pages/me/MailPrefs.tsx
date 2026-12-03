// マイページ：メールの受け取り方の設定
import { useState, type FormEvent } from 'react';
import { db } from '@/lib/firebase';
import { isBoardEnabled } from '@/lib/group';
import { updateMailPrefs, type Member } from '@/lib/membership';
import { useSession } from '@/session/SessionProvider';

/**
 * メールの受け取り方。お知らせ（イベントのお知らせ、メンバー全員へのメール）を止める、掲示板の週 1 回のまとめを受け取る。
 * 受付・リマインド・申し込んだイベントの変更や中止の知らせは、止められない（申し込んだ人に必ず届けるもの）
 */
export function MailPrefs({ me }: { me: Member }) {
  const { state, refresh } = useSession();
  const boardEnabled = state.status === 'ready' && state.session.kind === 'member' && isBoardEnabled(state.session.group);
  const [announcements, setAnnouncements] = useState(me.noAnnouncements !== true);
  const [digest, setDigest] = useState(me.boardDigest === true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = announcements !== (me.noAnnouncements !== true) || digest !== (me.boardDigest === true);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await updateMailPrefs(db, me.uid, { noAnnouncements: !announcements, boardDigest: digest });
      await refresh();
      setMessage({ ok: true, text: '保存しました。' });
    } catch {
      setMessage({ ok: false, text: '保存できませんでした。通信状況を確認して、もう一度お試しください。' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" aria-labelledby="my-mail-title" onSubmit={(e) => void handleSubmit(e)}>
      <h2 id="my-mail-title" className="card-title">
        メールの受け取り
      </h2>
      <label className="checkbox">
        <input type="checkbox" checked={announcements} disabled={busy} onChange={(e) => setAnnouncements(e.target.checked)} />
        <span>
          お知らせを受け取る
          <span className="help block">新しいイベントのお知らせや、管理者からメンバー全員へのメールです。</span>
        </span>
      </label>
      {boardEnabled && (
        <label className="checkbox">
          <input type="checkbox" checked={digest} disabled={busy} onChange={(e) => setDigest(e.target.checked)} />
          <span>
            掲示板のまとめを受け取る（週 1 回）
            <span className="help block">先週書き込みのあった話題を、毎週月曜日の朝にまとめてお送りします。</span>
          </span>
        </label>
      )}
      <p className="help">
        申し込んだイベントの受付・前日のお知らせ・変更や中止の知らせは、この設定にかかわらず届きます。全員に必ず伝えたい大事な連絡は、お知らせを止めていても届くことがあります。
      </p>
      {message && (
        <p className={message.ok ? 'done' : 'error'} role={message.ok ? 'status' : 'alert'}>
          {message.text}
        </p>
      )}
      <button type="submit" className="button-secondary" disabled={busy || !changed}>
        保存する
      </button>
    </form>
  );
}
