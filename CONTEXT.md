# Putt for Poverty

A charity golf site: players buy credits, meet up in lobbies to play a round, and compete on a live leaderboard while the charity's admins run the events.

## Language

### Places

**Home Club**:
The golf club a player belongs to, as stated on their profile.
_Avoid_: club (on its own), golfClub

**Course**:
A set of holes with a par for each, where a round is actually played. One club can have several courses.
_Avoid_: court, club, field

**Course List**:
The courses the charity has saved for its events, each checked or added by an admin. A course found from the map is added here once instead of being looked up again.
_Avoid_: course database, club list

**Unchecked Course**:
A course a player added to the Course List on the day. It can be used straight away, but an admin hasn't confirmed its pars yet.

### Events

**Lobby**:
One scheduled event: a group of players who play a round at the same time and share one leaderboard.
_Avoid_: game, match, room

**Host**:
The player who created a lobby.
_Avoid_: owner, organiser

**Spectator**:
A lobby member who had no credit when the lobby started, so they can watch but not score.

**Credit**:
One paid round. Using it is what lets a player score in a lobby.
_Avoid_: paid round, ticket

### Scoring

**Event Par**:
The par for each hole that applies to everyone in a lobby unless they have a Player Course.

**Player Course**:
The course a particular player is playing in a lobby when it isn't the event's. Their par comes from it. It is chosen by the player or assigned by an admin.
_Avoid_: player par, own par

**Score to Par**:
Strokes minus the par of the holes played so far, shown as -3, E or +5.

**Card Check**:
A short window after the host presses Finish, when players can still fill in holes they forgot. Results lock when it ends.

**DNF**:
A player whose card still has missing holes when the Card Check ends. They get no place.

**Nudge**:
A reminder to enter a score, sent to a player who has gone quiet. It is sent automatically, by the host, or prompted by a teammate's entry.
_Avoid_: ping, poke

### Teams

**Team**:
A group of lobby members whose scores are combined into one team result.
_Avoid_: group, side, squad

**Team Course**:
The one course every member of a team plays. A team never spans two courses.

**Team Format**:
The rule for combining a team's play into one score, e.g. Texas Scramble, Four-Ball Better Ball, Team Stableford. It is chosen when a lobby is created. A lobby with no team format is an **Individual** lobby.
_Avoid_: game mode, team type

**Playing Handicap**:
The strokes a player or team receives in one event: their handicap with the official World Handicap System allowance for the team format applied.
_Avoid_: handicap (when the allowance has been applied)

**Net Score**:
A score after the playing handicap has been taken off. The **Gross Score** is the score before.
