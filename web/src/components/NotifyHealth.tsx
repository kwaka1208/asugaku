// 管理者の画面に出す、Notify（毎時の Actions）の注意と、すぐに送る手順
import { useQuery } from '@tanstack/react-query';
import { db } from '@/lib/firebase';
import { getNotifyRanAt, notifyActionsUrl, notifyStaleHours } from '@/lib/notifyHealth';

const actionsUrl = notifyActionsUrl(import.meta.env.VITE_GITHUB_REPOSITORY);

/** Actions の画面へのリンク。リポジトリがわからないときは、たどり方を文で書く */
function ActionsLink() {
  return actionsUrl ? (
    <a href={actionsUrl} target="_blank" rel="noopener noreferrer">
      GitHub の Notify の画面
    </a>
  ) : (
    <>GitHub のリポジトリの Actions → Notify の画面</>
  );
}

/** Notify がしばらく動いていなければ、止まっているかもしれないと知らせる（動いていれば何も出さない） */
export function NotifyHealth() {
  const ranAt = useQuery({ queryKey: ['admin', 'notifyRanAt'], queryFn: () => getNotifyRanAt(db), staleTime: 10 * 60 * 1000 });
  if (!ranAt.isSuccess) return null;
  const hours = notifyStaleHours(ranAt.data, new Date());
  if (hours === null) return null;
  return (
    <section className="notice notice-warning stack" role="status" aria-label="メールの自動送信の注意">
      <p>
        <strong>
          {hours === Infinity
            ? 'メールの自動送信（Notify）が動いた記録がありません。'
            : `メールの自動送信（Notify）が ${hours} 時間動いていません。`}
        </strong>
        受付メールやリマインド、管理者のメールが届かなくなっています。
      </p>
      <ul>
        <li>
          GitHub は、60 日間コミットのないリポジトリの定期実行を止めます。<ActionsLink /> に「This scheduled workflow is disabled」と出ていたら、
          <strong>Enable workflow</strong> を押して再開してください。
        </li>
        <li>セットアップの直後や、本体を更新した直後は、次の毎時の実行が終わるまで、この表示が出ることがあります。</li>
        <li>操作できるのは、リポジトリを編集できる GitHub アカウントの人だけです。わからないときは、サイトを立ち上げた人に伝えてください。</li>
      </ul>
    </section>
  );
}

/** 送信待ちのメールをすぐに送る手順（メールの画面） */
export function SendNowHelp() {
  return (
    <details className="card">
      <summary>すぐに送りたいとき</summary>
      <p>
        メールは毎時の実行でまとめて送ります（混んでいると数時間遅れることがあります）。すぐに送りたいときは、リポジトリを編集できる GitHub
        アカウントで、次の手順で Notify を動かします。
      </p>
      <ol>
        <li>
          <ActionsLink /> を開きます。
        </li>
        <li>
          右側の <strong>Run workflow</strong> を押します。
        </li>
        <li>
          <strong>dry_run</strong> のチェックを外します（入ったままだと、何も送らずに予定だけを出します）。
        </li>
        <li>
          緑の <strong>Run workflow</strong> を押します。1 分ほどで、送信待ちのメールが送られます。
        </li>
      </ol>
    </details>
  );
}
