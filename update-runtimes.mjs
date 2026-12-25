import handler from "./api/data.js";
import { addRuntimes } from "./runtimes.mjs";

let payload;
await handler({}, { setHeader() {}, status() { return this; }, json(value) { payload = value; } });
if (!payload?.diary) throw Error("Diary unavailable");
const today = new Intl.DateTimeFormat("sv-SE", {timeZone: "America/New_York"}).format(new Date());
await addRuntimes(payload.diary, today, true);
