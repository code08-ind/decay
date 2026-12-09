// Release notes (GitHub release bodies, Markdown) as HTML for /changelog. Only what the
// notes use: paragraphs, "- " lists, **bold**, `code`, [links](https://…) and "### "
// headings. Everything is escaped first, so a release body can't inject markup.

export interface Release {
  version: string;
  name: string;
  date: string | null;
  url: string;
  html: string;
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

function inline(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
}

export function notesToHtml(md: string): string {
  const out: string[] = [];
  let list: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    if (list.length) out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join('')}</ul>`);
    para = [];
    list = [];
  };
  for (const raw of md.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
    } else if (/^#{1,4}\s/.test(line)) {
      flush();
      out.push(`<h3>${inline(line.replace(/^#+\s*/, ''))}</h3>`);
    } else if (/^[-*]\s/.test(line)) {
      if (para.length) {
        out.push(`<p>${inline(para.join(' '))}</p>`);
        para = [];
      }
      list.push(line.slice(2));
    } else if (list.length && raw.startsWith('  ')) {
      list[list.length - 1] += ` ${line}`;
    } else {
      if (list.length) flush();
      para.push(line);
    }
  }
  flush();
  return out.join('\n');
}

interface GitHubRelease {
  tag_name: string;
  name: string | null;
  body: string | null;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  html_url: string;
}

/** The published, stable releases, newest first. */
export function toReleases(list: unknown): Release[] {
  if (!Array.isArray(list)) return [];
  return (list as GitHubRelease[])
    .filter((r) => !r.draft && !r.prerelease && /^v?\d+\.\d+\.\d+$/.test(r.tag_name))
    .map((r) => ({
      version: r.tag_name.replace(/^v/, ''),
      name: r.name ?? r.tag_name,
      date: r.published_at,
      url: r.html_url,
      html: notesToHtml(r.body ?? ''),
    }));
}

export const formatDay = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    : '';
