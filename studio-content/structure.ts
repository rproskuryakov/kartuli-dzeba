import type {StructureResolver} from 'sanity/structure'

const submissions = (S: Parameters<StructureResolver>[0], id: string, title: string, status: string) =>
  S.listItem()
    .id(id)
    .title(title)
    .child(
      S.documentList()
        .id(id)
        .title(title)
        .schemaType('eventSubmission')
        .filter('_type == "eventSubmission" && coalesce(status, "new") == $status')
        .params({status})
        .defaultOrdering([{field: 'submittedAt', direction: 'desc'}]),
    )

/** Events to publish, then the review queue for what visitors submitted. */
export const structure: StructureResolver = (S) =>
  S.list()
    .title('Content')
    .items([
      S.listItem()
        .id('events')
        .title('Events')
        .child(
          S.list()
            .title('Events')
            .items([
              S.listItem()
                .id('events-featured')
                .title('Featured')
                .child(
                  S.documentList()
                    .id('events-featured')
                    .title('Featured events')
                    .schemaType('event')
                    .filter('_type == "event" && placement == "featured"')
                    .defaultOrdering([{field: 'start', direction: 'asc'}]),
                ),
              S.listItem()
                .id('events-from-news')
                .title('From the news (to complete)')
                .child(
                  S.documentList()
                    .id('events-from-news')
                    .title('Drafts made from news articles')
                    .schemaType('event')
                    .filter('_type == "event" && defined(newsUrl) && !defined(duplicateOfUrl)')
                    .defaultOrdering([{field: 'newsPublishedAt', direction: 'desc'}]),
                ),
              S.documentTypeListItem('event').title('All events'),
            ]),
        ),
      S.divider(),
      S.listItem()
        .id('submissions')
        .title('Submissions')
        .child(
          S.list()
            .title('Submissions')
            .items([
              submissions(S, 'submissions-new', 'To review', 'new'),
              submissions(S, 'submissions-accepted', 'Accepted', 'accepted'),
              submissions(S, 'submissions-rejected', 'Rejected', 'rejected'),
            ]),
        ),
    ])
