import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource/instrument-serif/latin-400.css'
import '@fontsource/instrument-serif/latin-400-italic.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import './styles.css'
import App from './App'

// A setup QR / link can carry the API key in the fragment:
//   https://<user>.github.io/<repo>/#key=<url-encoded-key>
// Store it for the provider to pick up, then clear the fragment so it does not
// linger in history or get copied around.
try {
  const match = /^#key=(.+)$/.exec(window.location.hash)
  if (match) {
    const decoded = decodeURIComponent(match[1])
    if (decoded) window.localStorage.setItem('denpa-setup-key', decoded)
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/`)
  }
} catch {
  // A malformed fragment should never stop the app from booting.
}

createRoot(document.getElementById('root')!).render(<App />)

registerSW({
  immediate: true,
})
