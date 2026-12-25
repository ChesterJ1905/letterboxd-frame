import fs from "node:fs";

const profile = "https://letterboxd.com/henry_johnston/";
const short = "https://boxd.it/";
const saved = JSON.parse(fs.readFileSync("data/lists.json", "utf8"));

function decode(s) {
  return s.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}
function attr(tag, name) {
  const found = tag.match(new RegExp("\\b" + name + "=[\"'](.*?)(?=[\"'](?:\\s|/?>|$))", "i"));
  return found ? decode(found[1]).trim() : "";
}
function listLink(value) {
  try {
    const u = new URL(value, profile);
    if (u.origin !== "https://letterboxd.com" || u.username || u.password) return null;
    const slug = u.pathname.match(/^\/henry_johnston\/list\/([^/]+)\/?$/i)?.[1];
    if (slug) return profile + "list/" + slug + "/";
  } catch {}
  return null;
}
export function feedLists(xml) {
  return [...xml.matchAll(/<link>([^<]+)<\/link>/gi)].map(m => listLink(m[1])).filter(Boolean);
}
async function page(url, signal) {
  const response = await fetch(url, { cache: "no-store", signal: signal || AbortSignal.timeout(6500) });
  if (!response.ok) throw Object.assign(Error("HTTP " + response.status), { status: response.status });
  return { html: await response.text(), url: response.url || url };
}
function nextPage(html, url, base) {
  const tag = html.match(/<a\b[^>]*(?:rel=["']next["']|class=["'][^"']*\bnext\b[^"']*["'])[^>]*>/i);
  if (!tag) return null;
  const next = new URL(attr(tag[0], "href"), url).href;
  if (!base || !next.startsWith(base) || !/^page\/\d+\/$/.test(next.slice(base.length))) {
    throw Error("Invalid pagination");
  }
  return next;
}
export async function directory(signal) {
  const base = profile + "lists/";
  const urls = new Set(), visited = new Set();
  let url = base;
  try {
    while (url && !visited.has(url)) {
      visited.add(url);
      const { html } = await page(url, signal);
      const before = urls.size;
      for (const tag of html.match(/<a\b[^>]*>/gi) || []) {
        const link = listLink(attr(tag, "href"));
        if (link) urls.add(link);
      }
      if (before === urls.size) break;
      url = nextPage(html, url, base);
    }
  } catch {
    // A blocked or incomplete directory never implies deletion.
  }
  return [...urls];
}

export async function readList(ref, signal) {
  let url = ref;
  const visited = new Set(), ids = new Set(), items = [];
  let id, name, canonical, total;
  while (url) {
    if (visited.has(url)) throw Error("Repeated page");
    visited.add(url);
    let response;
    try {
      response = await page(url, signal);
    } catch (error) {
      if (visited.size === 1 && [404, 410].includes(error.status)) return null;
      throw error;
    }
    const { html } = response;
    const lid = JSON.parse(attr(html, "data-list-identifier")).lid;
    if (!/^[a-zA-Z0-9]+$/.test(lid || "")) throw Error("Missing list ID");
    if (!id) {
      id = short + lid;
      name = attr(html, "data-list-name");
      canonical = listLink(response.url);
      if (!canonical || !name || (ref.startsWith(short) && ref !== id)) throw Error("Unexpected list");
      const count = html.match(/A list of ([\d,]+) films? compiled on Letterboxd/i);
      if (!count) throw Error("Missing list size");
      total = Number(count[1].replace(/,/g, ""));
    } else if (short + lid !== id) throw Error("Changed list");
    const blocks = html.match(/<li\b[^>]*data-object-id=["']filmListEntry:[^>]*>[\s\S]*?<\/li>/gi) || [];
    for (const block of blocks) {
      const film = JSON.parse(attr(block, "data-postered-identifier")).lid;
      const parts = attr(block, "data-item-name").match(/^(.+) \((\d{4})\)$/);
      if (!parts || !/^[a-zA-Z0-9]+$/.test(film || "") || ids.has(film)) throw Error("Invalid film");
      ids.add(film);
      const stars = Number(attr(block, "data-owner-rating"));
      items.push({ title: parts[1], year: Number(parts[2]), link: short + film,
        rating: stars >= 1 && stars <= 10 ? stars / 2 : null });
    }
    url = items.length < total ? nextPage(html, response.url, canonical) : null;
  }
  if (items.length !== total) throw Error("Incomplete list");
  return { id, name, url: canonical, items };
}

async function workers(tasks, work, signal) {
  let index = 0;
  await Promise.all(Array.from({length: 4}, async () => {
    while (index < tasks.length && !signal?.aborted) await work(tasks[index++]);
  }));
}

export async function syncLists(snapshot, feed, full = false) {
  const signal = full ? undefined : AbortSignal.timeout(6000);
  const found = await directory(full ? undefined : AbortSignal.timeout(2200));
  const refs = new Map(saved.lists.map(l => [l.url, l.id]));
  const cachedPosters = new Map(saved.lists.flatMap(l => l.items.filter(i => i.poster).map(i => [i.link, i.poster])));
  const ids = [...new Set([...Object.values(snapshot.lists).map(l => l.url), ...refs.values()])];
  const offset = Math.floor(Date.now() / 300000) * 4 % ids.length;
  // A newly published year list may not be in the rolling feed yet.
  const year = Number(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric"
  }).format(new Date()));
  const yearLinks = [year, year + 1].filter(y => !saved.lists.some(list => list.name === String(y)))
    .map(y => profile + "list/" + y + "/");
  const changed = [...feed, ...yearLinks, ...found].map(url => refs.get(url) || url);
  const targets = [...new Set([snapshot.top100.url, ...changed.filter(v => !ids.includes(v)),
    ...feed.map(url => refs.get(url) || url), ...(full ? ids : ids.concat(ids).slice(offset, offset + 4))])];
  const lists = new Map(saved.lists.map(list => [list.id, list]));
  const removed = new Set(saved.removed);
  const verified = new Set();
  await workers(targets, async ref => {
    try {
      const list = await readList(ref, signal);
      if (!list) {
        if (ref.startsWith(short)) {
          lists.delete(ref);
          removed.add(ref);
        }
        return;
      }
      for (const item of list.items) if (cachedPosters.has(item.link)) item.poster = cachedPosters.get(item.link);
      lists.set(list.id, list);
      removed.delete(list.id);
      verified.add(list.id);
    } catch (error) {
      if (full) console.warn(ref, error.message);
    }
  }, signal);
  return { lists: [...lists.values()].sort((a,b) => a.id.localeCompare(b.id)),
    removed: [...removed].sort(), verified: [...verified] };
}

const posterCache = new Map();
export async function addPosters(items, full = false) {
  const signal = full ? undefined : AbortSignal.timeout(1700);
  const links = [...new Set(items.filter(i => !i.poster && !posterCache.has(i.link)).map(i => i.link))];
  await workers(full ? links : links.slice(0, 8), async link => {
    if (!/^https:\/\/boxd\.it\/[a-zA-Z0-9]+$/.test(link) || posterCache.has(link)) return;
    try {
      const {html} = await page(link, signal);
      const poster = html.match(/"image"\s*:\s*"(https:\/\/a\.ltrbxd\.com\/resized\/(?:film-poster|sm\/upload)\/[^"]+)"/)?.[1];
      if (poster) posterCache.set(link, poster);
    } catch {}
  }, signal);
  for (const item of items) {
    if (!item.poster && posterCache.has(item.link)) item.poster = posterCache.get(item.link);
  }
}

// Keep the movie account's diary separate from ranked lists, including unwatched titles.
export async function listData(snapshot, movies, feed) {
  const inventory = await syncLists(snapshot, feed);
  const artwork = new Map();
  const byLink = new Map(movies.map(movie => [movie.link, movie]));
  const byName = new Map(movies.map(movie => [movie.title + "|" + movie.year, movie]));
  for (const list of [...Object.values(snapshot.lists), ...saved.lists]) {
    for (const item of list.items) if (item.poster) artwork.set(item.link || item.url, item.poster);
  }
  const yearLists = {}, yearIds = {}, lists = [];
  let top100 = [];
  for (const list of inventory.lists) {
    const items = list.items.map((film, index) => {
      const match = byLink.get(film.link) || byName.get(film.title + "|" + film.year);
      return { ...film, position: index + 1, poster: film.poster || match?.poster || artwork.get(film.link) || "",
        watchedDate: match?.watchedDate || null, review: match?.review || null };
    });
    if (list.id === snapshot.top100.url) top100 = items;
    else if (/^\d{4}$/.test(list.name)) {
      yearLists[list.name] = items;
      yearIds[list.name] = list.id;
    } else lists.push({id:list.id, name:list.name, items});
  }
  await addPosters([...Object.values(yearLists).flat(), ...top100, ...lists.flatMap(l => l.items)]);
  return { yearLists, yearIds, lists, top100, top100Id:snapshot.top100.url,
    verifiedLists:inventory.verified, removedLists:inventory.removed, listVersion:saved.version };
}
