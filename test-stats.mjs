import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import handler from "./api/data.js";

const read = file => fs.readFileSync(file, "utf8");
global.fetch = async () => ({ ok: false });
let payload;
await handler({}, {
  setHeader() {}, status(n) { assert.equal(n, 200); return this; },
  json(value) { payload = value; }
});
const element = { addEventListener() {}, classList: { contains: () => true } };
const context = vm.createContext({
  document: { ...element, getElementById: () => element,
    createElement: () => ({ get value() { return this.innerHTML; } }) },
  window: element, payload, assert, clearTimeout() {}, setTimeout() {},
  console: { error(...args) { throw Error(args.join(" ")); } }
});
const modes = ["starHistogram", "watchTime", "releaseHistogram", "bestYears", "worstYears"];
for (const mode of modes) assert.ok(read("index.html").includes('data-mode="' + mode + '"'));
assert.doesNotMatch(read("index.html"), /yearToDate|Letterboxd Lists|yearListModes/);
context.modes = modes;
vm.runInContext(read("script.js").split("// Start the frame.")[0] + `
  const first = { username:"Henry", exportedAt:"2026-10-07", feedStart:Date.parse("2026-12-16"),
    fetchedAt:Date.parse("2026-12-25"), movies:[{ title:"Recent", year:2026 }],
    diary:[{title:"Recent", year:2026, watchedDate:"2026-12-19", runtime:91}] };
  retainHistory(first, null);
  assert.ok(first.gapYears.includes(2026));
  const next = { ...first, movies:[], diary:[] };
  retainHistory(next, first);
  retainHistory(next, first);
  assert.equal(next.diary.length, 1);
  assert.equal(next.movies.length, 1);
  assert.equal(next.diary[0].runtime, 91);
  const fresh = { ...first, exportedAt:"2026-12-26", movies:[], diary:[] };
  retainHistory(fresh, first);
  assert.equal(fresh.diary.length, 0);
  assert.equal(fresh.gapYears.length, 0);
  const cached = { diary: [{title:"Recent",year:2026,runtime:null}],
    yearLists: {2026:[{title:"Recent",year:2026,runtime:88}]} };
  restoreRuntimes(cached);
  assert.equal(cached.diary[0].runtime,88);
  settings.modes = { yearToDate:true, "list:old":true, facts:true };
  data = payload;
  buildSlideQueue();
  assert.ok(!slideQueue.includes("yearToDate"));
  assert.equal(enabledModes().join(), "facts");
  for (const mode of modes) {
    settings.modes = { [mode]: true };
    buildSlideQueue();
    assert.equal(slideQueue.join(), mode);
    showSlide(0);
    assert.ok(slideRoot.innerHTML.includes("stats-view"), mode);
  }
  settings.modes = { facts: true };
  buildSlideQueue();
  assert.ok(!slideQueue.some(mode => modes.includes(mode)));
  data = { movies: [
    {title:"A", year:1972, rating:5, watchCount:4}, {title:"B", year:1972, rating:3},
    {title:"C", year:1972, rating:4}, {title:"D", year:1975, rating:1},
    {title:"E", year:1975, rating:2}, {title:"F", year:1975, rating:3},
    {title:"G", year:1973, rating:5}, {title:"H", year:1973, rating:5},
    {title:"I", year:1973, rating:null}
  ], diary: [
    {watchedDate:"2025-12-31", rating:1, runtime:150},
    {watchedDate:"2026-01-01", rating:0.5, runtime:100},
    {watchedDate:"2026-07-19", rating:5, runtime:100},
    {watchedDate:"2026-07-19", rating:null, runtime:null},
    {watchedDate:"2026-07-20", rating:2, runtime:100}
  ]};
  assert.equal(rankedYears(false).length, 2);
  assert.equal(rankedYears(false)[0].year, 1972);
  assert.equal(rankedYears(false)[0].average, 4);
  assert.equal(rankedYears(true)[0].year, 1975);
  renderReleaseHistogram();
  assert.ok(slideRoot.innerHTML.includes("1972"));
  assert.equal(slideRoot.innerHTML.split('class="bin"').length - 1, 4);
  renderStarHistogram("2026-07-19");
  assert.ok(slideRoot.innerHTML.includes("2 ratings"));
  assert.ok(slideRoot.innerHTML.includes("2.75"));
  assert.equal(slideRoot.innerHTML.split('class="bin"').length - 1, 10);
  renderWatchTime("2026-07-19");
  assert.ok(slideRoot.innerHTML.includes("3<small>h</small> 20<small>m"));
  assert.ok(slideRoot.innerHTML.includes("Missing runtimes for 1"));
`, context);
console.log("Five standalone modes, dates, ratings, runtime and release-year rankings passed.");

import {feedLists, readList, directory, listData} from "./lists.mjs";
const base = "https://letterboxd.com/henry_johnston/";
const url = base + "list/2027/";
const id = "https://boxd.it/NewYear";
const pages = new Map();
global.fetch = async target => {
  const html = pages.get(target);
  return {ok: typeof html === "string", status:html ?? 503, url:target === id ? url : target,
    text:async () => html};
};
const film = (name, stars) => `<li data-owner-rating="${stars}" data-object-id="filmListEntry:${name}">
  <div data-item-name="${name} (2024)" data-postered-identifier='{&quot;lid&quot;:&quot;${name}&quot;}'></div></li>`;
function page(name, n, items) {
  return `<div data-list-name="${name}" data-list-identifier='{&#034;lid&#034;:&#034;NewYear&#034;}'>
    A list of ${n} films compiled on Letterboxd ${items}</div>`;
}
pages.set(base + "lists/", '<a href="/henry_johnston/list/2027/">2027</a>');
assert.deepEqual(await directory(), [url]);
pages.clear();
const feed = feedLists("<link>" + url + "</link><link>https://example.org/list/2027/</link>");
assert.deepEqual(feed, [url]);
pages.set(url, page("2027", 3, film("FirstFilm", 8) + film("SecondFilm", 10) + '<a rel="next" href="' + url + 'page/2/">Next</a>'));
pages.set(url + "page/2/", page("2027",3,film("ThirdFilm", 9)));
const snapshot = JSON.parse(read("data/letterboxd-export.json"));
const created = await listData(snapshot, [], feed);
assert.equal(created.yearIds["2027"], id);
assert.deepEqual(created.yearLists["2027"].map(item => item.position), [1,2,3]);
assert.deepEqual(created.yearLists["2027"].map(item => item.rating), [4,5,4.5]);
pages.set(url, page("2027", 2, film("SecondFilm", 4) + film("NewFilm", 6)));
const edited = await listData(snapshot, [], feed);
assert.deepEqual(edited.yearLists["2027"].map(item => item.title), ["SecondFilm","NewFilm"]);
pages.set(url, page("2027", 4, film("Partial", 8)));
await assert.rejects(readList(url), /Incomplete/);
const outage = await listData(snapshot, [], feed);
pages.set(url, page("Collection", 1, film("NewFilm", 7)));
const renamed = await listData(snapshot, [], feed);
assert.ok(renamed.lists.some(list => list.id === id && list.name === "Collection"));
pages.set(id,404);
assert.equal(await readList(id), null);
Object.assign(context, {created, edited, outage, renamed});
vm.runInContext(`
  data = created;
  assert.ok(getAvailableYears().includes("2027"));
  assert.equal(rankedYears(false).find(row => row.year === 2027).average, 4.5);
  assert.equal(releaseStats().find(row => row.year === 2027).films, 3);
  renderYearRecap("2027");
  assert.ok(slideRoot.innerHTML.indexOf("FirstFilm") < slideRoot.innerHTML.indexOf("SecondFilm"));
  retainLists(edited, created);
  data = edited;
  assert.ok(!rankedYears(true).some(row => row.year === 2027));
  assert.ok(!rankedYears(false).some(row => row.year === 2027));
  renderYearRecap("2027");
  assert.ok(!slideRoot.innerHTML.includes("FirstFilm"));
  retainLists(outage, edited);
  assert.equal(outage.yearLists["2027"][0].title,"SecondFilm");
  retainLists(renamed, outage);
  assert.ok(!renamed.yearLists["2027"]);
  data = renamed;
  const deleted = { yearIds:{}, lists:[], removedLists:["https://boxd.it/NewYear"] };
  retainLists(deleted, renamed);
  assert.ok(!deleted.lists.some(list => list.name === "Collection"));
`,context);
console.log("List discovery, pagination, year averages, recap, edits, fallback, rename and removal passed.");
