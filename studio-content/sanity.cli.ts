import {defineCliConfig} from 'sanity/cli'

export default defineCliConfig({
  api: {
    projectId: 'fvep8sfk',
    dataset: 'production'
  },
  deployment: {
    appId: 'rgvbj3syf364lg2lbr0otul3', // https://kartuli-dzeba.sanity.studio
    /**
     * Enable auto-updates for studios.
     * Learn more at https://www.sanity.io/docs/studio/latest-version-of-sanity#k47faf43faf56
     */
    autoUpdates: true,
  },
})
