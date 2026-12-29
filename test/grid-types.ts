// Compile only. A widened grid API must fail these negative checks.
const defaults = { maxNumOfColumns: 3, minColumnWidth: 450, maxColumnWidth: 732, maxContWidth: 732 }
const grid = redditColumns(defaults)
grid.schedule()
grid.schedule(null)
grid.schedule(document.createElement('article'))
grid.close()
// @ts-expect-error The grid expects validated numeric settings.
redditColumns({ ...defaults, maxNumOfColumns: '3' })
// @ts-expect-error The filter must send a card or null, never a visibility flag.
grid.schedule(true)
// @ts-expect-error Cached slot heights must stay numeric.
const wrongHeight: RedditGridSlot['height'] = '400px'
