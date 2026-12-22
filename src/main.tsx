import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { initMapFromUrl } from './game/maps'

initMapFromUrl()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
