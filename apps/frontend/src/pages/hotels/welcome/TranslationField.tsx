import { TextField, type TextFieldProps } from '@mui/material';
import type { Translations } from '@hle/shared';
import { languageName } from '../../../utils/languages';

interface Props extends Omit<TextFieldProps, 'value' | 'onChange'> {
  value: Translations;
  /** The language being edited. */
  language: string;
  /** The hotel's default language, shown as the placeholder when this language has no text yet. */
  fallback: string;
  maxLength: number;
  onChange: (value: Translations) => void;
}

/** One text in the language being edited; empty languages fall back to the default language on TVs. */
export function TranslationField({ value, language, fallback, maxLength, onChange, label, ...rest }: Props) {
  const fallbackText = language !== fallback ? value[fallback] ?? '' : '';
  return (
    <TextField
      {...rest}
      label={label ? `${String(label)} · ${languageName(language)}` : undefined}
      value={value[language] ?? ''}
      placeholder={fallbackText || rest.placeholder}
      helperText={rest.helperText ?? (fallbackText && !value[language]?.trim() ? `Not translated: TVs show the ${languageName(fallback)} text` : undefined)}
      onChange={(e) => {
        const next = { ...value, [language]: e.target.value };
        if (!e.target.value) delete next[language];
        onChange(next);
      }}
      slotProps={{ ...rest.slotProps, htmlInput: { maxLength, dir: 'auto', lang: language } }}
    />
  );
}
