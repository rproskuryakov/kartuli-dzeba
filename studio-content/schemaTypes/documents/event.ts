import {defineArrayMember, defineField, defineType} from 'sanity'

// Mirrors `TbilisiEvent` in the site (src/data/events.ts). Keep the category and district
// lists in step with it.
const CATEGORIES = [
  ['nightlife', 'Nightlife'],
  ['music', 'Music'],
  ['theatre', 'Theatre'],
  ['art', 'Art'],
  ['drinks', 'Wine & drinks'],
  ['food', 'Food'],
  ['market', 'Markets'],
  ['outdoors', 'Outdoors'],
  ['family', 'Family'],
  ['film', 'Film'],
  ['comedy', 'Comedy'],
  ['talks', 'Talks'],
  ['lecture', 'Lectures'],
  ['tour', 'Tours'],
].map(([value, title]) => ({value, title}))

const DISTRICTS = [
  'Old Tbilisi',
  'Sololaki',
  'Mtatsminda',
  'Vera',
  'Vake',
  'Saburtalo',
  'Chugureti',
  'Didube',
  'Avlabari',
  'Samgori',
]

/**
 * An event that a person has checked or written. Publishing it (Studio's Publish button) is the
 * moderation step; `placement` says where on the site it appears.
 */
export const event = defineType({
  name: 'event',
  title: 'Event',
  type: 'document',
  groups: [
    {name: 'main', title: 'Event', default: true},
    {name: 'publishing', title: 'Publishing'},
    {name: 'news', title: 'From the news'},
  ],
  fields: [
    defineField({
      name: 'placement',
      title: 'Where to show it',
      type: 'string',
      group: 'publishing',
      options: {
        list: [
          {value: 'main', title: 'Main list'},
          {value: 'featured', title: 'Featured carousel (and main list)'},
        ],
        layout: 'radio',
      },
      initialValue: 'main',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'sourceUrl',
      title: 'Crawled event it corrects',
      description:
        'Optional. The ticket page of a crawled event (the link on its card). This record then replaces that crawled event on the site.',
      type: 'url',
      group: 'publishing',
      validation: (r) => r.uri({scheme: ['http', 'https']}),
    }),
    defineField({
      name: 'newsUrl',
      title: 'News article',
      description:
        'Set by the news watcher: the article this draft was made from. Fill in the time and venue, then publish; or delete the draft.',
      type: 'url',
      group: 'news',
      readOnly: true,
    }),
    defineField({name: 'newsSource', title: 'News outlet', type: 'string', group: 'news', readOnly: true}),
    defineField({
      name: 'newsPublishedAt',
      title: 'Article published',
      type: 'datetime',
      group: 'news',
      readOnly: true,
    }),
    defineField({
      name: 'duplicateOfUrl',
      title: 'Same story as',
      description: 'Set by the news watcher: an earlier article that looks like the same event.',
      type: 'url',
      group: 'news',
      readOnly: true,
    }),
    defineField({name: 'title', type: 'string', group: 'main', validation: (r) => r.required()}),
    defineField({name: 'titleKa', title: 'Title (Georgian)', type: 'string', group: 'main'}),
    defineField({
      name: 'start',
      title: 'Starts',
      description: 'Tbilisi time.',
      type: 'datetime',
      group: 'main',
      validation: (r) => r.required(),
    }),
    defineField({
      name: 'allDay',
      title: 'All day',
      description:
        'For a festival, market or exhibition with dates but no clock time. Only the dates of Starts and Ends are used; the site shows no time.',
      type: 'boolean',
      group: 'main',
      initialValue: false,
    }),
    defineField({
      name: 'end',
      title: 'Ends',
      description: 'Leave empty for an ordinary event; it is taken to last three hours.',
      type: 'datetime',
      group: 'main',
      validation: (r) =>
        r.custom((end, ctx) => {
          const start = (ctx.document as {start?: string} | undefined)?.start
          return !end || !start || end > start ? true : 'Must be after the start'
        }),
    }),
    defineField({
      name: 'moreStarts',
      title: 'Other showtimes',
      type: 'array',
      group: 'main',
      of: [defineArrayMember({type: 'datetime'})],
    }),
    defineField({name: 'venue', type: 'string', group: 'main', validation: (r) => r.required()}),
    defineField({
      name: 'district',
      type: 'string',
      group: 'main',
      options: {list: DISTRICTS},
    }),
    defineField({
      name: 'categories',
      type: 'array',
      group: 'main',
      of: [defineArrayMember({type: 'string'})],
      options: {list: CATEGORIES},
    }),
    defineField({
      name: 'tags',
      type: 'array',
      group: 'main',
      of: [defineArrayMember({type: 'string'})],
      options: {layout: 'tags'},
    }),
    defineField({
      name: 'priceGel',
      title: 'Lowest price (GEL)',
      description: '0 means free. Leave empty if the price is unknown.',
      type: 'number',
      group: 'main',
      validation: (r) => r.min(0),
    }),
    defineField({name: 'description', type: 'text', rows: 5, group: 'main'}),
    defineField({
      name: 'image',
      type: 'image',
      group: 'main',
      options: {hotspot: true},
      fields: [defineField({name: 'alt', type: 'string', title: 'Alternative text'})],
    }),
    defineField({
      name: 'booking',
      type: 'object',
      group: 'main',
      description: 'Leave empty for walk-in events.',
      fields: [
        defineField({
          name: 'kind',
          type: 'string',
          options: {
            list: [
              {value: 'tickets', title: 'Tickets'},
              {value: 'booking', title: 'Booking'},
              {value: 'registration', title: 'Registration'},
            ],
          },
        }),
        defineField({
          name: 'url',
          type: 'url',
          validation: (r) => r.uri({scheme: ['http', 'https']}),
        }),
      ],
    }),
    defineField({name: 'soldOut', type: 'boolean', group: 'main', initialValue: false}),
  ],
  preview: {
    select: {title: 'title', start: 'start', venue: 'venue', placement: 'placement', media: 'image'},
    prepare: ({title, start, venue, placement, media}) => ({
      title,
      subtitle: [placement === 'featured' ? '★' : '', start?.slice(0, 10), venue]
        .filter(Boolean)
        .join(' · '),
      media,
    }),
  },
  orderings: [
    {title: 'Start, soonest first', name: 'startAsc', by: [{field: 'start', direction: 'asc'}]},
  ],
})
