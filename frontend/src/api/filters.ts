const repeated = ['type', 'format', 'level', 'registration', 'metro', 'district', 'tag']
const scalar = [
  'q',
  'quick',
  'price_max',
  'sort',
  'date_from',
  'date_to',
  'time_from',
  'class_end',
  'travel_minutes',
  'team_size',
]

// Служебные параметры Telegram и редактора поиска не входят в запрос каталога.
export function catalogParams(query: URLSearchParams) {
  const params = new URLSearchParams()
  for (const key of [...repeated, ...scalar, 'page']) {
    for (const raw of query.getAll(key)) {
      const value = raw.trim()
      if (value && !params.has(key, value)) params.append(key, value)
      if (!repeated.includes(key)) break
    }
  }
  return params
}

export function savedFilters(query: URLSearchParams) {
  const params = catalogParams(query)
  params.delete('page')
  return Object.fromEntries(
    [...params.keys()].map((k) => [k, repeated.includes(k) ? params.getAll(k) : params.get(k)]),
  )
}

export function changeFilter(api: string, key: string, value: string, multi = false) {
  const params = new URLSearchParams(api)
  if (key === 'metro' || key === 'district') {
    params.delete(key)
    if (value) for (const v of value.split(',')) params.append(key, v)
  } else if (multi) {
    if (params.has(key, value)) params.delete(key, value)
    else params.append(key, value)
  } else if (value) params.set(key, value)
  else params.delete(key)
  if (key !== 'page') params.delete('page')
  if (key === 'quick') {
    params.delete('date_from')
    params.delete('date_to')
  }
  if (key.startsWith('date_')) params.delete('quick')
  if (!params.has('date_from')) params.delete('class_end')
  if (!params.has('class_end')) params.delete('travel_minutes')
  return params
}
