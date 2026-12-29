# New courses are filled in once from a course-data API

ADR 0001 rejected a course-data API because of its cost for a charity that plays a few known courses. In the Event Week players choose any UK course, so an admin had to check a scorecard for each one before its rounds could get points, and until then the first player's typed pars were shown to everyone. The UK Golf Course Data API has a free plan (200 requests a month, 5 a minute; a new course costs about 3), so we now use it to fill in a course nobody has played yet.

The main rule of ADR 0001 stays: **rounds score only from the Course List.** The API is asked once per course, through our server, and never on a visit. What it answers is kept in Firestore (`courseApi/`), including "not found". If it has no clear answer, has run out or is down, the player adds an Unchecked Course as before.

## Consequences

- A wrong scorecard is worse than none, so anything unclear counts as not found: two clubs that could match, a course listed twice with different Tees (every listing is opened, and they must agree), "Winter Yellow" instead of "Yellow".
- The API often doesn't say whether a red Tee is rated for women. Such a Tee only fills in a form; it never scores a round. Many courses will still need an admin for the women's red tees.
- A course from the API scores straight away (`checkedBy: 'api'`), and an admin looks at it afterwards. The API never changes pars or a Tee an admin has checked.
- The lookup shares `/api/courses`, because Vercel's free plan limits the number of functions. The function reads the Course Directory from disk, shipped by `includeFiles` in `vercel.json`, because importing JSON has crashed functions before.
- To look a course up again (say, the API has corrected it), delete its `courseApi/lookup-{course id}` document.
