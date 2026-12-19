import { defineContentScript } from 'wxt/utils/define-content-script';

export default defineContentScript({
  matches: ['https://studio.youtube.com/*'],
  runAt: 'document_idle',
  main() {
    // Deliberately passive: no Studio DOM scraping, hidden API calls, or automatic actions.
    // The creator opens the extension popup and explicitly chooses a local video.
  },
});
