# Putt for Poverty

A charity golf site. During one Event Week, players play rounds at their own clubs, buy a credit for each round, and submit their cards; the charity's admins check every round, rank players on their best one, and publish the results when the week is over. During the week two public leaderboards follow the approved rounds: one shows places without points, the other adds up points.

## Language

### People

**Player**:
Someone signed up to play in the Event Week.
_Avoid_: participant (in conversation), user, golfer

**Complete Profile**:
A player's profile with everything needed to take part: name, Home Club, Club Postcode, gender, handicap index, CDH Number and Handicap Proof. A player needs one before they can buy credits or submit rounds.

**CDH Number**:
A golfer's membership number in England Golf's Central Database of Handicaps.
_Avoid_: membership number, member ID

**Handicap Proof**:
A screenshot from the My England Golf app showing the player's name, club and handicap index.
_Avoid_: membership proof, membership document

**Verified**:
A player whose CDH Number and Handicap Proof an admin has checked. Only verified players appear in the Published Results. A player can play and submit rounds before they are verified. A handicap index changed afterwards is checked again, and until then rounds played off it carry a Round Flag.
_Avoid_: approved (for players), confirmed

**Verification Rejection**:
An admin's refusal of a player's details, with a reason the player sees and can fix by uploading again.

### Places

**Home Club**:
The golf club a player belongs to, as stated on their profile.
_Avoid_: club (on its own), golfClub, location

**Club Postcode**:
The postcode of a Home Club. It is how admins place a player on the map; a player's home address is never collected.
_Avoid_: location, address

**Course**:
A set of holes where a round is actually played, with a par and Stroke Index for each hole and a Slope and Course Rating for each Tee. One club can have several courses.
_Avoid_: court, club, field

**Course List**:
The courses rounds are scored from. Each is added once, by an admin, a player or the Course API, and never looked up again on a visit.
_Avoid_: course database, club list

**Course Directory**:
Every named golf course in the UK, with its town and area, so a player can find theirs by searching. Where the map knows a course's pars and Stroke Index they are filled in as a starting point, to be checked against the scorecard. Picking one adds it to the Course List, from the Course API if it can; it never scores a round itself.
_Avoid_: course database, UK list

**Course API**:
The outside service that gives a new course's scorecard, once. Rounds on a course it gave can score straight away, and an admin looks at it afterwards. It never changes anything an admin has checked, and anything unclear in it counts as not found.
_Avoid_: golf database, live lookup

**Unchecked Course**:
A course a player added to the Course List whose pars neither an admin nor the Course API has confirmed yet.

**Event-Ready Course**:
A checked 18-hole course with both Tees complete. A round gets Stableford Points once the course is checked and the Tee it was played from is complete.
_Avoid_: complete course, valid course

**Tee**:
The set of tee boxes a round is played from, with its own Stroke Index, Slope, Course Rating and, where they differ, pars. In the Event Week men play off yellow and women off red.
_Avoid_: tee box (for the set), markers

**Suggested Tee**:
The Slope, Course Rating and Stroke Index a player copied from their scorecard for a course that lacked them. It scores nothing until an admin has checked and saved it.

**Check-in**:
A player's one-tap record of where and when they were about to tee off, taken from their phone. It is optional evidence linked to a round.
_Avoid_: location, ping

### The Event

**Event Week**:
The one charity event the site runs: a week, set by admins, during which rounds count.
_Avoid_: tournament, lobby, game

**Grace Period**:
The 48 hours after the Event Week ends when rounds played inside the week can still be submitted.

**Test Mode**:
The time before an admin turns on real payments. No real money can be taken, a bar on every page says so, and test payments are never counted as money raised. Its end date is only a reminder.
_Avoid_: demo, sandbox

**Credit**:
One round a player may submit, bought or given. A player uses one each time they submit a round.
_Avoid_: paid round, ticket, entry

**Given Credit**:
A Credit an admin adds for a player without a payment. It plays like any other but never counts as money raised. An admin can take back any Credit the player hasn't used.
_Avoid_: free round, bonus round

**Players List**:
Everyone taking part, in alphabetical order, whether or not they have played.
_Avoid_: leaderboard

**Leaderboard**:
The public order of players by Best Round, showing places but never points. It decides the winner. Unverified players appear on it but can't be in the Published Results.
_Avoid_: main board, standings

**Points Race**:
The public list of players by the points of all their Approved Rounds in the event added together. A player's points show to others only from their second Approved Round, because one round's points would be their Best Round. It decides nothing.
_Avoid_: fun board, second leaderboard, total ranking

**Move**:
What a newly Approved Round changed for a player: the places climbed on the Leaderboard and who they passed. It is shown to them once.

**Badge**:
A small reward for something a player did, such as five Approved Rounds. Badges stay with the player for good, while the leaderboards start again with each event.
_Avoid_: achievement, trophy

**Ranking**:
Every player ordered by their Best Round, with points. Only admins see it during the Event Week; the Leaderboard is the public view of it, without points.
_Avoid_: standings

**Published Results**:
The final Ranking of Verified players with an Approved Round, released to everyone by an admin after the Event Week.
_Avoid_: final leaderboard, winners

### Rounds

**Round**:
One 18-hole card a player submits during the Event Week: the course, Tee, date played, strokes on every hole, Card Photo and Marker.
_Avoid_: try, attempt, game, scorecard (for the whole submission)

**Marker**:
The person who played alongside the player and signed their card.
_Avoid_: witness, partner, attester

**Card Photo**:
A photo of the paper scorecard, signed by the Marker. Every round needs one.

**Round Flag**:
An automatic reason for an admin to look harder at a round, such as a course far from the Home Club or a missing Check-in. A flag never rejects a round on its own.
_Avoid_: warning (that is an admin's note about a person), alert

**Approved Round**:
A round an admin has checked and accepted. Only approved rounds can be a player's Best Round.

**Needs a Fix**:
A round an admin has sent back to the player with a note, such as a blurry Card Photo. The player corrects it and returns it without using another Credit.
_Avoid_: rejected, returned

**Rejected Round**:
A round an admin has refused, with a reason the player sees. The admin decides whether the player gets the credit back.

**Best Round**:
The player's Approved Round with the most Stableford Points; it is their result.

### Scoring

**Stableford Points**:
Points for each hole, scored against the hole's par after the player's handicap strokes: 2 for a net par, one more for each stroke under, one fewer for each stroke over, never below 0. Higher is better.
_Avoid_: score (on its own), points total

**Course Handicap**:
The strokes a player gets on one course from one Tee: handicap index × Slope ÷ 113 + (Course Rating − par).
_Avoid_: handicap (when the course has been applied)

**Playing Handicap**:
The strokes a player actually receives in a round: their Course Handicap with the format's allowance applied, 95% in the Event Week. An admin can override the handicap index for one round.
_Avoid_: handicap (when the allowance has been applied)

**Stroke Index**:
A hole's ranking from 1 (hardest) to 18 (easiest), which decides which holes a player's handicap strokes fall on.
_Avoid_: SI (in the UI), hole handicap

**Slope**:
A Tee's difficulty for a higher-handicap golfer relative to a scratch golfer, as published by the club.
_Avoid_: slope rating (on its own is fine), difficulty

**Course Rating**:
The score a scratch golfer is expected to make from a Tee, as published by the club.

**Countback**:
How a tie is broken: the better score over the last 9 holes, then the last 6, the last 3, and the last hole. Stableford Points already include the handicap; for net strokes, the matching share of the Playing Handicap is taken off each stretch.
_Avoid_: tie-break, playoff

**Net Score**:
A score after the Playing Handicap has been taken off. The **Gross Score** is the score before.

### Lobbies (switched off)

Lobbies are not offered while the site runs the Event Week. The terms stay because the code does.

**Lobby**:
A scheduled game: a group of players who play a round at the same time and share one leaderboard.
_Avoid_: game, match, room

**Host**:
The player who created a lobby.
_Avoid_: owner, organiser

**Spectator**:
A lobby member who had no credit when the lobby started, so they can watch but not score.

**Event Par**:
The par for each hole that applies to everyone in a lobby unless they have a Player Course.

**Player Course**:
The course a particular player is playing in a lobby when it isn't the event's. Their par comes from it.
_Avoid_: player par, own par

**Score to Par**:
Strokes minus the par of the holes played so far, shown as -3, E or +5.

**Card Check**:
A short window after the host presses Finish, when players can still fill in holes they forgot. Results lock when it ends.

**DNF**:
A player whose card still has missing holes when the Card Check ends. They get no place.

**Nudge**:
A reminder to enter a score, sent to a player who has gone quiet.
_Avoid_: ping, poke

**Team**:
A group of lobby members whose scores are combined into one team result.
_Avoid_: group, side, squad

**Team Course**:
The one course every member of a team plays. A team never spans two courses.

**Team Format**:
The rule for combining a team's play into one score, e.g. Texas Scramble. A lobby with no team format is an **Individual** lobby.
_Avoid_: game mode, team type

**Texas Scramble**:
A team format for 2-4 players. Everyone plays from the team's best shot each time, and the team records one score per hole.
_Avoid_: scramble (on its own), shamble
