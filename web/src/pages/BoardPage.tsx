// 掲示板の話題の一覧（メンバー）。返信がついた話題が上に来るよう、最後の投稿が新しい順に並べる。
// 前にこの一覧を見たあとに書き込みがあった話題には「新着」を付ける。一覧を見たら、メニューの新着の数を 0 に戻す
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useMember } from '@/components/RequireMember';
import { isNewTopic, useNoticeState } from '@/components/useNotices';
import { Loading, LoadError } from '@/components/Status';
import { listTopics, TOPIC_LIST_LIMIT, type TopicDoc } from '@/lib/board';
import { boardKeys } from '@/lib/boardKeys';
import { db } from '@/lib/firebase';
import { formatDateTime } from '@/lib/format';
import { markSeen } from '@/lib/notices';

export function BoardPage() {
  const me = useMember();
  const topics = useQuery({ queryKey: boardKeys.topics, queryFn: () => listTopics(db) });
  // 「新着」は、この画面を開く前に見たところから数える（開いたあとに 0 に戻しても、印は残す）
  const seen = useNoticeState(me.uid);
  const [since, setSince] = useState<number | null>(null);
  if (seen && since === null) setSince(seen.board);
  const readTopics = seen?.readTopics ?? {};
  const isNew = (topic: TopicDoc) => since !== null && isNewTopic(topic, me.uid, since, readTopics);

  useEffect(() => {
    if (since === null) return;
    const latest = Math.max(0, ...(topics.data ?? []).map((t) => t.lastPostedAt?.toMillis() ?? 0));
    if (latest > 0) void markSeen(db, me.uid, 'board', latest).catch(() => {});
  }, [topics.data, me.uid, since]);

  if (topics.isPending) return <Loading />;
  if (topics.isError) return <LoadError />;

  return (
    <main className="main">
      <h1>掲示板</h1>
      <p className="help">
        メンバー同士で自由にやり取りできる場所です。書いた内容は、メンバー全員が読めます（ニックネームで表示します）。新しい書き込みがあると、メニューの「掲示板」に件数が出ます。
      </p>
      <div className="actions">
        <Link to="/board/new" className="button-primary">
          新しい話題を立てる
        </Link>
      </div>

      {topics.data.length === 0 ? (
        <p>まだ話題はありません。最初の話題を立ててみましょう。</p>
      ) : (
        <ul className="list">
          {topics.data.map((topic) => (
            <li key={topic.id}>
              <Link to={`/board/${topic.id}`} className="card card-link">
                {(topic.lastReplyId || isNew(topic)) && (
                  <div className="badges">
                    {isNew(topic) && <span className="badge badge-new">新着</span>}
                    {topic.lastReplyId && <span className="badge">返信あり</span>}
                  </div>
                )}
                <h2 className="card-title">{topic.title}</h2>
                <p className="post-meta">
                  {topic.nickname}
                  {topic.lastPostedAt && <> ・ 最後の書き込み {formatDateTime(topic.lastPostedAt.toDate())}</>}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {topics.data.length >= TOPIC_LIST_LIMIT && (
        <p className="help">最近の {TOPIC_LIST_LIMIT} 件を表示しています。</p>
      )}
    </main>
  );
}
