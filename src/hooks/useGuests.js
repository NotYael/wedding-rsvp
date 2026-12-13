import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

/**
 * The guest list, kept live.
 *
 * Both admin views read the same rows -- the table shows them per person, the
 * email log groups them per send -- so the fetch and the realtime subscription
 * live here rather than in either page.
 */

/* The initial fetch and the subscription race each other. Anything realtime
   delivered while the select was in flight is newer than the response, so the
   live copy of a row wins, and a row deleted in that window stays deleted
   instead of coming back with the stale response. */
export const mergeFetched = (fetched, live, deletedIds) => {
  const liveIds = new Set(live.map((row) => row.id))
  return [...live, ...fetched.filter((row) => !liveIds.has(row.id) && !deletedIds.has(row.id))]
}

export function useGuests() {
  const [guests, setGuests] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const deletedIds = new Set()

    supabase
      .from('guests')
      .select('*')
      .then(({ data, error: fetchError }) => {
        if (!active) return
        if (fetchError) {
          setError('Could not load the guest list.')
        } else {
          setGuests((prev) => mergeFetched(data, prev, deletedIds))
        }
        setLoading(false)
      })

    /* A fresh topic per mount. Switching admin pages unmounts one subscriber
       and mounts the next at once; while the old channel is still leaving,
       asking for the same topic hands back that dying channel, and the new
       page never receives another event. */
    const channel = supabase
      .channel(`guests-admin-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'guests' }, (payload) => {
        setGuests((prev) => {
          if (payload.eventType === 'INSERT') {
            // The fetch may already carry this row, and realtime can replay an
            // event on reconnect, so an insert only counts if the row is new.
            // Without this the row renders twice and inflates every figure.
            return prev.some((guest) => guest.id === payload.new.id)
              ? prev
              : [...prev, payload.new]
          }
          if (payload.eventType === 'UPDATE') {
            return prev.map((guest) => (guest.id === payload.new.id ? payload.new : guest))
          }
          if (payload.eventType === 'DELETE') {
            deletedIds.add(payload.old.id)
            return prev.filter((guest) => guest.id !== payload.old.id)
          }
          return prev
        })
      })
      .subscribe()

    return () => {
      active = false
      supabase.removeChannel(channel)
    }
  }, [])

  return { guests, loading, error }
}
