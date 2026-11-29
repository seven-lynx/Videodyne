// One starter-catalog row. Positional on purpose: a pack reads as a table, and `tools/starter.mjs`
// emits lines in exactly this shape, so a maintainer pastes the tool's output back into the pack
// instead of transcribing it.
//
//   ia       the archive.org identifier (`https://archive.org/details/<ia>`)
//   file     the exact file inside that item, pinned here so a first boot needs no network at all
//   runtime  seconds, from the item's own `length` - the scheduler places a programme by it
//   title    the programme title, without a trailing year
//   year     the release year, or null
//   extra    { episode, season, plot, genres, basis }: a pack-level basis wins unless a row sets one,
//            and a TV pack's rows are played in manifest order, so `episode` is optional
export const row = (ia, file, runtime, title, year, extra = {}) => ({ ia, file, runtime, title, year, ...extra });
