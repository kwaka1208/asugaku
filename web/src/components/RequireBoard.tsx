// 掲示板の画面をまとめるルート（RequireMember の中に置く）。掲示板を使わない設定のときは、
// URL を直接開いても掲示板を出さず、「ページが見つかりません」を出す。読み書きはルール（boardOn()）でも止めている
import { Outlet, useOutletContext } from 'react-router';
import { LoadError, Loading } from '@/components/Status';
import { isBoardEnabled } from '@/lib/group';
import type { Member } from '@/lib/membership';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { useSession } from '@/session/SessionProvider';

export function RequireBoard() {
  const { state } = useSession();
  // RequireMember が渡したメンバーを、そのまま中の画面に渡す（useMember で取り出せるように）
  const member = useOutletContext<Member>();
  if (state.status === 'loading') return <Loading />;
  if (state.status === 'error') return <LoadError />;
  if (state.session.kind !== 'member' || !isBoardEnabled(state.session.group)) return <NotFoundPage />;
  return <Outlet context={member} />;
}
