// ヘルプページ（参加者向け /help、管理者向け /admin/help）の共通部品。
// 目次と、見出しのついた区切り（カード）を並べる。本文の見た目は Markdown の本文（.markdown）と同じにする
import type { ReactNode } from 'react';

export interface HelpTopic {
  id: string;
  title: string;
  body: ReactNode;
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
