import fs from "node:fs";
import {syncLists, feedLists, addPosters} from "./lists.mjs";

const snapshot = JSON.parse(fs.readFileSync("data/letterboxd-export.json"));
let feed = [];
try {
  const rss = await fetch("https://letterboxd.com/henry_johnston/rss/", {signal:AbortSignal.timeout(7000)});
  if (rss.ok) feed = feedLists(await rss.text());
} catch {}
const { lists, removed, verified } = await syncLists(snapshot, feed, true);
console.log("Verified", verified.length, "lists. Retained", lists.length, "Removed", removed.length);
if (!verified.length) throw Error("No public lists could be refreshed");
const posters = new Map(snapshot.movies.map(movie => [movie.filmUrl, movie.poster]));
for (const list of Object.values(snapshot.lists)) {
  for (const item of list.items) if (item.poster) posters.set(item.url, item.poster);
}
const items = lists.flatMap(list => list.items);
await addPosters(items.filter(item => !posters.get(item.link)), true);
const previous = JSON.parse(fs.readFileSync("data/lists.json"));
if (!previous.version || JSON.stringify([previous.lists, previous.removed]) !== JSON.stringify([lists, removed])) {
  fs.writeFileSync("data/lists.json", JSON.stringify({version:Date.now(), lists, removed}) + "\n");
}
