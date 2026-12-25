# letterboxd-frame
## Slideshow statistics

Ratings This Year and Watch Time This Year use diary dates in New York. Each logged watch counts, including rewatches. Films by Year, Best Years, Worst Years and Year Recap use public lists named with four digits, such as 2027. Each list determines the year, even for films originally released in a different year. All entries contribute to film counts. Best and Worst Years require at least three films with star ratings. Only rated films contribute to averages. Ties favor more ratings and then the newer year. Recap shows the first eight films in list order.

Each five-minute refresh checks the directory, recent RSS lists, Top 100 and a rotating selection of known lists. The frame retains verified results on temporary failures and uses stable IDs for renamed lists. The frame also checks predictable current and next year URLs when those lists are missing. If the directory is blocked, other new lists absent from RSS can be missed. Run `node sync-lists.mjs` for a full refresh. The daily GitHub Actions workflow saves public list changes and new film runtimes to data/lists.json on main when Actions and write access are enabled.

The frame retains observed watches in its local cache between exports. A partial diary label means the RSS window could not confirm continuous coverage. A fresh export replaces the cached history. Rebuild the runtime cache with `node update-runtimes.mjs` after updating the export. The cache covers the movie library and lists. Only diary entries count toward watch time. Missing runtimes are looked up on Letterboxd and excluded with a count when unavailable. The Little Red Truck (2008) uses the [AFI Catalog runtime](https://catalog.afi.com/Film/65675-THE-LITTLE-RED-TRUCK).

Run `node test-stats.mjs` with Node 22.12+ to test the modes offline.
