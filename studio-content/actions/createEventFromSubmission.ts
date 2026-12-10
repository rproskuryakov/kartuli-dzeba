import {useState} from 'react'
import {useClient, type DocumentActionComponent} from 'sanity'
import {useRouter} from 'sanity/router'

/**
 * Document action on a submission: creates a draft `event` from it, marks the submission accepted
 * and opens the new event for checking. The submitter's email is not copied: it is private.
 * Nothing goes on the site until that event is published.
 */
export const CreateEventFromSubmission: DocumentActionComponent = (props) => {
  const client = useClient({apiVersion: '2026-12-10'})
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const doc = (props.draft ?? props.published) as Record<string, any> | null

  if (props.type !== 'eventSubmission' || !doc) return null
  const alreadyDone = doc.status === 'accepted' && doc.createdEvent
  return {
    label: alreadyDone ? 'Event created' : busy ? 'Creating…' : 'Create event',
    tone: 'positive',
    disabled: busy || Boolean(alreadyDone),
    title: alreadyDone ? 'An event was already created from this submission' : undefined,
    onHandle: async () => {
      setBusy(true)
      try {
        // "drafts." makes it a draft; Sanity generates the rest of the id.
        const event = await client.create({
          _id: 'drafts.',
          _type: 'event',
          title: doc.title,
          start: doc.start,
          venue: doc.venue,
          description: doc.description,
          placement: 'main',
          ...(doc.link ? {booking: {kind: 'tickets', url: doc.link}} : {}),
        })
        const eventId = event._id.replace(/^drafts\./, '')
        const tx = client.transaction()
        for (const id of [props.published && props.id, props.draft && `drafts.${props.id}`]) {
          if (id) tx.patch(id, (p) => p.set({status: 'accepted', createdEvent: {_type: 'reference', _ref: eventId, _weak: true}}))
        }
        await tx.commit()
        props.onComplete()
        router.navigateIntent('edit', {id: eventId, type: 'event'})
      } finally {
        setBusy(false)
      }
    },
  }
}
