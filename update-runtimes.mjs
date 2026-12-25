import fs from "node:fs";
import handler from "./api/data.js";
import { addRuntimes } from "./runtimes.mjs";

let payload;
await handler({}, { setHeader() {}, status() { return this; }, json(value) { payload = value; } });
if (!payload?.diary) throw Error("Diary unavailable");
const today = new Intl.DateTimeFormat("sv-SE", {timeZone: "America/New_York"}).format(new Date());
const entries = [...payload.reviewEvents, ...payload.diary, ...payload.movies, ...payload.top100,
  ...Object.values(payload.yearLists).flat(), ...payload.lists.flatMap(list => list.items)];
await addRuntimes(entries, today, true);
const events = payload.reviewEvents.filter(row => row.pubDate)
  .map(({id, title, year, pubDate, link}) => ({id, title, year, pubDate, link}))
  .sort((a,b) => Date.parse(a.pubDate) - Date.parse(b.pubDate));
fs.writeFileSync("data/review-events.json", JSON.stringify(events, null, 2) + "\n");
