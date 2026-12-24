const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
]

function pad2(value: number): string {
  return (value < 10 ? '0' : '') + value
}

export function formatElapsed(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return pad2(minutes) + ':' + pad2(seconds)
}

export function formatNoteTime(iso: string): string {
  if (typeof iso !== 'string' || !iso) return ''
  const date = new Date(iso)
  const time = date.getTime()
  if (Number.isNaN(time)) return ''
  return (
    MONTHS[date.getMonth()] +
    ' ' +
    date.getDate() +
    ', ' +
    pad2(date.getHours()) +
    ':' +
    pad2(date.getMinutes())
  )
}
