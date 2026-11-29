import { useState } from 'react';
import { Box, Chip, Stack, Typography } from '@mui/material';
import { renderMessage, type MessageContent } from '@hle/shared';
import { languageName } from '../../utils/languages';

/** How the message looks on a TV, for a sample guest, in each of its languages. */
export function MessagePreview({ content, guest = 'Ms Rossi', room = '412' }: { content: MessageContent; guest?: string; room?: string }) {
  const languages = Object.keys(content.translations);
  const [language, setLanguage] = useState<string | null>(null);
  const lang = language && languages.includes(language) ? language : null;
  const text = renderMessage(content, [lang], { guest, room });
  const emergency = content.kind === 'emergency';

  return (
    <Box>
      {languages.length > 0 && (
        <Stack direction="row" spacing={0.75} sx={{ mb: 1, flexWrap: 'wrap', gap: 0.75 }}>
          <Chip size="small" label="Default" color={lang === null ? 'primary' : 'default'} onClick={() => setLanguage(null)} />
          {languages.map((l) => <Chip key={l} size="small" label={languageName(l)} color={lang === l ? 'primary' : 'default'} onClick={() => setLanguage(l)} />)}
        </Stack>
      )}
      <Box
        role="img"
        aria-label="TV preview"
        sx={{
          aspectRatio: '16 / 9',
          borderRadius: 1,
          overflow: 'hidden',
          bgcolor: emergency ? '#B91C1C' : '#0B1220',
          backgroundImage: emergency ? 'none' : 'linear-gradient(135deg, #0B1220 0%, #1E293B 100%)',
          display: 'grid',
          placeItems: 'center',
          p: { xs: 1.5, sm: 3 },
          color: '#E2E8F0',
        }}
      >
        {emergency ? (
          <Box sx={{ textAlign: 'center', color: '#fff', maxWidth: '90%' }}>
            <Box component="span" sx={{ display: 'inline-block', bgcolor: '#fff', color: '#B91C1C', fontWeight: 700, fontSize: 11, px: 1, py: 0.25, borderRadius: 0.5, letterSpacing: 1 }}>EMERGENCY</Box>
            <Typography sx={{ mt: 1, fontWeight: 700, fontSize: { xs: 18, sm: 24 }, lineHeight: 1.2, wordBreak: 'break-word' }}>{text.title || 'Title'}</Typography>
            <Typography sx={{ mt: 1, fontSize: { xs: 12, sm: 14 }, whiteSpace: 'pre-wrap', wordBreak: 'break-word', display: '-webkit-box', WebkitLineClamp: 5, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{text.body}</Typography>
          </Box>
        ) : (
          <Box sx={{ width: '72%', bgcolor: 'rgba(11,18,32,0.85)', border: '1px solid rgba(148,163,184,0.25)', borderRadius: 1.5, p: { xs: 1.25, sm: 2 } }}>
            <Typography sx={{ color: '#60A5FA', fontWeight: 700, fontSize: 11 }}>Message from the hotel</Typography>
            <Typography sx={{ mt: 0.5, fontWeight: 700, fontSize: { xs: 14, sm: 18 }, lineHeight: 1.25, wordBreak: 'break-word' }}>{text.title || 'Title'}</Typography>
            <Typography sx={{ mt: 0.75, fontSize: { xs: 11, sm: 13 }, whiteSpace: 'pre-wrap', wordBreak: 'break-word', display: '-webkit-box', WebkitLineClamp: 6, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{text.body}</Typography>
            <Stack direction="row" sx={{ justifyContent: 'flex-end', mt: 1 }}>
              <Box component="span" sx={{ bgcolor: '#2563EB', color: '#fff', fontSize: 11, px: 1.25, py: 0.25, borderRadius: 2 }}>Close</Box>
            </Stack>
          </Box>
        )}
      </Box>
      <Typography variant="caption" color="text.secondary">Shown for a sample guest, {guest} in room {room}.</Typography>
    </Box>
  );
}
