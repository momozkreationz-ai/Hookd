import { defineConfig } from 'wxt';

const configuredOrigin = process.env.HOOKD_API_ORIGIN || 'http://localhost:3000';
const apiUrl = new URL(configuredOrigin);
if (!['http:', 'https:'].includes(apiUrl.protocol)) throw new Error('HOOKD_API_ORIGIN must use HTTP or HTTPS');
const apiOrigin = apiUrl.origin;
export default defineConfig({
  srcDir: 'src',
  vite: () => ({
    define: {
      __HOOKD_API_BASE__: JSON.stringify(`${apiOrigin}/api/v1`),
    },
  }),
  manifest: {
    name: 'Hookd Creator Intelligence',
    description: 'YouTube-first creator discovery and public opportunity research.',
    permissions: ['storage'],
    host_permissions: [`${apiOrigin}/*`, 'https://studio.youtube.com/*'],
  },
});
