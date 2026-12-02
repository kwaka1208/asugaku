// 個人情報の扱い（/privacy）。特権管理者が設定の画面で書いたものを出す。
// ログインしていなくても読める（参加を申し込む前に読んでもらうため）
import { Link } from 'react-router';
import { Markdown } from '@/components/Markdown';
import { LoadError, Loading } from '@/components/Status';
import { useSession } from '@/session/SessionProvider';

export function PrivacyPage() {
  const { state } = useSession();
  if (state.status === 'loading') return <Loading />;
  if (state.status === 'error') return <LoadError />;
  const { session } = state;
  const policy = session.kind === 'no-group' ? '' : (session.group.privacyPolicy ?? '').trim();

  return (
    <main className="main">
      <h1>個人情報の扱い</h1>
      <section className="card">
        {policy ? (
          <Markdown text={policy} />
        ) : (
          <p>このグループは、個人情報の扱いをまだ書いていません。わからないことは、グループの管理者にお尋ねください。</p>
        )}
      </section>
      <p className="back">
        <Link to="/">トップページへ</Link>
      </p>
    </main>
  );
}
