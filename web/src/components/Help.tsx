// ヘルプページ（参加者向け /help、管理者向け /admin/help）の共通部品。
// 目次と、見出しのついた区切り（カード）を並べる。本文の見た目は Markdown の本文（.markdown）と同じにする。
// スクリーンショットは web/src/assets/help/ にある（撮り直すときは npm run help:screenshots）
import type { ReactNode } from 'react';

export interface HelpTopic {
  id: string;
  title: string;
  body: ReactNode;
}

/** スクリーンショット。スマホの幅で撮った画面を、枠を付けて小さめに出す。押すと元の大きさで開く */
export function Shot({ src, alt }: { src: string; alt: string }) {
  return (
    <figure className="help-shot">
      <a href={src} target="_blank" rel="noopener noreferrer" title="押すと大きく表示します">
        <img src={src} alt={alt} loading="lazy" decoding="async" />
      </a>
    </figure>
  );
}

/** 画像を横に並べる（同じ説明に 2 枚あるとき） */
export function Shots({ children }: { children: ReactNode }) {
  return <div className="help-shots">{children}</div>;
}

export function HelpPage({ title, lead, topics, footer }: { title: string; lead: ReactNode; topics: HelpTopic[]; footer?: ReactNode }) {
  return (
    <main className="main help-page">
      <h1>{title}</h1>
      <div className="markdown">{lead}</div>
      <nav className="card help-toc" aria-label="目次">
        <h2 className="card-title">目次</h2>
        <ol>
          {topics.map((t) => (
            <li key={t.id}>
              <a href={`#${t.id}`}>{t.title}</a>
            </li>
          ))}
        </ol>
      </nav>
      {topics.map((t) => (
        <section key={t.id} id={t.id} className="card markdown" aria-labelledby={`${t.id}-title`}>
          <h2 id={`${t.id}-title`} className="card-title">
            {t.title}
          </h2>
          {t.body}
        </section>
      ))}
      {footer && <div className="markdown">{footer}</div>}
    </main>
  );
}
