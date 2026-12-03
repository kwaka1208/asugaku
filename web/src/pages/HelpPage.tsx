// 参加者向けのヘルプ（/help）。ログインしていなくても読める（参加を申し込む前の人にも見てもらうため）。
// 管理者の操作は、管理者向けのヘルプ（/admin/help）に書く。内容は docs/usage.md（使い方）と合わせる。
// 掲示板を使わない設定のときは、掲示板の説明を出さない
import { Link } from 'react-router';
import boardImg from '@/assets/help/board.jpg';
import contactImg from '@/assets/help/contact.jpg';
import eventDetailImg from '@/assets/help/event-detail.jpg';
import eventsImg from '@/assets/help/events.jpg';
import joinImg from '@/assets/help/join.jpg';
import membersImg from '@/assets/help/members.jpg';
import mypageImg from '@/assets/help/mypage.jpg';
import topImg from '@/assets/help/top.jpg';
import { HelpPage as HelpLayout, Shot, Shots, type HelpTopic } from '@/components/Help';
import { Loading } from '@/components/Status';
import { isBoardEnabled } from '@/lib/group';
import { isAdminRole } from '@/lib/membership';
import { useSession } from '@/session/SessionProvider';

const topics: HelpTopic[] = [
  {
    id: 'join',
    title: '参加を申し込む',
    body: (
      <>
        <p>このサイトは、グループのメンバーだけが見られるサイトです。見るには、Google アカウントでログインして、参加を申し込みます。</p>
        <Shot src={topImg} alt="トップページ。グループの説明と、Googleでログインのボタン" />
        <ol>
          <li>トップページの <strong>Googleでログイン</strong> を押して、ログインします。</li>
          <li>
            参加申し込みの画面で、本名、ニックネーム、申し込みの理由を書いて送ります。
          </li>
          <li>管理者が承認すると、「参加が承認されました」というメールが届きます。それまでは「承認待ちです」と表示されます。</li>
        </ol>
        <Shot src={joinImg} alt="参加申し込みの画面。名前（本名）、ニックネーム、参加申し込みの理由を入れて、申し込むを押す" />
        <ul>
          <li>本名とメールアドレスは、管理者だけが見られます。ほかのメンバーには、ニックネームが表示されます。</li>
          <li>
            グループが個人情報の扱いを書いているときは、申し込みの画面にリンクが出ます。読んで同意してから申し込みます。画面の一番下の <strong>個人情報の扱い</strong>{' '}
            からも、いつでも読めます。
          </li>
          <li>
            LINE や Instagram などのアプリの中でリンクを開くと、ログインできないことがあります。そのときは、Safari や Chrome
            で開き直してください。
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'events',
    title: 'イベントに申し込む・キャンセルする',
    body: (
      <>
        <p>
          メニューの <strong>イベント</strong> で、これからのイベントと過去のイベントを見られます。イベントを開いて{' '}
          <strong>申し込む</strong> を押すと、申し込めます。
        </p>
        <Shots>
          <Shot src={eventsImg} alt="イベントの一覧。申し込んだイベントには「申込済み」、申し込めるイベントには「受付中」と表示される" />
          <Shot src={eventDetailImg} alt="イベントの画面。日時、会場、定員、締切と、申し込むのボタン" />
        </Shots>
        <ul>
          <li>申し込めるのは、締切までです。定員に達したイベントには申し込めません。</li>
          <li>
            満員のときは、<strong>キャンセル待ちに登録する</strong>{' '}
            を押せます。空きが出たら、管理者が登録の早い順に繰り上げ、「キャンセル待ちから参加が決まりました」というメールでお知らせします。キャンセル待ちは、イベントの画面からいつでも取り消せます。
          </li>
          <li>
            申し込むときに、<strong>コメント</strong> を書けます（任意。200 文字まで）。コメントはメンバー全員が見られるので、アレルギーや持病など健康のことは書かず、<strong>問い合わせ</strong> で管理者に伝えてください。あとから直すときは、いったんキャンセルして申し込み直してください。
          </li>
          <li>
            イベントの画面の <strong>参加者</strong> で、申し込んだ人のニックネームとコメントを見られます（メンバー全員が見られます）。本名とメールアドレスは出ません。
          </li>
          <li>申し込むと「お申し込みを受け付けました」というメールが届きます。開催の前日には、リマインドのメールが届きます。</li>
          <li>
            キャンセルは、イベントの画面の <strong>申し込みをキャンセルする</strong> から、開始日時までできます（締切を過ぎていても、開始前ならできます）。
          </li>
          <li>オンラインのイベントの接続先（URL など）は、申し込んだ人にだけ、イベントの画面とメールで表示されます。</li>
          <li>
            イベントの画面の <strong>カレンダーに追加</strong> で、予定を自分のカレンダーに入れられます。Google カレンダーを使っている人は{' '}
            <strong>Google カレンダー</strong>、iPhone や Outlook などのカレンダーを使っている人は <strong>ほかのカレンダー（.ics）</strong> を押して、保存したファイルを開きます。
          </li>
          <li>申し込んだイベントの日時や会場が変わったり、中止になったりしたときは、管理者からメールでお知らせします。中止のときは、キャンセルの手続きは要りません。</li>
          <li>住所のあるイベントは、住所の横の <strong>地図を開く</strong> で、地図を見られます。</li>
          <li>申し込んだイベントと、参加したイベントは、マイページで見られます。</li>
        </ul>
      </>
    ),
  },
  {
    id: 'mypage',
    title: '自分の名前や自己紹介を変える',
    body: (
      <>
        <p>
          メニューの <strong>マイページ</strong> の「あなたの情報」で <strong>変更する</strong>{' '}
          を押すと、本名、ニックネーム、画像、自己紹介、URL をまとめて直せます。
        </p>
        <Shot src={mypageImg} alt="マイページ。これから参加するイベントと、参加したイベント" />
        <ul>
          <li>自己紹介は 100 文字まで、URL はひとつだけ書けます。</li>
          <li>画像は、真ん中を正方形に切り取って、小さくしてから保存します。</li>
          <li>メールアドレスは、ログインに使う Google アカウントのものなので、変えられません。</li>
          <li>名前を変えると、これから開催するイベントの申し込みにも反映されます。開催したあとのイベントの記録は、当時の名前のままです。</li>
        </ul>
      </>
    ),
  },
  {
    id: 'members',
    title: 'メンバー一覧を見る',
    body: (
      <>
        <p>
          メニューの <strong>メンバー</strong> で、グループのメンバーを見られます。表示されるのは、画像、ニックネーム、自己紹介、URL
          だけです。本名とメールアドレスは表示されません。
        </p>
        <Shot src={membersImg} alt="メンバー一覧。ニックネームと自己紹介が並ぶ" />
      </>
    ),
  },
  {
    id: 'board',
    title: '掲示板でやり取りする',
    body: (
      <>
        <p>
          メニューの <strong>掲示板</strong> で、メンバー同士がやり取りできます。メンバー全員が読めて、名前はニックネームで表示されます。
        </p>
        <Shot src={boardImg} alt="掲示板。新しい話題を立てるのボタンと、話題の一覧" />
        <ul>
          <li>
            <strong>新しい話題を立てる</strong> から、タイトルと本文を書いて話題を立てます。話題を開くと、返信を書けます。
          </li>
          <li>
            新しい書き込みがあると、メニューの <strong>掲示板</strong> の横に、新しい書き込みのある話題の数が出ます。一覧では「新着」が付きます。
          </li>
          <li>書き込みは直せません。直したいときは、消して書き直します。</li>
          <li>自分の書き込みは、自分で消せます。話題を立てた人は、話題についた返信も消せます。</li>
          <li>
            新しい書き込みは、その都度メールでは知らせません。<strong>マイページ</strong> の「メールの受け取り」で{' '}
            <strong>掲示板のまとめを受け取る</strong> にすると、毎週月曜日の朝に、先週書き込みのあった話題がメールで届きます。
          </li>
          <li>
            イベントの画面の <strong>このイベントについて話題を立てる</strong>{' '}
            から立てた話題は、そのイベントの画面にも出ます。持ち物の相談や、終わったあとの感想に使えます。
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'contact',
    title: '管理者に問い合わせる',
    body: (
      <>
        <p>
          メニューの <strong>問い合わせ</strong> から、件名と内容を書いて送ります。管理者全員にメールで届き、管理者からの返事は、あなたのメールアドレスに届きます。
        </p>
        <Shot src={contactImg} alt="管理者に問い合わせる画面。件名と内容を入れて、送るを押す" />
      </>
    ),
  },
  {
    id: 'mail',
    title: '届くメール',
    body: (
      <>
        <p>メールは 1 時間に 1 回まとめて送るので、届くまで最大 1 時間ほどかかります。件名の先頭に【グループ名】が付きます。</p>
        <ul>
          <li>参加が承認されたとき</li>
          <li>イベントに申し込んだとき（受付）と、開催の前日（リマインド）</li>
          <li>管理者からのお知らせ</li>
          <li>掲示板のまとめ（受け取る設定にしたとき。毎週月曜日の朝）</li>
        </ul>
        <p>
          <strong>マイページ</strong> の「メールの受け取り」で、お知らせを止めたり、掲示板のまとめを受け取ったりできます。申し込んだイベントの受付・リマインド・変更や中止の知らせは、止められません。
        </p>
        <p>届かないときは、迷惑メールのフォルダも確かめてください。</p>
      </>
    ),
  },
  {
    id: 'withdraw',
    title: '退会する',
    body: (
      <>
        <p>
          <strong>マイページ</strong> の一番下の <strong>退会する</strong> から退会できます。
        </p>
        <ul>
          <li>申し込んでいる、これから開催するイベントは、自動でキャンセルされます。</li>
          <li>開催したあとのイベントの申し込みは、参加の記録として残ります。</li>
          <li>掲示板の書き込みも残ります。消したいときは、退会する前に消してください。</li>
          <li>退会したあとに、申し込みの記録や問い合わせを消してほしいときは、グループの管理者に連絡してください。</li>
          <li>もう一度参加したいときは、参加を申し込み直します。</li>
        </ul>
      </>
    ),
  },
];

export function HelpPage() {
  const { state } = useSession();
  // 掲示板を使うかが分かるまで待つ（使わないグループで、掲示板の説明が一瞬出ないように）
  if (state.status === 'loading') return <Loading />;
  const session = state.status === 'ready' ? state.session : null;
  const isAdmin = session?.kind === 'member' && isAdminRole(session.member.role);
  const boardEnabled = !session || session.kind === 'no-group' || isBoardEnabled(session.group);
  const shown = boardEnabled
    ? topics
    : topics.filter((t) => t.id !== 'board').map((t) => (t.id === 'withdraw' ? withdrawWithoutBoard : t));
  return (
    <HelpLayout
      title="ヘルプ"
      lead={<p>このサイトの使い方です。わからないことがあれば、管理者に問い合わせてください。</p>}
      topics={shown}
      footer={
        isAdmin && (
          <p>
            管理者の操作（承認、イベントの作成、メールの送信など）は、<Link to="/admin/help">管理者向けのヘルプ</Link>を見てください。
          </p>
        )
      }
    />
  );
}

/** 掲示板を使わない設定のときの「退会する」（掲示板の書き込みの話を省く） */
const withdrawWithoutBoard: HelpTopic = {
  id: 'withdraw',
  title: '退会する',
  body: (
    <>
      <p>
        <strong>マイページ</strong> の一番下の <strong>退会する</strong> から退会できます。
      </p>
      <ul>
        <li>申し込んでいる、これから開催するイベントは、自動でキャンセルされます。</li>
        <li>開催したあとのイベントの申し込みは、参加の記録として残ります。</li>
        <li>もう一度参加したいときは、参加を申し込み直します。</li>
      </ul>
    </>
  ),
};
