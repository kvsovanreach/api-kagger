import { useMemo, useState } from 'react';
import { translate } from '../lib/i18n';
import { isVariableName, leafPaths, type CaptureRule } from '../lib/variables';
import { Select } from './Controls';

interface Props {
  opId: string;
  /** The parsed JSON response to pick a value from. */
  json: unknown;
  rules: CaptureRule[];
  onSave: (rule: CaptureRule, value: string, keepUpdated: boolean) => void;
  onForget: (rule: CaptureRule) => void;
}

/** "Save a value from this response as a variable", for use in later requests. */
export function CaptureForm({ opId, json, rules, onSave, onForget }: Props) {
  const leaves = useMemo(() => leafPaths(json), [json]);
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState('');
  const [name, setName] = useState('');
  const [keep, setKeep] = useState(true);
  const [saved, setSaved] = useState<string | null>(null);
  if (!leaves.length) return null;

  const leaf = leaves.find((l) => l.path === path);
  const valid = Boolean(leaf) && isVariableName(name);
  const choose = (next: string) => {
    setPath(next);
    setSaved(null);
    // Suggest a name from the last part of the path: data[0].id → id.
    if (!name) setName(next.match(/([A-Za-z_]\w*)[^A-Za-z_]*$/)?.[1] ?? '');
  };

  return (
    <div className="capture">
      {rules.length > 0 && (
        <ul className="capture-rules" aria-label="Values saved from every response">
          {rules.map((rule) => (
            <li key={`${rule.path}→${rule.name}`}>
              <code>{rule.path}</code> is saved as <code>{`{{${rule.name}}}`}</code> on every response
              <button type="button" className="link" onClick={() => onForget(rule)}>
                Stop
              </button>
            </li>
          ))}
        </ul>
      )}
      {!open ? (
        <button type="button" className="copy-text" onClick={() => setOpen(true)} data-testid={`capture-open-${opId}`}>
          {translate('Save a value as a variable…')}
        </button>
      ) : (
        <form
          className="capture-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!leaf || !valid) return;
            onSave({ path, name }, leaf.value, keep);
            setSaved(name);
          }}
        >
          <Select
            variant="code"
            size="sm"
            label="Value to save"
            testId={`capture-path-${opId}`}
            placeholder="Choose a value…"
            value={path}
            options={leaves.map((l) => ({ value: l.path, label: l.path, hint: l.value.length > 28 ? `${l.value.slice(0, 27)}…` : l.value }))}
            onChange={choose}
          />
          <span className="capture-as">as</span>
          <input
            type="text"
            aria-label="Variable name"
            placeholder="variable_name"
            spellCheck={false}
            autoComplete="off"
            value={name}
            onChange={(e) => (setName(e.target.value), setSaved(null))}
            data-testid={`capture-name-${opId}`}
          />
          <button type="submit" className="copy-text" disabled={!valid} data-testid={`capture-save-${opId}`}>
            {translate('Save')}
          </button>
          <label className="capture-keep">
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
            {translate('Update it from every response of this endpoint')}
          </label>
          {saved && (
            <p className="capture-saved" role="status">
              Saved. Write <code>{`{{${saved}}}`}</code> in any field to use it.
            </p>
          )}
        </form>
      )}
    </div>
  );
}
