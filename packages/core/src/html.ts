/**
 * Tiny dependency-free HTML helpers. They work the same in Node, browsers and
 * old TV web engines (no DOMParser needed) and never execute anything from the page.
 */
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+|#39);/gi, (m, e: string) => {
    if (ENT[e]) return ENT[e];
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    return m;
  });
}

export function stripTags(s: string): string {
  return decodeEntities(s.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function attr(tag: string, name: string): string | undefined {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  if (!m) return undefined;
  return decodeEntities(m[1] ?? m[2] ?? m[3] ?? '');
}

export interface Anchor {
  href: string; // absolute
  rawHref: string;
  text: string;
  inner: string;
  /** index in the source html (useful to read text that follows, e.g. autoindex dates) */
  end: number;
}

export function anchors(html: string, base: string): Anchor[] {
  const out: Anchor[] = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const raw = attr(' ' + m[1], 'href');
    if (!raw || raw.startsWith('javascript:') || raw.startsWith('mailto:') || raw.startsWith('tel:')) continue;
    let href: string;
    try {
      href = new URL(raw, base).toString();
    } catch {
      continue;
    }
    out.push({ href, rawHref: raw, text: stripTags(m[2]), inner: m[2], end: re.lastIndex });
  }
  return out;
}

export function firstImg(html: string, base: string): { src?: string; alt?: string } {
  const m = html.match(/<img\b[^>]*>/i);
  if (!m) return {};
  const src = attr(m[0], 'data-src') || attr(m[0], 'src');
  let abs: string | undefined;
  try {
    abs = src ? new URL(src, base).toString() : undefined;
  } catch {
    abs = undefined;
  }
  return { src: abs, alt: attr(m[0], 'alt') };
}

export function titleOf(html: string): string {
  return stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
}

/** Every http(s) URL in a text that points at playable media. */
export function mediaUrls(text: string, base?: string): string[] {
  const set = new Set<string>();
  const re = /https?:\/\/[^\s"'<>`\\]+?\.(?:mp4|mkv|m4v|avi|webm|m3u8|mpd|ts)(?:\/(?:index|master)\.(?:m3u8|vtt|mpd))?(?:\?[^\s"'<>`\\]*)?(?=["'<>\s`\\]|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) set.add(decodeEntities(m[0]));
  if (base) {
    // relative <source src="/hls/.../file.mp4/master.m3u8"> / <video src="..."> (CinePlex and friends)
    const rel = /<(?:source|video)\b[^>]*?\bsrc\s*=\s*["']([^"'$`{}]+?\.(?:mp4|mkv|m4v|webm|m3u8|mpd)(?:\?[^"']*)?)["']/gi;
    while ((m = rel.exec(text))) {
      try {
        set.add(new URL(decodeEntities(m[1]), base).toString());
      } catch {
        /* ignore bad url */
      }
    }
  }
  return [...set];
}
