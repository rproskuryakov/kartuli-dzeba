import {defineField, defineType} from 'sanity'

/**
 * Written by the site's submission form (the Worker's `/api/submit`), never by hand. Review it,
 * then use the "Create event" action: it copies what is right into a draft `event` and marks this accepted. Submissions never reach the
 * site by themselves: the site only reads `event` documents.
 */
export const eventSubmission = defineType({
  name: 'eventSubmission',
  title: 'Event submission',
  type: 'document',
  fields: [
    defineField({
      name: 'status',
      type: 'string',
      options: {
        list: [
          {value: 'new', title: 'New'},
          {value: 'accepted', title: 'Accepted (event created)'},
          {value: 'rejected', title: 'Rejected'},
        ],
        layout: 'radio',
      },
      initialValue: 'new',
    }),
    defineField({name: 'title', type: 'string'}),
    defineField({name: 'start', title: 'Starts', description: 'Entered as Tbilisi time.', type: 'datetime'}),
    defineField({name: 'venue', type: 'string'}),
    defineField({name: 'link', title: 'Link', type: 'url'}),
    defineField({name: 'description', type: 'text', rows: 4}),
    defineField({name: 'contactEmail', title: 'Submitter email', type: 'string'}),
    defineField({
      name: 'createdEvent',
      title: 'Event created from this',
      type: 'reference',
      to: [{type: 'event'}],
      weak: true, // the event can be deleted without being blocked by this link
      readOnly: true,
    }),
    defineField({name: 'submittedAt', type: 'datetime', readOnly: true}),
  ],
  preview: {
    select: {title: 'title', start: 'start', status: 'status'},
    prepare: ({title, start, status}) => ({
      title,
      subtitle: [status === 'new' ? '● new' : status, start?.slice(0, 10)].filter(Boolean).join(' · '),
    }),
  },
  orderings: [{title: 'Newest first', name: 'newest', by: [{field: 'submittedAt', direction: 'desc'}]}],
})
