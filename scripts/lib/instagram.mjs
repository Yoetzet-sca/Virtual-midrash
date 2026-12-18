// Instagram's official route for reading another account's public posts: "Business Discovery" in the Instagram API
// with Facebook Login. The SCA's own professional account asks, by username, for a public Business or Creator
// account's posts. Nothing is scraped; a personal (non-professional) account cannot be read this way.
const API = 'https://graph.facebook.com/v25.0';
const FIELDS = 'id,caption,media_type,media_product_type,permalink,timestamp';

export const discoveryUrl = (igUserId, username, after) =>
  `${API}/${encodeURIComponent(igUserId)}?fields=${encodeURIComponent(`business_discovery.username(${username}){username,media${after ? `.after(${after})` : ''}.limit(50){${FIELDS}}}`)}`;

// The short code in a permalink: instagram.com/reel/DgNW…/ or /p/DgNW…/
const codeOf = (link) => (/instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p|tv)\/([\w-]{5,})/.exec(String(link || '')) || [])[1] || '';

// A title from a caption: its first line, without hashtags or @names, cut at a sentence or at 90 characters.
export function titleFromCaption(caption) {
  const line = String(caption || '').split(/\r?\n/).map((l) => l.replace(/[#@][\w.]+/g, ' ').replace(/\s+/g, ' ').trim()).find((l) => /[\p{L}\p{N}]/u.test(l)) || '';
  if (line.length <= 90) return line;
  const sentence = /^(.{20,90}?[.!?])(\s|$)/.exec(line);
  return sentence ? sentence[1] : line.slice(0, 88).replace(/\s+\S*$/, '') + '…';
}

// The videos in one page of an answer, and where the next page starts. Photos and albums are left out.
export function parseDiscovery(body) {
  const media = body?.business_discovery?.media || {};
  const videos = [];
  for (const m of media.data || []) {
    if (m.media_type !== 'VIDEO' && m.media_product_type !== 'REELS') continue;
    const code = codeOf(m.permalink);
    if (!code) continue;
    videos.push({ code, title: titleFromCaption(m.caption), date: String(m.timestamp || '').slice(0, 10) });
  }
  return { videos, after: media.paging?.cursors?.after && (media.data || []).length ? media.paging.cursors.after : '' };
}

// Why Instagram said no, in words staff can act on.
export function discoveryProblem(body, username) {
  const e = body?.error;
  if (!e) return '';
  if (e.code === 190) return 'the Instagram key has expired or was withdrawn — make a new one and save it as INSTAGRAM_TOKEN';
  if (e.code === 110 || /cannot be found|Invalid user id/i.test(e.message || '')) return `@${username} could not be read — the account is private, personal (not a Business or Creator account), or the name is misspelled`;
  if (e.code === 4 || e.code === 17 || e.code === 32) return 'Instagram asked us to slow down; the next update will try again';
  return `Instagram answered: ${e.message || 'an error'} (code ${e.code})`;
}

// Every video on one account, newest first. `get` fetches a URL and returns the parsed answer.
export async function accountVideos(get, igUserId, username, maxPages = 20) {
  const all = []; let after = '';
  for (let i = 0; i < maxPages; i++) {
    const body = await get(discoveryUrl(igUserId, username, after));
    const problem = discoveryProblem(body, username);
    if (problem) return { videos: all, problem };
    const page = parseDiscovery(body);
    all.push(...page.videos);
    if (!page.after) break;
    after = page.after;
  }
  return { videos: all, problem: '' };
}
