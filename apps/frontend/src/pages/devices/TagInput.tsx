import { Autocomplete, Chip, TextField } from '@mui/material';
import { DEVICE_MAX_TAGS, DEVICE_TAG_PATTERN } from '@hle/shared';

/** Tags are stored lower-case with dashes, so typed text is normalised the same way. */
export const normalizeTag = (raw: string) => raw.trim().toLowerCase().replace(/\s+/g, '-');
export const isValidTag = (tag: string) => DEVICE_TAG_PATTERN.test(tag);

/** Multi-tag input that suggests existing tags and accepts new ones. */
export function TagInput({ value, onChange, options, label = 'Tags', helperText, max = DEVICE_MAX_TAGS }: {
  value: string[];
  onChange: (tags: string[]) => void;
  options: string[];
  label?: string;
  helperText?: string;
  max?: number;
}) {
  const invalid = value.filter((t) => !isValidTag(t));
  return (
    <Autocomplete
      multiple
      freeSolo
      options={options}
      value={value}
      filterSelectedOptions
      onChange={(_e, v) => onChange([...new Set(v.map(normalizeTag).filter(Boolean))].slice(0, max))}
      renderValue={(tags, getItemProps) =>
        tags.map((t, index) => {
          const { key, ...rest } = getItemProps({ index });
          return <Chip key={key} size="small" label={t} color={isValidTag(t) ? 'default' : 'error'} {...rest} />;
        })
      }
      renderInput={(p) => (
        <TextField
          {...p}
          label={label}
          error={invalid.length > 0}
          helperText={invalid.length ? `Use lower-case letters, digits and dashes: ${invalid.join(', ')}` : (helperText ?? 'Press Enter to add a tag, for example lobby or floor-2')}
        />
      )}
    />
  );
}
