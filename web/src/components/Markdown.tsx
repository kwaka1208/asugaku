import { useMemo } from 'react';
import { renderMarkdown } from '@/lib/markdown';

export function Markdown({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  // renderMarkdown が DOMPurify で取り除いてから返す
  return <div className={className ? `markdown ${className}` : 'markdown'} dangerouslySetInnerHTML={{ __html: html }} />;
}
