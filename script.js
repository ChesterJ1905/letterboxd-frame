
const DEFAULT_SETTINGS = {
  modes: {
    random: true,
    recentReviews: true,
    starHistogram: true,
    watchTime: true,
    releaseHistogram: true,
    bestYears: true,
    worstYears: true,
    facts: true,
    yearAgoToday: true,
    topRated: true,
    recent: true,
    favorites: false,
    yearRecap: true,
    top100: true,
    worst: true
  },
  backgroundColor1: "#0b1117",
  backgroundColor2: "#182d3d",
  brightness: 100,
  playback: "rotation",
  slideDuration: 20000
};

let data = null;
let settings = loadSettings();
let slideQueue = [];
let slideOptions = new Map();
let modePools = [];
let allSlides = [];
let slideIndex = 0;
let paused = false;
let slideTimer = null;
let iconTimer = null;
let retryTimer = null;
let lastUpdatedAt = null;
let top100SequenceIndex = 0;
let loadingData = false;

const $ = id => document.getElementById(id);

const slideRoot = $("slideRoot");
const backgroundImage = $("backgroundImage");
const settingsPanel = $("settingsPanel");
const playStateIcon = $("playStateIcon");
const settingsHotspot = $("settingsHotspot");

const backgroundColor1Input = $("backgroundColor1");
const backgroundColor2Input = $("backgroundColor2");
const backgroundColor1Value = $("backgroundColor1Value");
const backgroundColor2Value = $("backgroundColor2Value");

const brightnessSlider = $("brightnessSlider");
const brightnessValue = $("brightnessValue");
const slideDuration = $("slideDuration");
const playback = $("playback");
const playbackDescriptions = {
  rotation: "Cycle through the selected screens in shuffled order. Top 100 plays in order when selected alone.",
  mode: "Each enabled mode has an equal chance. A slide is picked at random from that mode.",
  slide: "Each individual slide has an equal chance. Modes with more slides appear more often."
};

function describePlayback() {
  $("playbackHelp").textContent = playbackDescriptions[playback.value];
}
playback.addEventListener("change", describePlayback);
const lastUpdatedElement = $("lastUpdated");

function cloneSettings(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadSettings() {
  try {
    const saved = JSON.parse(
      localStorage.getItem("movieFrameSettings") || "{}"
    );

    if (saved.backgroundColor && !saved.backgroundColor1) {
      saved.backgroundColor1 = saved.backgroundColor;
    }

    if (saved.modes && saved.modes.yearAgoToday === undefined) {
      saved.modes.yearAgoToday = saved.modes.facts ?? DEFAULT_SETTINGS.modes.yearAgoToday;
    }
    return Object.assign({}, DEFAULT_SETTINGS, saved, {
      modes: Object.assign(
        {},
        DEFAULT_SETTINGS.modes,
        saved.modes || {}
      )
    });
  } catch (error) {
    return cloneSettings(DEFAULT_SETTINGS);
  }
}

function saveSettings() {
  try {
    localStorage.setItem(
      "movieFrameSettings",
      JSON.stringify(settings)
    );
  } catch (error) {
    console.warn("Unable to save settings", error);
  }
}

function saveCachedData() {
  try {
    localStorage.setItem(
      "movieFrameCachedData",
      JSON.stringify(data)
    );

    localStorage.setItem(
      "movieFrameCachedDate",
      lastUpdatedAt.toISOString()
    );
  } catch (error) {
    console.warn("Unable to cache movie data", error);
  }
}

function loadCachedData() {
  try {
    const cached = localStorage.getItem(
      "movieFrameCachedData"
    );

    if (!cached) return false;

    const parsed = JSON.parse(cached);

    if (!parsed || typeof parsed !== "object") {
      return false;
    }

    restoreRuntimes(parsed);
    data = parsed;

    const savedDate = localStorage.getItem(
      "movieFrameCachedDate"
    );

    if (savedDate) {
      lastUpdatedAt = new Date(savedDate);
    }

    updateLastUpdated();
    buildSlideQueue();
    showSlide(0);

    return true;
  } catch (error) {
    return false;
  }
}

// The feed is a rolling window. Carry forward observed watches until the
// next export replaces the snapshot, keeping the newest metadata on overlap.
function retainHistory(incoming, previous) {
  if (!incoming.exportedAt || !incoming.diary || !incoming.movies) return;
  const same = previous && previous.username === incoming.username &&
    previous.exportedAt === incoming.exportedAt;
  const covered = (same && previous.coveredThrough) || Date.parse(incoming.exportedAt);
  const start = incoming.feedStart;
  incoming.coveredThrough = start ? incoming.fetchedAt : covered;
  incoming.gapYears = same ? [...(previous.gapYears || [])] : [];
  if (covered && (start || incoming.fetchedAt) > covered) {
    const from = new Date(covered).getUTCFullYear();
    const to = new Date(start || incoming.fetchedAt).getUTCFullYear();
    for (let year = from; year <= to; year++) {
      if (!incoming.gapYears.includes(year)) incoming.gapYears.push(year);
    }
  }
  if (!same) return;
  const reviews = new Map((previous.reviewEvents || []).map(row => [row.id, row]));
  for (const row of incoming.reviewEvents || []) {
    if (!row.runtime) row.runtime = reviews.get(row.id)?.runtime || null;
    reviews.set(row.id, row);
  }
  if (Array.isArray(incoming.reviewEvents) || reviews.size) incoming.reviewEvents = [...reviews.values()];
  const filmKey = item => JSON.stringify([item.title, item.year]);
  const watchKey = item => filmKey(item) + item.watchedDate;
  const watches = new Map(incoming.diary.map(item => [watchKey(item), item]));
  for (const entry of previous.diary || []) {
    const current = watches.get(watchKey(entry));
    if (!current) incoming.diary.push(entry);
    else if (!current.runtime && entry.runtime) current.runtime = entry.runtime;
  }
  const movies = new Map(incoming.movies.map(item => [filmKey(item), item]));
  for (const movie of previous.movies || []) {
    const current = movies.get(filmKey(movie));
    if (!current) incoming.movies.push(movie);
    else if (movie.watchedDate && movie.watchedDate > (current.watchedDate || "")) {
      Object.assign(current, movie);
    }
  }
}

async function loadData() {
  if (loadingData) return;

  loadingData = true;

  clearTimeout(retryTimer);

  const controller = new AbortController();

  const timeout = setTimeout(function () {
    controller.abort();
  }, 15000);

  if (!data) {
    renderEmpty("Loading Henry's movies...");
  }

  try {
    const response = await fetch("/api/data", {
      cache: "no-store",
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error("Server returned " + response.status);
    }

    let incoming = await response.json();

    if (!incoming || typeof incoming !== "object") {
      throw new Error("Invalid movie data");
    }

    const firstLoad = !data;
    const showingWatchTime = slideRoot.querySelector(".runtime-total");

    retainLists(incoming, data);
    if (localExport && Date.parse(localExport.exportedAt) >= Date.parse(incoming.exportedAt)) {
      incoming = FrameImport.merge(localExport, incoming, data, frameToday());
    }
    retainHistory(incoming, data);
    restoreRuntimes(incoming);
    data = incoming;
    lastUpdatedAt = new Date();

    saveCachedData();
    enrichImportedMovies(incoming);
    updateLastUpdated();

    const needsSlide = firstLoad || !slideQueue.length;
    buildSlideQueue();
    if (needsSlide) showSlide(0);
    else if (showingWatchTime) renderWatchTime();

  } catch (error) {
    console.error("Movie data error:", error);

    if (!data && !loadCachedData()) {
      renderEmpty(
        "Unable to load movies. Retrying..."
      );
    }

    retryTimer = setTimeout(loadData, 15000);

  } finally {
    clearTimeout(timeout);
    loadingData = false;
  }
}

function stripTags(value) {
  const textarea = document.createElement("textarea");

  textarea.innerHTML = String(value || "")
    .replace(/<[^>]*>/g, "");

  return textarea.value
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHTML(value) {
  if (value === undefined || value === null) {
    return "";
  }

  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeAttribute(value) {
  return escapeHTML(value);
}

function isRealMovie(movie) {
  if (!movie || typeof movie !== "object") {
    return false;
  }

  if (Array.isArray(movie.items)) {
    return false;
  }

  const title = stripTags(movie.title || movie.name);
  const year = Number(movie.year);

  return Boolean(title) &&
    Number.isInteger(year) &&
    year >= 1880 &&
    year <= 2100;
}

function getRealMovies() {
  if (!data || !Array.isArray(data.movies)) {
    return [];
  }

  return data.movies.filter(isRealMovie);
}

function hasReview(movie) {
  return movie && stripTags(movie.review).length > 0;
}

function getRecentReviews() {
  return getRealMovies()
    .filter(hasReview)
    .sort(function (a, b) {
      return String(b.watchedDate || "")
        .localeCompare(String(a.watchedDate || ""));
    })
    .slice(0, 5);
}

function frameLists(source) {
  if (!source?.yearIds) return [];
  const years = Object.entries(source.yearIds).map(([name, id]) => ({
    id, name, items: source.yearLists[name], year: true
  }));
  return [...(source.lists || []), ...years.sort((a, b) => b.name - a.name)];
}

function retainLists(incoming, old) {
  if (!incoming.yearIds || !old?.yearIds || incoming.username !== old.username ||
      incoming.listVersion !== old.listVersion) return;
  const verified = new Set(incoming.verifiedLists);
  const removed = new Set(incoming.removedLists);
  const current = new Map(frameLists(incoming).map(list => [list.id, list]));
  for (const list of frameLists(old)) {
    if (!verified.has(list.id) && !removed.has(list.id)) current.set(list.id, list);
  }
  for (const id of old.removedLists || []) {
    if (!verified.has(id)) {
      current.delete(id);
      removed.add(id);
    }
  }
  incoming.removedLists = [...removed];
  incoming.lists = [];
  incoming.yearIds = {};
  incoming.yearLists = {};
  for (const list of current.values()) {
    if (list.year) {
      incoming.yearIds[list.name] = list.id;
      incoming.yearLists[list.name] = list.items;
    } else incoming.lists.push(list);
  }
  if (removed.has(incoming.top100Id)) incoming.top100 = [];
  else if (!verified.has(incoming.top100Id)) incoming.top100 = old.top100;
}

function getAvailableYears() {
  const lists = data && data.yearLists
    ? data.yearLists
    : {};

  return Object.keys(lists).filter(function (year) {
    return Array.isArray(lists[year]) &&
      lists[year].length > 0;
  });
}

function enabledModes() {
  return Object.keys(DEFAULT_SETTINGS.modes).filter(key => settings.modes[key]);
}

function isTop100OnlyMode() {
  const enabled = enabledModes();

  return enabled.length === 1 &&
    enabled[0] === "top100";
}

function getSortedTop100() {
  const movies = data && Array.isArray(data.top100)
    ? data.top100
    : [];

  return movies.filter(isRealMovie).sort(
    function (a, b) {
      return Number(a.position || 999) -
        Number(b.position || 999);
    }
  );
}

function getList(name) {
  if (!data || !Array.isArray(data[name])) {
    return [];
  }

  return data[name].filter(isRealMovie);
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));

    const temp = list[i];
    list[i] = list[j];
    list[j] = temp;
  }

  return list;
}

function buildSlideQueue() {
  slideQueue = [];
  slideOptions = new Map();
  modePools = [];
  allSlides = [];
  if (!data) return;

  const movies = getRealMovies();
  const groups = new Map();
  function add(mode, type, items = [null]) {
    if (!settings.modes[mode] || !items.length) return;
    const slides = items.map(item => ({ type, item }));
    slideQueue.push(type);
    slideOptions.set(type, slides);
    if (!groups.has(mode)) groups.set(mode, []);
    for (const slide of slides) groups.get(mode).push(slide);
  }

  add("random", "random", movies.filter(hasReview));
  add("recentReviews", "recentReview", getRecentReviews());
  add("starHistogram", "starHistogram");
  add("watchTime", "watchTime");
  if (settings.modes.releaseHistogram || settings.modes.bestYears || settings.modes.worstYears) {
    const years = releaseStats();
    if (years.length) add("releaseHistogram", "releaseHistogram");
    if (years.some(row => row.rated >= 3)) {
      add("bestYears", "bestYears");
      add("worstYears", "worstYears");
    }
  }
  add("facts", "factsOverview");
  add("facts", "factsActivity");
  add("yearAgoToday", "yearAgoToday", getList("yearAgoToday"));
  add("topRated", "topRated", getList("topRated"));
  if (movies.some(movie => movie.poster)) add("recent", "recent");
  add("favorites", "favorite", getList("favorites"));
  add("top100", "top100", getSortedTop100());
  add("worst", "worst", getList("worstRated"));
  add("yearRecap", "yearRecap", getAvailableYears());

  modePools = [...groups.values()];
  allSlides = modePools.flat();
  if (!slideQueue.length) slideQueue.push("empty");
  if (settings.playback === "rotation") shuffle(slideQueue);
}

function selectSlide(type) {
  if (!allSlides.length) return { type: "empty" };
  // A fresh draw on every advance, including when only one mode is enabled.
  if (settings.playback === "mode") return pickRandom(pickRandom(modePools));
  if (settings.playback === "slide") return pickRandom(allSlides);
  const options = slideOptions.get(type);
  if (type === "top100" && isTop100OnlyMode()) {
    return options[top100SequenceIndex++ % options.length];
  }
  return pickRandom(options);
}

function pickRandom(list) {
  if (!Array.isArray(list) || !list.length) {
    return null;
  }

  return list[Math.floor(Math.random() * list.length)];
}

function showSlide(index) {
  clearTimeout(slideTimer);

  if (!slideQueue.length) return;

  if (index >= slideQueue.length) {
    if (settings.playback === "rotation") buildSlideQueue();
    index = 0;
  }

  slideIndex = index;

  const { type, item } = selectSlide(slideQueue[slideIndex]);

  try {
    switch (type) {
      case "random":
        renderMovie(
          item,
          "RANDOM REVIEW"
        );
        break;

      case "recentReview":
        renderMovie(
          item,
          "RECENT REVIEW"
        );
        break;

      case "starHistogram":
        renderStarHistogram();
        break;
      case "watchTime":
        renderWatchTime();
        break;
      case "releaseHistogram":
        renderReleaseHistogram();
        break;
      case "bestYears":
        renderYearRanks(false);
        break;
      case "worstYears":
        renderYearRanks(true);
        break;
      case "factsOverview":
        renderFactsOverview();
        break;

      case "factsActivity":
        renderFactsActivity();
        break;

      case "yearAgoToday":
        renderMovie(
          item,
          "ONE YEAR AGO TODAY"
        );
        break;

      case "topRated":
        renderMovie(
          item,
          "TOP RATED"
        );
        break;

      case "recent":
        renderRecent();
        break;

      case "favorite":
        renderMovie(
          item,
          "FAVORITE"
        );
        break;

      case "top100":
        renderMovie(item, "HENRY'S TOP 100", { top100Rank: item.position });
        break;

      case "worst":
        renderMovie(
          item,
          "WORST MOVIES"
        );
        break;

      case "yearRecap":
        renderYearRecap(
          item
        );
        break;

      default:
        renderEmpty("No movies available.");
    }
  } catch (error) {
    console.error("Slide error:", error);

    renderEmpty("Loading next movie...");
  }

  if (!paused && settingsPanel.classList.contains("hidden")) {
    scheduleNextSlide();
  }
}

function scheduleNextSlide() {
  clearTimeout(slideTimer);

  if (paused) return;

  slideTimer = setTimeout(function () {
    showSlide(slideIndex + 1);
  }, Number(settings.slideDuration) || 20000);
}

function posterURL(url, size) {
  if (!url) return "";

  const value = String(url);

  return value.replace(
    /image\.tmdb\.org\/t\/p\/(?:original|w\d+)\//,
    "image.tmdb.org/t/p/" + (size || "w342") + "/"
  );
}

function renderMovie(movie, label, options) {
  options = options || {};

  if (!isRealMovie(movie)) {
    renderEmpty("No movie available.");
    return;
  }

  const title = stripTags(movie.title || movie.name);
  const review = stripTags(movie.review);

  let rankHTML = "";

  if (options.top100Rank) {
    rankHTML = `
      <div class="top100-rank-callout">
        <span class="top100-number">
          #${escapeHTML(options.top100Rank)}
        </span>
        <span class="top100-rank-text">
          BEST MOVIE OF ALL TIME
        </span>
      </div>
    `;
  }

  slideRoot.innerHTML = `
    <section class="movie-slide">

      <div class="poster-column">
        ${
          movie.poster
          ? `<img
              class="poster"
              src="${escapeAttribute(posterURL(movie.poster))}"
              alt="${escapeAttribute(title)}"
            >`
          : `<div class="poster poster-empty">
              ${escapeHTML(title)}
            </div>`
        }
      </div>

      <div class="movie-info">

        <p class="eyebrow">
          ${escapeHTML(label)}
        </p>

        ${rankHTML}

        <h1 class="movie-title">
          ${escapeHTML(title)}
        </h1>

        <div class="movie-year">
          ${escapeHTML(movie.year)}
        </div>

        <div class="movie-rating">
          ${makeStars(movie.rating)}
        </div>

        <div class="movie-date">
          ${
            movie.watchedDate
              ? "Watched " + escapeHTML(
                  formatDate(movie.watchedDate)
                )
              : ""
          }
        </div>

        ${
          review
            ? `<div class="movie-review">
                “${escapeHTML(review)}”
              </div>`
            : ""
        }

      </div>

    </section>
  `;
}

function valueOrDash(value) {
  return value === null || value === undefined
    ? "—"
    : value;
}

function frameToday() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" }).format(new Date());
}

function thisYearsDiary(today) {
  const start = today.slice(0, 4) + "-01-01";
  return (data.diary || []).filter(e => e.watchedDate >= start && e.watchedDate <= today);
}

// Older cached watches can outlive the feed that supplied their movie link.
function restoreRuntimes(source) {
  const byLink = new Map(), byFilm = new Map();
  const key = film => JSON.stringify([film.title, film.year]);
  for (const film of [...(source.movies || []), ...(source.diary || []),
    ...(source.top100 || []), ...Object.values(source.yearLists || {}).flat(),
    ...(source.lists || []).flatMap(list => list.items)]) {
    if (!Number.isFinite(film.runtime) || film.runtime <= 0) continue;
    if (film.link) byLink.set(film.link, film.runtime);
    if (film.title && film.year) byFilm.set(key(film), film.runtime);
  }
  for (const entry of [...(source.diary || []), ...(source.reviewEvents || [])]) {
    if (!entry.runtime) entry.runtime = byLink.get(entry.link) || byFilm.get(key(entry)) || null;
  }
}

function renderWatchTime(today = frameToday()) {
  const year = today.slice(0, 4);
  // A pre-upgrade cache only has watch dates. Keep that estimate separate
  // from review totals so a watch never contributes twice.
  const hasReviews = Array.isArray(data.reviewEvents);
  const entries = hasReviews
    ? data.reviewEvents.filter(row => row.postedDate >= year + "-01-01" && row.postedDate <= today)
    : thisYearsDiary(today);
  const source = hasReviews ? "reviews posted in " + year : "diary entries · Estimated from watch dates";
  const known = entries.filter(e => Number.isFinite(e.runtime) && e.runtime > 0);
  const total = known.reduce((sum, e) => sum + e.runtime, 0);
  const missing = entries.length - known.length;
  slideRoot.innerHTML = `
    <section class="stats-view">
      <h2>Watch time · ${year}</h2>
      <div class="runtime-total">${Math.floor(total / 60)}<small>h</small> ${total % 60}<small>m</small></div>
      <p>${Math.floor(total / 1440)} days · ${Math.floor(total / 60) % 24} hours · ${total % 60} minutes</p>
      <span>${entries.length} ${source}${missing ? " · Missing runtimes for " + missing : ""}</span>
    </section>`;
}

function validRating(rating) {
  return rating >= 0.5 && rating <= 5 && Number.isInteger(rating * 2);
}

function renderStarHistogram(today = frameToday()) {
  const bins = Array(10).fill(0);
  let stars = 0, count = 0;
  const year = today.slice(0, 4);
  const list = data?.yearLists?.[year];
  for (const { rating } of list || []) {
    if (!validRating(rating)) continue;
    bins[rating * 2 - 1]++;
    stars += Number(rating);
    count++;
  }
  const peak = Math.max(1, ...bins);
  slideRoot.innerHTML = `
    <section class="stats-view">
      <h2>Star ratings · ${year} list</h2>
      <p>${count ? count + " ratings · " + (stars / count).toFixed(2) + " ★ average" : list ? "No ratings yet" : "Waiting for the " + year + " list"}</p>
      <div class="histogram star-bins">
        ${bins.map((n, i) => `
          <div class="bin"><b>${n}</b><i style="height:${100 * n / peak}%"></i>
            <span>${(i + 1) / 2} ★</span></div>`).join("")}
      </div>
    </section>`;
}

// Curated years take precedence. Older cached responses use release years.
function releaseStats() {
  if (data.yearIds) {
    return getAvailableYears().map(key => {
      const items = data.yearLists[key];
      const rated = items.filter(item => validRating(item.rating));
      return { year: Number(key), films: items.length, rated: rated.length,
        stars: rated.reduce((sum, item) => sum + Number(item.rating), 0) };
    }).sort((a, b) => a.year - b.year);
  }
  const years = new Map();
  for (const movie of getRealMovies()) {
    const year = Number(movie.year);
    const row = years.get(year) || { year, films: 0, rated: 0, stars: 0 };
    row.films++;
    if (validRating(movie.rating)) {
      row.rated++;
      row.stars += Number(movie.rating);
    }
    years.set(year, row);
  }
  return [...years.values()].sort((a, b) => a.year - b.year);
}

function renderReleaseHistogram() {
  const rows = releaseStats();
  if (!rows.length) return renderEmpty("No films with a release year yet.");
  const peak = rows.reduce((a, b) => a.films > b.films ? a : b);
  const counts = new Map(rows.map(row => [row.year, row.films]));
  const first = rows[0].year;
  const last = rows[rows.length - 1].year;
  const step = [1, 2, 5, 10, 20, 25, 50].find(n => (last - first) / n <= 10);
  const bars = [];
  for (let year = first; year <= last; year++) {
    const n = counts.get(year) || 0;
    bars.push(`<div class="bin" aria-label="${year}, ${n} films">
      <i style="height:${100 * n / peak.films}%"></i>
      ${year % step === 0 ? "<span>" + year + "</span>" : ""}
    </div>`);
  }
  slideRoot.innerHTML = `
    <section class="stats-view">
      <h2>Films by year · ${first}–${last}</h2>
      <p>Most films · ${peak.year} · ${peak.films} films</p>
      <div class="histogram release-bins">${bars.join("")}</div>
    </section>`;
}

function rankedYears(worst) {
  return releaseStats().filter(row => row.rated >= 3)
    .map(row => ({ ...row, average: row.stars / row.rated }))
    .sort((a, b) => (worst ? a.average - b.average : b.average - a.average) ||
      b.rated - a.rated || b.year - a.year);
}

function renderYearRanks(worst) {
  const rows = rankedYears(worst).slice(0, 8);
  if (!rows.length) return renderEmpty("No years with at least 3 rated films yet.");
  slideRoot.innerHTML = `
    <section class="stats-view year-ranks">
      <h2>${worst ? "Lowest" : "Highest"}-rated years</h2>
      <ol>${rows.map(({ year, average, rated }, i) => `
        <li><span>#${i + 1}</span><strong>${year}</strong>
          <div><i style="width:${average * 20}%"></i></div>
          <b>${average.toFixed(2)} ★</b><span>${rated} ${rated === 1 ? "film" : "films"}</span>
        </li>`).join("")}</ol>
    </section>`;
}

function renderFactsOverview() {
  const facts = data && data.facts
    ? data.facts
    : {};

  slideRoot.innerHTML = factPage(
    "HENRY'S LETTERBOXD",
    [
      [valueOrDash(facts.totalFilms), "FILMS"],
      [valueOrDash(facts.ratings), "RATINGS"],
      [valueOrDash(facts.reviews), "REVIEWS"],
      [valueOrDash(facts.watchlist), "WATCHLIST"]
    ]
  );
}

function renderFactsActivity() {
  const facts = data && data.facts
    ? data.facts
    : {};

  slideRoot.innerHTML = factPage(
    "WATCHING RIGHT NOW",
    [
      [valueOrDash(facts.thisYear), "THIS YEAR"],
      [valueOrDash(facts.thisMonth), "THIS MONTH"],
      [valueOrDash(facts.thisWeek), "THIS WEEK"],
      [valueOrDash(facts.diaryEntries), "DIARY ENTRIES"]
    ]
  );
}

function factPage(title, items) {
  return `
    <section class="facts-slide">

      <div class="facts-heading">
        ${escapeHTML(title)}
      </div>

      <div class="facts-grid">
        ${items.map(function (item) {
          return `
            <div class="fact-card">
              <span class="fact-number">
                ${escapeHTML(item[0])}
              </span>
              <span class="fact-label">
                ${escapeHTML(item[1])}
              </span>
            </div>
          `;
        }).join("")}
      </div>

    </section>
  `;
}

function renderRecent() {
  const movies = getRealMovies()
    .filter(function (movie) {
      return movie.poster;
    })
    .sort(function (a, b) {
      return String(b.watchedDate || "")
        .localeCompare(String(a.watchedDate || ""));
    })
    .slice(0, 12);

  if (!movies.length) {
    renderEmpty("No recent movies found.");
    return;
  }

  slideRoot.innerHTML = `
    <section class="recent-slide">

      <h2 class="recent-title">
        RECENTLY WATCHED
      </h2>

      <div class="poster-grid">

        ${movies.map(function (movie) {
          return `
            <img
              class="grid-poster"
              src="${escapeAttribute(
                posterURL(movie.poster, "w185")
              )}"
              alt="${escapeAttribute(
                stripTags(movie.title || movie.name)
              )}"
            >
          `;
        }).join("")}

      </div>

    </section>
  `;
}

function renderYearRecap(year) {
  const lists = data && data.yearLists
    ? data.yearLists
    : {};

  const movies = (lists[year] || []).slice(0, 8);

  if (!movies.length) {
    renderEmpty("No movies found for " + year);
    return;
  }

  slideRoot.innerHTML = `
    <section class="year-slide">

      <div class="year-heading">
        <div class="year-label">YEAR RECAP</div>

        <h1 class="year-number">
          ${escapeHTML(year)}
        </h1>

        <div class="year-subtitle">
          HENRY'S RANKING
        </div>
      </div>

      <div class="year-poster-grid">

        ${movies.map(function (movie, index) {
          const title = stripTags(
            movie.title || movie.name
          );

          const rank = movie.position || index + 1;

          return `
            <div class="year-movie">

              <div class="year-poster-wrap">

                ${
                  movie.poster
                    ? `<img
                        class="year-poster"
                        src="${escapeAttribute(
                          posterURL(movie.poster, "w185")
                        )}"
                        alt="${escapeAttribute(title)}"
                      >`
                    : `<div class="year-poster-empty">
                        ${escapeHTML(title)}
                      </div>`
                }

                <div class="year-rank">
                  #${escapeHTML(rank)}
                </div>

              </div>

              <div class="year-movie-title">
                ${escapeHTML(title)}
              </div>

            </div>
          `;
        }).join("")}

      </div>

    </section>
  `;
}

function renderEmpty(message) {
  slideRoot.innerHTML = `
    <section class="empty-slide">
      <h1>${escapeHTML(message)}</h1>
    </section>
  `;
}

function makeStars(rating) {
  if (
    rating === null ||
    rating === undefined ||
    rating === ""
  ) {
    return "";
  }

  const value = Number(rating);

  if (!Number.isFinite(value)) return "";

  const safe = Math.min(5, Math.max(0, value));
  const full = Math.floor(safe);
  const half = safe % 1 >= 0.5;

  return "★".repeat(full) + (half ? "½" : "");
}

function formatDate(value) {
  if (!value) return "";

  const date = new Date(value + "T12:00:00");

  if (isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric"
  });
}

function updateLastUpdated() {
  if (!lastUpdatedElement) return;

  lastUpdatedElement.textContent = lastUpdatedAt
    ? "Last updated: " + lastUpdatedAt.toLocaleString()
    : "Last updated: —";
}

function togglePause() {
  if (!settingsPanel.classList.contains("hidden")) {
    return;
  }

  paused = !paused;

  clearTimeout(slideTimer);

  if (paused) {
    showPlayStateIcon("⏸", false);
  } else {
    showPlayStateIcon("▶", true);
    scheduleNextSlide();
  }
}

function showPlayStateIcon(icon, autoHide) {
  clearTimeout(iconTimer);

  playStateIcon.textContent = icon;
  playStateIcon.classList.remove("hidden");

  if (autoHide) {
    iconTimer = setTimeout(function () {
      playStateIcon.classList.add("hidden");
    }, 1800);
  }
}

function openSettings() {
  clearTimeout(slideTimer);

  settingsPanel.classList.remove("hidden");

  populateSettingsUI();
}

function closeSettings() {
  settingsPanel.classList.add("hidden");

  applyVisualSettings();

  if (!paused) {
    scheduleNextSlide();
  }
}

function populateSettingsUI() {
  document.querySelectorAll("[data-mode]")
    .forEach(function (checkbox) {
      checkbox.checked = Boolean(
        settings.modes[checkbox.dataset.mode]
      );
    });

  backgroundColor1Input.value =
    settings.backgroundColor1;

  backgroundColor2Input.value =
    settings.backgroundColor2;

  backgroundColor1Value.textContent =
    settings.backgroundColor1.toUpperCase();

  backgroundColor2Value.textContent =
    settings.backgroundColor2.toUpperCase();

  brightnessSlider.value = settings.brightness;

  brightnessValue.textContent =
    settings.brightness + "%";

  playback.value = settings.playback;
  describePlayback();
  slideDuration.value =
    String(settings.slideDuration);

  updateLastUpdated();
}

function readSettingsFromUI() {
  const modes = {};

  document.querySelectorAll("[data-mode]")
    .forEach(function (checkbox) {
      modes[checkbox.dataset.mode] =
        checkbox.checked;
    });

  settings = {
    modes: modes,
    backgroundColor1: backgroundColor1Input.value,
    backgroundColor2: backgroundColor2Input.value,
    brightness: Number(brightnessSlider.value),
    playback: playback.value,
    slideDuration: Number(slideDuration.value)
  };

  top100SequenceIndex = 0;

  saveSettings();
  applyVisualSettings();
  buildSlideQueue();
  showSlide(0);
}

function hexLuminance(hex) {
  const clean = String(hex).replace("#", "");

  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);

  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function getGradientTextColor(color1, color2) {
  const average = (
    hexLuminance(color1) +
    hexLuminance(color2)
  ) / 2;

  return average > 160
    ? "#111111"
    : "#ffffff";
}

function setVisualColors(color1, color2) {
  const style = document.documentElement.style;

  style.setProperty(
    "--frame-background-1",
    color1
  );

  style.setProperty(
    "--frame-background-2",
    color2
  );

  style.setProperty(
    "--frame-text",
    getGradientTextColor(color1, color2)
  );
}

function applyVisualSettings() {
  setVisualColors(
    settings.backgroundColor1,
    settings.backgroundColor2
  );

  document.documentElement.style.setProperty(
    "--frame-dim",
    String(1 - settings.brightness / 100)
  );
}

function previewGradient() {
  setVisualColors(
    backgroundColor1Input.value,
    backgroundColor2Input.value
  );
}

backgroundColor1Input.addEventListener(
  "input",
  function () {
    backgroundColor1Value.textContent =
      backgroundColor1Input.value.toUpperCase();

    previewGradient();
  }
);

backgroundColor2Input.addEventListener(
  "input",
  function () {
    backgroundColor2Value.textContent =
      backgroundColor2Input.value.toUpperCase();

    previewGradient();
  }
);

brightnessSlider.addEventListener(
  "input",
  function () {
    brightnessValue.textContent =
      brightnessSlider.value + "%";

    document.documentElement.style.setProperty(
      "--frame-dim",
      String(1 - Number(brightnessSlider.value) / 100)
    );
  }
);

$("saveSettings").addEventListener(
  "click",
  function () {
    readSettingsFromUI();
    closeSettings();
  }
);

$("closeSettings").addEventListener(
  "click",
  closeSettings
);

$("resetSettings").addEventListener(
  "click",
  function () {
    settings = cloneSettings(DEFAULT_SETTINGS);

    top100SequenceIndex = 0;

    saveSettings();
    applyVisualSettings();
    populateSettingsUI();
    buildSlideQueue();
    showSlide(0);
  }
);

function handleSettingsTouch(event) {
  event.preventDefault();
  event.stopPropagation();

  openSettings();
}

settingsHotspot.addEventListener(
  "touchstart",
  handleSettingsTouch,
  { passive: false }
);

settingsHotspot.addEventListener(
  "click",
  handleSettingsTouch
);

$("display").addEventListener(
  "click",
  function (event) {
    if (event.target === settingsHotspot) {
      return;
    }

    togglePause();
  }
);

document.addEventListener(
  "contextmenu",
  function (event) {
    event.preventDefault();
  }
);

window.addEventListener("online", loadData);

window.addEventListener("offline", function () {
  if (!data) {
    renderEmpty("Waiting for internet connection...");
  }
});

const importInput = $("letterboxdZip");
const importStatus = $("importStatus");
let localExport = FrameImport.saved();

function importSummary() {
  if (!localExport) return;
  const date = localExport.exportedAt.slice(0, 10);
  importStatus.textContent = "Imported " + date + " export · " + localExport.diary.length +
    " diary entries · " + localExport.reviews.length + " reviews";
}

function enrichImportedMovies(current) {
  if (!current?.imported) return;
  FrameImport.enrich(current, () => current === data, () => {
    saveCachedData();
  });
}

async function importLetterboxd(file) {
  if (!file || importInput.disabled) return;
  importInput.disabled = true;
  importStatus.textContent = "Reading Letterboxd export…";
  try {
    if (file.size > 32 * 1024 * 1024) throw Error("Select a ZIP smaller than 32 MB.");
    const snapshot = FrameImport.readExport(new Uint8Array(await file.arrayBuffer()), file.name, file.lastModified);
    if (Date.parse(snapshot.exportedAt) < Date.parse(data?.exportedAt || localExport?.exportedAt)) {
      throw Error("This ZIP is older than the current history. Choose a newer export.");
    }
    const next = FrameImport.merge(snapshot, data || {}, data, frameToday());
    retainHistory(next, null);
    restoreRuntimes(next);
    FrameImport.save(snapshot);
    localExport = snapshot;
    data = next;
    lastUpdatedAt = new Date();
    top100SequenceIndex = 0;
    saveCachedData();
    updateLastUpdated();
    buildSlideQueue();
    showSlide(0);
    importSummary();
    enrichImportedMovies(next);
  } catch (error) {
    importStatus.textContent = error.message || "Could not read the ZIP. Try a fresh Letterboxd export.";
  } finally {
    importInput.value = "";
    importInput.disabled = false;
  }
}

importInput.addEventListener("change", () => importLetterboxd(importInput.files[0]));
importSummary();

// Start the frame.

applyVisualSettings();
populateSettingsUI();

renderEmpty("Loading Henry's movies...");

if (!loadCachedData() && localExport) {
  data = FrameImport.merge(localExport, {}, null, frameToday());
  buildSlideQueue();
  showSlide(0);
}
loadData();

setInterval(loadData, 5 * 60 * 1000);
