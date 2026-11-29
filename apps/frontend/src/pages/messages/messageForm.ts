import { z } from 'zod';
import { MESSAGE_BODY_MAX, MESSAGE_LANGUAGE_PATTERN, MESSAGE_TITLE_MAX, type MessageContent, type MessageKind, type MessageText } from '@hle/shared';

/** The text part of the compose and template forms: base text and its translations. */
export const contentFields = {
  kind: z.enum(['message', 'emergency']),
  title: z.string().trim().min(1, 'Enter a title').max(MESSAGE_TITLE_MAX),
  body: z.string().trim().min(1, 'Enter the message').max(MESSAGE_BODY_MAX),
  translations: z
    .array(z.object({
      language: z.string().regex(MESSAGE_LANGUAGE_PATTERN, 'Choose a language'),
      title: z.string().trim().min(1, 'Enter a title').max(MESSAGE_TITLE_MAX),
      body: z.string().trim().min(1, 'Enter the message').max(MESSAGE_BODY_MAX),
    }))
    .max(20)
    .refine((list) => new Set(list.map((t) => t.language)).size === list.length, 'Each language once'),
};

export interface ContentValues {
  kind: MessageKind;
  title: string;
  body: string;
  translations: { language: string; title: string; body: string }[];
}

export const toContentValues = (c: MessageContent | null, kind: MessageKind = 'message'): ContentValues => ({
  kind: c?.kind ?? kind,
  title: c?.title ?? '',
  body: c?.body ?? '',
  translations: Object.entries(c?.translations ?? {}).map(([language, t]) => ({ language, ...t })),
});

export const toContent = (v: ContentValues): MessageContent => ({
  kind: v.kind,
  title: v.title.trim(),
  body: v.body.trim(),
  translations: Object.fromEntries(v.translations.map((t) => [t.language, { title: t.title.trim(), body: t.body.trim() } satisfies MessageText])),
});
