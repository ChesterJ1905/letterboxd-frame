import handler from "./api/data.js";
import { addRuntimes } from "./runtimes.mjs";

let payload;
await handler({}, { setHeader() {}, status() { return this; }, json(value) { payload = value; } });
if (!payload?.diary) throw Error("Diary unavailable");
const today = new Intl.DateTimeFormat("sv-SE", {timeZone: "America/New_York"}).format(new Date());
const entries = [...payload.diary, ...payload.movies, ...payload.top100,
  ...Object.values(payload.yearLists).flat(), ...payload.lists.flatMap(list => list.items)];
await addRuntimes(entries, today, true);
