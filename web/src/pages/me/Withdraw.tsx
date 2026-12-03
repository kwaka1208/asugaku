// マイページ：退会
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { db } from '@/lib/firebase';
import { withdraw, type Member } from '@/lib/membership';
import { useSession } from '@/session/SessionProvider';

/** 退会。特権管理者は退会できないので、その旨だけを出す */
export function Withdraw({
  me,
  targets,
  cancelTitles,
}: {
  me: Member;
  targets: { cancel: string[]; tryCancel: string[] };
  cancelTitles: string[];
}) {
  const { logout } = useSession();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleWithdraw() {
    setBusy(true);
    setError(null);
    try {
      await withdraw(db, me.uid, targets.cancel, targets.tryCancel);
    } catch {
      setError('退会できませんでした。通信状況を確認して、もう一度お試しください。');
      setBusy(false);
      return;
    }
    navigate('/', { state: { withdrawn: true } });
    await logout();
  }

  return (
    <section className="card" aria-labelledby="my-withdraw">
      <h2 id="my-withdraw" className="card-title">
        退会
      </h2>
      {me.role === 'owner' ? (
        <p className="help">特権管理者はグループを作った人なので、退会できません。</p>
      ) : confirming ? (
        <div className="confirm" role="group" aria-label="退会の確認">
          <p>このグループから退会します。よろしいですか？</p>
          {cancelTitles.length > 0 && (
            <>
              <p>申し込んでいる次のイベントは、キャンセルされます。</p>
              <ul>
                {cancelTitles.map((title, i) => (
                  <li key={i}>{title}</li>
                ))}
              </ul>
            </>
          )}
          <p className="help">
            退会すると、イベントの一覧やマイページは見られなくなります。参加したイベントの記録は残ります。もう一度参加したいときは、参加を申し込み直してください。
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="button-danger" disabled={busy} onClick={() => void handleWithdraw()}>
              退会する
            </button>
            <button type="button" className="button-secondary" disabled={busy} onClick={() => setConfirming(false)}>
              やめる
            </button>
          </div>
        </div>
      ) : (
        <>
          <p>グループから抜けたいときは、ここから退会できます。</p>
          <button type="button" className="button-secondary is-destructive" onClick={() => setConfirming(true)}>
            退会する
          </button>
        </>
      )}
    </section>
  );
}
