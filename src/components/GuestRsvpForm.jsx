import { useEffect, useRef, useState } from 'react'
import { PersonFields } from './PersonFields'
import { RSVP_EVENTS, eventsForPerson, hasAnyEvent, noEvents } from '../lib/rsvpEvents'
import { MAX_PARTY_SIZE } from '../lib/rsvpLimits'
import { CONTACT_PHONE } from '../lib/eventDetails'

function makePerson(id) {
  return {
    id,
    firstName: '',
    lastName: '',
    email: '',
    dietary: '',
    sameEvents: true,
    events: noEvents(),
  }
}

const isValidEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

/**
 * Save the party through the server, which also sends the confirmation
 * emails. Returns an error message for the guest, or '' on success.
 *
 * An email that fails to send does not fail the RSVP; it shows up as a missing
 * confirmation in the admin views instead.
 */
async function submitParty(guests) {
  const contact = `If this keeps failing, please message Alix at ${CONTACT_PHONE}.`
  try {
    const response = await fetch('/api/rsvp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ guests }),
    })
    if (response.ok) return ''
    // 400 and 429 carry a message written for the guest.
    if (response.status === 400 || response.status === 429) {
      const { error } = await response.json().catch(() => ({}))
      if (error) return `${error} ${contact}`
    }
  } catch (error) {
    console.error('RSVP request failed', error)
  }
  return `Something went wrong on our end. Please try again. ${contact}`
}

export function GuestRsvpForm() {
  const nextId = useRef(0)
  const formRef = useRef(null)
  const [partyEvents, setPartyEvents] = useState(noEvents)
  const [people, setPeople] = useState(() => [makePerson(0)])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [fieldErrors, setFieldErrors] = useState({})
  const [limitReached, setLimitReached] = useState(false)
  const successRef = useRef(null)

  // The form the guest was focused in is gone; move them to the confirmation
  // so a screen reader announces it.
  useEffect(() => {
    if (success) successRef.current?.focus()
  }, [success])

  const clearError = (id, field) =>
    setFieldErrors((prev) => {
      const key = `${id}-${field}`
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })

  const patchPerson = (id, patch) =>
    setPeople((prev) => prev.map((person) => (person.id === id ? { ...person, ...patch } : person)))

  const updatePerson = (id, field, value) => {
    patchPerson(id, { [field]: value })
    clearError(id, field)
  }

  const copyPrimaryEmail = (id) => {
    setPeople((prev) => {
      const primaryEmail = prev[0].email
      return prev.map((person) => (person.id === id ? { ...person, email: primaryEmail } : person))
    })
    clearError(id, 'email')
  }

  const setSameEvents = (id, sameEvents) => {
    patchPerson(id, { sameEvents })
    clearError(id, 'events')
  }

  const togglePersonEvent = (id, key, checked) => {
    setPeople((prev) =>
      prev.map((person) =>
        person.id === id ? { ...person, events: { ...person.events, [key]: checked } } : person,
      ),
    )
    clearError(id, 'events')
  }

  /* The button stays live at the cap rather than going disabled, so the guest
     who clicks it gets told why nothing happened. A disabled control explains
     nothing, and this is the point where they need to know to split the party
     across two submissions. */
  const addPerson = () => {
    if (people.length >= MAX_PARTY_SIZE) {
      setLimitReached(true)
      return
    }
    setLimitReached(false)
    nextId.current += 1
    setPeople((prev) => [...prev, makePerson(nextId.current)])
  }

  const removePerson = (id) => {
    setLimitReached(false)
    setPeople((prev) => prev.filter((person) => person.id !== id))
    setFieldErrors((prev) => {
      const next = { ...prev }
      ;['firstName', 'lastName', 'email', 'events'].forEach((field) => delete next[`${id}-${field}`])
      return next
    })
  }

  /* Everything is checked in one pass so a guest sees every problem at once,
     rather than fixing the events, submitting, and only then being told a name
     is missing. */
  const validate = () => {
    const errors = {}

    if (!hasAnyEvent(partyEvents)) errors.partyEvents = true

    people.forEach((person, index) => {
      if (!person.firstName.trim()) errors[`${person.id}-firstName`] = true
      if (!person.lastName.trim()) errors[`${person.id}-lastName`] = true
      if (!isValidEmail(person.email)) errors[`${person.id}-email`] = true
      if (index > 0 && !person.sameEvents && !hasAnyEvent(person.events)) {
        errors[`${person.id}-events`] = true
      }
    })

    return errors
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    // The disabled button only lands on the next render; a fast double tap can
    // get here twice before that.
    if (submitting) return
    setError('')

    const errors = validate()
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      setError('Please complete the highlighted fields before submitting.')
      // Move the guest to the first thing that needs fixing; a red underline
      // far up the page is easy to miss on a form this long.
      requestAnimationFrame(() => {
        formRef.current?.querySelector('[aria-invalid="true"]')?.focus()
      })
      return
    }

    setFieldErrors({})
    setSubmitting(true)

    // The first guest is the party's primary contact.
    const guests = people.map((person, index) => {
      const events = eventsForPerson(person, index, partyEvents)
      return {
        name: `${person.firstName.trim()} ${person.lastName.trim()}`.trim(),
        email: person.email.trim(),
        dietary: person.dietary.trim(),
        ceremony: events.ceremony,
        reception: events.reception,
      }
    })

    const submitError = await submitParty(guests)
    setSubmitting(false)

    if (submitError) {
      setError(submitError)
      return
    }

    nextId.current = 0
    setPartyEvents(noEvents())
    setPeople([makePerson(0)])
    setFieldErrors({})
    setLimitReached(false)
    setSuccess(true)
  }

  if (success) {
    return (
      <div className="rsvp-success" ref={successRef} tabIndex={-1}>
        <p>Your RSVP is in — thank you. We can&apos;t wait to celebrate with you.</p>
        {/* The guest is the only one who can tell us the confirmation never
            landed -- a bounce we never hear about looks identical to a delivered
            email from our side. Worth asking them to check. */}
        <p className="rsvp-success-note">
          A confirmation email is on its way with all the details. Please give it a read — if
          anything is wrong, or it never arrives, give Alix a message right away at{' '}
          <a href={`tel:${CONTACT_PHONE.replace(/\s/g, '')}`}>{CONTACT_PHONE}</a> and we&apos;ll fix
          it.
        </p>
        <button type="button" className="rsvp-button" onClick={() => setSuccess(false)}>
          RSVP for another party
        </button>
      </div>
    )
  }

  const canCopyEmail = isValidEmail(people[0].email)

  return (
    <form className="rsvp-form" ref={formRef} onSubmit={handleSubmit} noValidate>
      <fieldset className="rsvp-events">
        <legend className="rsvp-question">Which events will you be attending?</legend>
        {RSVP_EVENTS.map((item, itemIndex) => (
          <label className="rsvp-check" key={item.key}>
            <input
              type="checkbox"
              checked={partyEvents[item.key]}
              // Only the first box carries the invalid flag -- the group has a
              // single answer, so flagging both would announce the error twice
              // and give the focus helper two targets.
              aria-invalid={(itemIndex === 0 && Boolean(fieldErrors.partyEvents)) || undefined}
              aria-describedby={fieldErrors.partyEvents ? 'party-events-error' : undefined}
              onChange={(changeEvent) => {
                setPartyEvents((prev) => ({ ...prev, [item.key]: changeEvent.target.checked }))
                setFieldErrors((prev) => {
                  if (!prev.partyEvents) return prev
                  const next = { ...prev }
                  delete next.partyEvents
                  return next
                })
              }}
            />
            <span>{item.label}</span>
          </label>
        ))}
        {fieldErrors.partyEvents && (
          <p className="rsvp-error" id="party-events-error">
            Please choose at least one event.
          </p>
        )}
      </fieldset>

      {people.map((person, index) => (
        <PersonFields
          key={person.id}
          person={person}
          index={index}
          onChange={(field, value) => updatePerson(person.id, field, value)}
          onRemove={() => removePerson(person.id)}
          onCopyEmail={() => copyPrimaryEmail(person.id)}
          canCopyEmail={canCopyEmail}
          onSameEventsChange={(sameEvents) => setSameEvents(person.id, sameEvents)}
          onEventToggle={(key, checked) => togglePersonEvent(person.id, key, checked)}
          firstNameInvalid={Boolean(fieldErrors[`${person.id}-firstName`])}
          lastNameInvalid={Boolean(fieldErrors[`${person.id}-lastName`])}
          emailInvalid={Boolean(fieldErrors[`${person.id}-email`])}
          eventsInvalid={Boolean(fieldErrors[`${person.id}-events`])}
        />
      ))}

      {/* The two buttons read as one block, so they sit closer together than
          the form's section rhythm; the submit error belongs between them. */}
      <div className="rsvp-actions">
        <button type="button" className="rsvp-button rsvp-button--add" onClick={addPerson}>
          <span aria-hidden="true">+</span> RSVP for another person
        </button>

        {limitReached && (
          <p className="rsvp-error" role="alert">
            That&apos;s the most one RSVP can cover — {MAX_PARTY_SIZE} guests. Please submit this
            one, then send another RSVP for anyone else.
          </p>
        )}

        {error && (
          <p className="rsvp-error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" className="rsvp-button" disabled={submitting}>
          {submitting ? 'Submitting…' : 'Submit RSVP'}
        </button>
      </div>
    </form>
  )
}
