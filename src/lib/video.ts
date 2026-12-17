/** YouTube / Vimeo links -> embeddable player URLs. Shared by server and app. */
export function videoEmbed(url: string): { embedUrl: string; thumbnail: string | null } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m)\./, '');
  let yt: string | null = null;
  if (host === 'youtu.be') yt = u.pathname.slice(1);
  else if (host === 'youtube.com') {
    yt = u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{6,})/)?.[1] ?? null;
  }
  if (yt && /^[\w-]{6,}$/.test(yt))
    return { embedUrl: `https://www.youtube-nocookie.com/embed/${yt}`, thumbnail: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` };
  const vimeo = host === 'vimeo.com' ? u.pathname.match(/^\/(\d+)/)?.[1] : null;
  if (vimeo) return { embedUrl: `https://player.vimeo.com/video/${vimeo}`, thumbnail: null };
  return null;
}
