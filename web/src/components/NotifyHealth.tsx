// 管理者の画面に出す、Notify（毎時の Actions）の注意と、すぐに送る手順
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { db } from '@/lib/firebase';
import { formatDateTime } from '@/lib/format';
import {
  deleteMailError,
  getNotifyRanAt,
  listMailErrors,
  notifyActionsUrl,
  notifyStaleHours,
  type MailError,
} from '@/lib/notifyHealth';

const mailErrorsKey = ['admin', 'mailErrors'] as const;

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

/** Notify の注意（止まっていないか、受け取れない宛先がないか）。どちらもなければ何も出さない */
export function NotifyHealth() {
  return (
    <>
      <NotifyStale />
      <MailErrors />
    </>
  );
}

/** Notify がしばらく動いていなければ、止まっているかもしれないと知らせる（動いていれば何も出さない） */
function NotifyStale() {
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

/** 受け取れない宛先があれば知らせる。アドレスを直してから記録を消すと、次の回からまた送る */
function MailErrors() {
  const errors = useQuery({ queryKey: mailErrorsKey, queryFn: () => listMailErrors(db), staleTime: 10 * 60 * 1000 });
  if (!errors.isSuccess || errors.data.length === 0) return null;
  return (
    <section className="notice notice-warning stack" role="status" aria-label="受け取れないメールアドレス">
      <p>
        <strong>メールを受け取れないアドレスがあります。</strong>
        送り先のメールサーバーに断られたため、このアドレスにはメールを送っていません。
      </p>
      <ul>
        {errors.data.map((e) => (
          <MailErrorItem key={e.id} error={e} />
        ))}
      </ul>
      <p className="help">
        メンバーのアドレスは、ログインに使った Google アカウントのものです。アカウントが消された、受信の容量がいっぱい、などが考えられます。本人に確かめてもらい、受け取れるようになったら「もう一度送る」を押してください。次の回から、またこのアドレスに送ります。
      </p>
    </section>
  );
}

function MailErrorItem({ error }: { error: MailError }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => deleteMailError(db, error.id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: mailErrorsKey }),
  });
  return (
    <li>
      <Link to={`/admin/members/${error.uid}`}>{error.email}</Link>
      {error.at && <>（{formatDateTime(error.at)}）</>}：<span className="help">{error.error}</span>{' '}
      <button type="button" className="button-secondary" disabled={remove.isPending} onClick={() => remove.mutate()}>
        もう一度送る
      </button>
      {remove.isError && (
        <span className="error" role="alert">
          {' '}
          消せませんでした。
        </span>
      )}
    </li>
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
