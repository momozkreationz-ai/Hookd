import { defineConfig } from 'wxt';

const configuredOrigin = process.env.HOOKD_API_ORIGIN || 'http://localhost:3000';
const apiUrl = new URL(configuredOrigin);
if (!['http:', 'https:'].includes(apiUrl.protocol)) throw new Error('HOOKD_API_ORIGIN must use HTTP or HTTPS');
const apiOrigin = apiUrl.origin;
const configuredStorageOrigin = process.env.HOOKD_STORAGE_ORIGIN || 'http://localhost:9000';
const storageUrl = new URL(configuredStorageOrigin);
if (!['http:', 'https:'].includes(storageUrl.protocol)) throw new Error('HOOKD_STORAGE_ORIGIN must use HTTP or HTTPS');
const storageOrigin = storageUrl.origin;

export default defineConfig({
  srcDir: 'src',
  vite: () => ({
    define: {
      __HOOKD_API_BASE__: JSON.stringify(`${apiOrigin}/api/v1`),
    },
  }),
  manifest: {
    name: 'Hookd Upload Intelligence',
    description: 'Creator-controlled video analysis before publishing.',
    permissions: ['storage'],
    host_permissions: [`${apiOrigin}/*`, `${storageOrigin}/*`, 'https://studio.youtube.com/*'],
  },
});
