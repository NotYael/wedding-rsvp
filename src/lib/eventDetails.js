/**
 * The single source of truth for event facts.
 *
 * Both the Details card on the site and the RSVP confirmation email read from
 * here, so a change of venue or time only has to be made once.
 */

/** Marker for values that still need filling in. Grep for it. */
export const PLACEHOLDER = '______'

export const COUPLE = 'Marco & Alessandra'

export const RSVP_DEADLINE = 'March 9, 2027'

export const WEDDING_DATE = 'April 9, 2027'

export const CONTACT_PHONE = '+63 977 819 9135'

/** Shown on the site's Dress Code card and in the confirmation email. */
export const DRESS_CODE = [
  { slug: 'gentlemen', label: 'Gentlemen', lines: ['Barong Tagalog with', 'black pants'] },
  {
    slug: 'ladies',
    label: 'Ladies',
    lines: ['Long gowns in any color.', 'No black & white dresses.'],
  },
]

export const VENUES = [
  {
    key: 'ceremony',
    title: 'Ceremony',
    time: '3:30PM',
    venue: ['Santuario de', 'San Antonio Parish'],
    address: ['3117 McKinley Rd, Forbes Park,', 'Makati City'],
    art: '/church.svg',
    artWidth: 461,
    artHeight: 337,
  },
  {
    key: 'reception',
    title: 'Reception',
    time: '5:30PM',
    venue: ['Manila Polo Club'],
    address: ['35 McKinley Rd, Forbes Park,', 'Makati City'],
    art: '/reception.svg',
    artWidth: 421,
    artHeight: 308,
    artFirst: true,
  },
]

/** A Google Maps search for the venue. The site's Details card and the email both link here. */
export const venueMapsUrl = (venue) =>
  `https://maps.google.com/?q=${encodeURIComponent(`${venue.venue.join(' ')}, ${venue.address.join(' ')}`)}`

/** True when any value the email prints has not been filled in yet. */
export const hasPlaceholders = () => [WEDDING_DATE, CONTACT_PHONE].includes(PLACEHOLDER)
