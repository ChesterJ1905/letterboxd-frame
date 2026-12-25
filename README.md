# letterboxd-frame
## Importing a Letterboxd export

At the bottom of Settings, choose Import ZIP and select Henry_Johnston’s original Letterboxd ZIP in the browser running the frame. Use the original filename for its UTC export timestamp. The frame immediately saves the active history, ratings, reviews, favorites, watchlist count and yearly/Top 100 rankings in this browser. It checks the account and keeps the last successful import if validation or storage fails. Clearing site data removes the import. A different browser or device needs its own import.

The ZIP stays local. Missing poster and runtime lookups send public film IDs to /api/film-info. The frame combines the import with later feed events and continues checking public list edits. The bundled readers are fflate 0.8.2 and Papa Parse 5.5.3, with licenses in vendor/.

## Slideshow order

Shuffle Rotation is the default. Random Mode picks an enabled mode uniformly, then one of its slides uniformly. Random Slide draws from all slides in enabled modes with equal probability per slide. Empty modes are skipped. Both random settings draw independently, so repeats are possible. A film shown with different headings in two modes counts as two slides. Year Recap contributes one slide per year and Recently Watched contributes one grid.

## Slideshow statistics

Current Year List Ratings uses the rated films on the list named for the current year. The bars and average include each rated entry once, regardless of release or watch date. Watch Time This Year sums one runtime per review posted this year, using the export's review date and New York dates for live publication timestamps. Separate reviews of the same film each count once. Films by Year, Best Years, Worst Years and Year Recap use public lists named with four digits, such as 2027. Each list determines the year, even for films originally released in a different year. All entries contribute to film counts. Best and Worst Years require at least three films with star ratings. Only rated films contribute to averages. Ties favor more ratings and then the newer year. Recap shows the first eight films in list order.

Each five-minute refresh checks the directory, recent RSS lists, Top 100 and a rotating selection of known lists. The frame retains verified results on temporary failures and uses stable IDs for renamed lists. The frame also checks predictable current and next year URLs when those lists are missing. If the directory is blocked, other new lists absent from RSS can be missed. Run `node sync-lists.mjs` for a full refresh. The daily GitHub Actions workflow saves public list changes, runtimes and review metadata in the data folder on main when Actions and write access are enabled.

The frame retains observed watches in its local cache between exports. A fresh export replaces the cached history. Rebuild the runtime cache with `node update-runtimes.mjs` after updating the export. The cache covers the movie library and lists. Missing runtimes are looked up on Letterboxd and excluded with a count when unavailable. The Little Red Truck (2008) uses the [AFI Catalog runtime](https://catalog.afi.com/Film/65675-THE-LITTLE-RED-TRUCK).

Run `node test-stats.mjs` with Node 22.12+ to test the modes offline.
