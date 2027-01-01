'use client';

const posters = new Map<string, Promise<string | null>>();
let queue: Promise<unknown> = Promise.resolve();

/** One still per clip. A wall of <video> tags would exhaust the decoders on a phone. */
export function getPoster(id: string, url: string): Promise<string | null> {
  const key = `${id}|${url}`;
  let poster = posters.get(key);
  if (!poster) {
    poster = queue.then(() => grab(url));
    queue = poster;
    posters.set(key, poster);
  }
  return poster;
}

async function grab(url: string): Promise<string | null> {
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  try {
    return await new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), 8000);
      const finish = (r: string | null) => {
        clearTimeout(timer);
        resolve(r);
      };
      v.onloadeddata = () => {
        v.currentTime = Math.min(0.5, (Number.isFinite(v.duration) ? v.duration : 1) / 2);
      };
      v.onseeked = () => {
        const c = document.createElement('canvas');
        c.width = 168;
        c.height = 216;
        const scale = Math.max(c.width / v.videoWidth, c.height / v.videoHeight);
        const w = v.videoWidth * scale;
        const h = v.videoHeight * scale;
        c.getContext('2d')?.drawImage(v, (c.width - w) / 2, (c.height - h) / 2, w, h);
        finish(c.toDataURL('image/jpeg', 0.8));
      };
      v.onerror = () => finish(null);
      v.src = url;
    });
  } catch {
    return null;
  } finally {
    v.removeAttribute('src');
    v.load();
  }
}
