// 退会した人の記録（管理者、/admin/former-members）。もうメンバーでない人の、イベントへの申込と問い合わせが残っていれば、
// 一覧にして、消せるようにする（本人から削除を求められたときや、保存する期間を過ぎたとき）。
// 申込は、申込数と出欠の集計がずれないよう、名前・メールアドレス・コメントを消して匿名にする（lib/erase.ts）
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Loading, LoadError } from '@/components/Status';
import { listAllRegistrations } from '@/lib/attendance';
import { ERASED_NAME, erasePerson, formerPeople, listPostsOf, type FormerPerson } from '@/lib/erase';
import { db } from '@/lib/firebase';
import { isBoardEnabled } from '@/lib/group';
import { listInquiries } from '@/lib/inquiries';
import { listMembers } from '@/lib/membership';
import { useSession } from '@/session/SessionProvider';
import { attendanceKey } from './Registrants';
import { adminEventsKey } from './adminEventsKey';
import { inquiriesKey, membersKey } from './adminKeys';

export function FormerMembersPage() {
  const members = useQuery({ queryKey: membersKey, queryFn: () => listMembers(db) });
  const records = useQuery({ queryKey: attendanceKey, queryFn: () => listAllRegistrations(db) });
  const inquiries = useQuery({ queryKey: inquiriesKey, queryFn: () => listInquiries(db) });

  if (members.isPending || records.isPending || inquiries.isPending) return <Loading />;
  if (members.isError || records.isError || inquiries.isError) return <LoadError />;

  const people = formerPeople(records.data, inquiries.data, new Set(members.data.map((m) => m.uid)));

  return (
    <main className="main">
      <p className="back">
        <Link to="/admin/members">← メンバー管理</Link>
      </p>
      <h1>退会した人の記録</h1>
      <section className="card stack">
        <p>
          退会した人や、グループから削除した人の記録（イベントへの申込とそのコメント、問い合わせ）は、自動では消えません。本人から削除を求められたときや、
          <Link to="/privacy">個人情報の扱い</Link> に書いた保存の期間を過ぎたときに、ここで消します。
        </p>
        <ul className="notes">
          <li>イベントへの申込は、申込数と出欠の集計がずれないよう、記録は残して、名前・メールアドレス・コメントを消します（「{ERASED_NAME}」と表示されます）。</li>
          <li>問い合わせは消します。選べば、掲示板の書き込みも消せます。</li>
          <li>送ったメールの記録にも、宛先の名前とメールアドレスが残ります。必要なら、<Link to="/admin/mails">メール</Link> の画面で記録を削除してください。</li>
          <li>今のメンバーの記録は消せません。先に、メンバー管理の画面でグループから削除してください。</li>
        </ul>
      </section>
      {people.length === 0 ? (
        <p>記録が残っている、退会した人はいません。</p>
      ) : (
        <ul className="list">
          {people.map((p) => (
            <li key={p.uid}>
              <PersonItem person={p} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function PersonItem({ person }: { person: FormerPerson }) {
  const queryClient = useQueryClient();
  const { state } = useSession();
  const boardOn = state.status === 'ready' && state.session.kind === 'member' && isBoardEnabled(state.session.group);
  const [confirming, setConfirming] = useState(false);
  const [withPosts, setWithPosts] = useState(false);
  const posts = useQuery({
    queryKey: ['admin', 'former-posts', person.uid],
    queryFn: () => listPostsOf(db, person.uid),
    enabled: confirming,
  });
  const erase = useMutation({
    mutationFn: () => erasePerson(db, person.uid, withPosts && boardOn),
    onSettled: async () => {
      setConfirming(false);
      await queryClient.invalidateQueries({ queryKey: attendanceKey });
      await queryClient.invalidateQueries({ queryKey: inquiriesKey });
      await queryClient.invalidateQueries({ queryKey: adminEventsKey });
    },
  });
  const postCount = posts.data ? posts.data.topics.length + posts.data.replies.length : 0;

  return (
    <article className="card">
      <h2 className="card-title">
        {person.realName}
        <span className="card-subtitle">（{person.nickname}）</span>
      </h2>
      <p className="help">
        {person.email} ・ イベントへの申込 {person.registrations} 件 ・ 問い合わせ {person.inquiries} 件
      </p>
      {erase.isError && (
        <p className="error" role="alert">
          途中で消せなくなりました。通信状況を確認して、もう一度お試しください（消せた分はそのままです）。
        </p>
      )}
      {confirming ? (
        <div className="confirm" role="group" aria-label="記録の削除の確認">
          <p>
            {person.realName}さんの、イベントへの申込を匿名にし、問い合わせを消します。元には戻せません。よろしいですか？
          </p>
          {posts.isPending && <p className="help">掲示板の書き込みを探しています…</p>}
          {posts.data && postCount > 0 && (
            boardOn ? (
              <label className="checkbox">
                <input type="checkbox" checked={withPosts} onChange={(e) => setWithPosts(e.target.checked)} />
                <span>
                  掲示板の書き込み（話題 {posts.data.topics.length} 件、返信 {posts.data.replies.length} 件）も消す。
                  話題を消すと、ほかの人がつけた返信も消えます
                </span>
              </label>
            ) : (
              <p className="help">
                掲示板に書き込みが {postCount} 件あります。掲示板を使わない設定のあいだは消せません。消すときは、設定で掲示板を使うようにしてから消してください。
              </p>
            )
          )}
          <div className="actions">
            <button type="button" className="button-danger" disabled={erase.isPending || posts.isPending} onClick={() => erase.mutate()}>
              消す
            </button>
            <button type="button" className="button-secondary" disabled={erase.isPending} onClick={() => setConfirming(false)}>
              やめる
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="button-secondary is-destructive" onClick={() => setConfirming(true)}>
          この人の記録を消す
        </button>
      )}
    </article>
  );
}
