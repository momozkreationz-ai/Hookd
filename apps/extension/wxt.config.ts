import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  manifest: {
    name: 'Hookd Upload Intelligence',
    description: 'Creator-controlled video analysis before publishing.',
    permissions: ['storage'],
    host_permissions: ['https://studio.youtube.com/*'],
  },
});
