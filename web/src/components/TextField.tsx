import { useId, useState } from 'react';
import { Markdown } from '@/components/Markdown';

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  required?: boolean;
  disabled?: boolean;
  multiline?: boolean;
  help?: string;
  /** multiline のときの行数 */
  rows?: number;
  /** Markdown で書く欄。「書く」と「プレビュー」を切り替えられるようにする（multiline のときだけ） */
  markdown?: boolean;
}

export function TextField({
  label,
  value,
  onChange,
  maxLength,
  required = false,
  disabled = false,
  multiline = false,
  help,
  rows = 4,
  markdown = false,
}: Props) {
  const id = useId();
  const helpId = help ? `${id}-help` : undefined;
  const [preview, setPreview] = useState(false);
  const withPreview = markdown && multiline;
  const showPreview = withPreview && preview;
  const common = {
    id,
    value,
    required,
    disabled,
    maxLength,
    'aria-describedby': helpId,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  const labelEl = (
    <label className="label" htmlFor={id}>
      {label}
      {required && <span className="tag">必須</span>}
    </label>
  );
  return (
    <div className="field">
      {withPreview ? (
        <div className="field-head">
          {labelEl}
          <div className="segmented segmented-small" role="group" aria-label={`${label}の表示`}>
            <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>
              書く
            </button>
            <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>
              プレビュー
            </button>
          </div>
        </div>
      ) : (
        labelEl
      )}
      {showPreview ? (
        // 表示する画面と同じ書式で見せる。高さは入力欄と同じくらいにして、切り替えても画面が跳ねないようにする
        <div className="markdown-preview" style={{ minHeight: `${rows * 1.7 + 1.5}em` }} aria-label={`${label}のプレビュー`}>
          {value.trim() ? <Markdown text={value} /> : <p className="markdown-preview-empty">まだ何も書いていません。</p>}
        </div>
      ) : multiline ? (
        <textarea className="input textarea" rows={rows} {...common} />
      ) : (
        <input className="input" type="text" {...common} />
      )}
      {help && (
        <span className="help" id={helpId}>
          {help}
        </span>
      )}
    </div>
  );
}
