import fs from "node:fs";

const file = "data/runtimes.json";
const known = JSON.parse(fs.readFileSync(file, "utf8"));
const cache = new Map();

function filmURL(link) {
  if (/^https:\/\/boxd\.it\/[a-zA-Z0-9]+\/?$/.test(link)) return link;
  const match = /^https:\/\/letterboxd\.com\/(?:[\w-]+\/)?film\/([\w-]+)\//.exec(link);
  return match && "https://letterboxd.com/film/" + match[1] + "/";
}

async function fetchMinutes(url, signal) {
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    const html = await response.text();
    const minutes = html.match(/text-footer[^>]*>\s*(\d+)(?:&nbsp;|\s)+mins?\b/i);
    if (minutes) return Number(minutes[1]);
    const iso = html.match(/"duration"\s*:\s*"PT(?:(\d+)H)?(?:(\d+)M)?"/);
    return iso ? Number(iso[1] || 0) * 60 + Number(iso[2] || 0) : null;
  } catch {
    return null;
  }
}

export function attachKnownRuntimes(entries) {
  for (const entry of entries) {
    const url = filmURL(entry.link);
    entry.runtime = known[url] || cache.get(url) || entry.runtime || null;
  }
}

export async function addRuntimes(diary, today, backfill = false) {
  const entries = backfill ? diary : diary.filter(e => {
    const day = e.postedDate || e.watchedDate;
    return day?.startsWith(today.slice(0, 4) + "-") && day <= today;
  });
  const urls = [...new Set(entries.map(e => filmURL(e.link)))].filter(url => url && !known[url] && !cache.has(url));
  const deadline = backfill ? null : AbortSignal.timeout(4000);
  async function worker() {
    while (urls.length && !deadline?.aborted) {
      const url = urls.shift();
      const minutes = await fetchMinutes(url, deadline || AbortSignal.timeout(7000));
      if (minutes) cache.set(url, minutes);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  attachKnownRuntimes(diary);
  if (backfill) {
    for (const [url, minutes] of cache) known[url] = minutes;
    fs.writeFileSync(file, JSON.stringify(known, Object.keys(known).sort(), 2) + "\n");
    console.log(entries.length, "entries. Missing:", entries.filter(e => !e.runtime).map(e => e.title));
  }
}
