import { createClient } from '@sanity/client';

/**
 * Read-only client for the Studio's published content (`studio-content/`). The project is public
 * and needs no token. Plain `process.env`, not `import.meta.env`, so Node's test runner can load it.
 */
export const sanity = createClient({
  projectId: process.env.PUBLIC_SANITY_PROJECT_ID || 'fvep8sfk',
  dataset: process.env.PUBLIC_SANITY_DATASET || 'production',
  apiVersion: '2026-12-10',
  useCdn: false, // builds read fresh content
});
