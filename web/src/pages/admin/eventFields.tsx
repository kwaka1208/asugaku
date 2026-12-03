// イベントの作成・編集：日時と定員の入力欄
import { useId } from 'react';

export function DateTimeField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  help?: string;
}) {
  const id = useId();
  const helpId = props.help ? `${id}-help` : undefined;
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {props.label}
        {props.required && <span className="tag">必須</span>}
      </label>
      <input
        id={id}
        className="input"
        type="datetime-local"
        value={props.value}
        required={props.required}
        aria-describedby={helpId}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.help && (
        <span className="help" id={helpId}>
          {props.help}
        </span>
      )}
    </div>
  );
}

export function CapacityField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        定員
      </label>
      <input
        id={id}
        className="input input-short"
        type="text"
        inputMode="numeric"
        value={value}
        aria-describedby={`${id}-help`}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="help" id={`${id}-help`}>
        人数を入れます。空にすると定員なしになります。
      </span>
    </div>
  );
}
