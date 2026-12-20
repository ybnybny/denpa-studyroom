import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import './styles.css'
import App from './App'

// A setup QR / link can carry the API key and an optional sync code:
//   https://<user>.github.io/<repo>/#key=<url-encoded-key>&sync=<sync-code>
// Store it for the provider to pick up, then clear the fragment so it does not
// linger in history or get copied around.
try {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const key = params.get('key')
  const sync = params.get('sync')
  if (key) window.localStorage.setItem('denpa-setup-key', key)
  if (sync) window.localStorage.setItem('studyroom-setup-sync', sync)
  if (key || sync) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/`)
  }
} catch {
  // A malformed fragment should never stop the app from booting.
}

createRoot(document.getElementById('root')!).render(<App />)

registerSW({
  immediate: true,
})
