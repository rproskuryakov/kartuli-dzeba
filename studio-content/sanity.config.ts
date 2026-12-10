import {defineConfig} from 'sanity'
import {structureTool} from 'sanity/structure'
import {visionTool} from '@sanity/vision'
import {schemaTypes} from './schemaTypes'
import {structure} from './structure'
import {CreateEventFromSubmission} from './actions/createEventFromSubmission'

export default defineConfig({
  name: 'default',
  title: 'content',

  projectId: 'fvep8sfk',
  dataset: 'production',

  plugins: [structureTool({structure}), visionTool()],

  document: {
    actions: (prev, {schemaType}) =>
      schemaType === 'eventSubmission' ? [CreateEventFromSubmission, ...prev] : prev,
  },

  schema: {
    types: schemaTypes,
  },
})
