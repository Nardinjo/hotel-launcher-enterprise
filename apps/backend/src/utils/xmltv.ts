import sax from 'sax';

export interface XmltvProgramme {
  epgId: string;
  start: Date;
  end: Date;
  title: string;
  description: string;
  category: string;
}

/** XMLTV time "20261128193000 +0100" (offset optional, UTC when missing); null when malformed. */
export function parseXmltvTime(value: string | undefined): Date | null {
  const m = value?.trim().match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4}|Z)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, tz] = m;
  let ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0));
  if (tz && tz !== 'Z') {
    const sign = tz.startsWith('-') ? -1 : 1;
    ms -= sign * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(3, 5))) * 60_000;
  }
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Streams programmes out of an XMLTV document, calling `keep` for each well-formed one. Uses a SAX
 * parser so a guide of tens of megabytes is never built as a DOM; entities are not expanded beyond
 * the XML built-ins.
 */
export function parseXmltv(xml: string, keep: (p: XmltvProgramme) => void): void {
  const parser = sax.parser(true, { trim: false, normalize: false });
  let current: { epgId: string; start: Date | null; end: Date | null; title: string; description: string; category: string } | null = null;
  let field: 'title' | 'desc' | 'category' | null = null;
  let text = '';
  let failure: Error | null = null;

  parser.onopentag = (node) => {
    const attrs = node.attributes as Record<string, string>;
    if (node.name === 'programme') {
      current = { epgId: (attrs.channel ?? '').trim(), start: parseXmltvTime(attrs.start), end: parseXmltvTime(attrs.stop), title: '', description: '', category: '' };
    } else if (current && (node.name === 'title' || node.name === 'desc' || node.name === 'category')) {
      field = node.name;
      text = '';
    }
  };
  parser.ontext = (t) => { if (field) text += t; };
  parser.oncdata = (t) => { if (field) text += t; };
  parser.onclosetag = (name) => {
    if (current && field && name === field) {
      const value = text.trim().replace(/\s+/g, ' ');
      // The first title, description and category win (they are usually in the main language).
      if (field === 'title' && !current.title) current.title = value.slice(0, 255);
      if (field === 'desc' && !current.description) current.description = value.slice(0, 4000);
      if (field === 'category' && !current.category) current.category = value.slice(0, 120);
      field = null;
    } else if (name === 'programme' && current) {
      const p: typeof current = current;
      current = null;
      if (p.epgId && p.start && p.title) {
        // Programmes without a stop time last until the next one; one hour is a safe stand-in.
        const end = p.end && p.end > p.start ? p.end : new Date(p.start.getTime() + 3_600_000);
        keep({ epgId: p.epgId.slice(0, 255), start: p.start, end, title: p.title, description: p.description, category: p.category });
      }
    }
  };
  parser.onerror = (err) => { failure = err; };
  parser.write(xml).close();
  if (failure) throw failure;
}
