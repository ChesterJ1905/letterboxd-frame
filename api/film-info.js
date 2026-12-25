import {addRuntimes} from "../runtimes.mjs";
import {addPosters} from "../lists.mjs";

// Imports stay in the browser. This endpoint accepts only small batches of public film IDs.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const ids = req.body;
  if (!Array.isArray(ids) || !ids.length || ids.length > 8 ||
      !ids.every(id => typeof id === "string" && /^[a-zA-Z0-9]{1,16}$/.test(id))) {
    return res.status(400).end();
  }
  const today = new Date().toISOString().slice(0, 10);
  const entries = ids.map(id => ({id, link:"https://boxd.it/" + id, watchedDate:today}));
  await Promise.all([addRuntimes(entries, today), addPosters(entries)]);
  return res.status(200).json(entries.map(({id, runtime, poster}) => ({id, runtime, poster})));
}
