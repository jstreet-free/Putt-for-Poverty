# Courses come from a saved Course List, not live map lookups

> Partly replaced by [ADR 0002](0002-course-data-api-filling-the-course-list.md): a course-data API now fills in new courses, once. The main rule below stays.

The club finder used to ask public OpenStreetMap Overpass servers for the course and its pars every time a player needed them. Those servers are free, rate-limited and ban callers: in December 2026 every endpoint the app used refused or timed out. So a player's or team's par now always comes from a **Course** in the charity's own **Course List**. The map lookup only *adds* a course to that list, once, through our server. Players can add an unchecked course on the day and use it straight away, and an admin checks it afterwards. We rejected a paid course-data API because of the cost for a charity that plays a handful of known courses, and we rejected hand-typed pars without a course because nobody can check them afterwards.

## Consequences

- Don't "simplify" this back to looking up the map on every visit. The live lookup is what broke.
- Vercel's free plan allows 12 functions and `/api` already has 12, so the server-side lookup has to share an existing function.
- Finding a course uses the **Course Directory**, a static file of every UK course built once from the same map by `scripts/build-uk-courses.ts` (public/uk-golf-courses.json). Searching it never calls the map. A second static file (public/uk-course-holes.json, `scripts/build-uk-course-holes.ts`) has the pars and Stroke Index the map knows. It only fills in the form when a course is added or an admin edits it; rounds still score from the Course List. The live map is asked, once, only for a course that file doesn't have.
