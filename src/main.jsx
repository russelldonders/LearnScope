import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { SpeedInsights } from '@vercel/speed-insights/react'
import { anonymiseVital } from './lib/speedInsights'
import './index.css'
import App from './App.jsx'

if (import.meta.env.MODE === 'mobile') {
  const { CapacitorHttp } = await import('@capacitor/core')
  const { mobileFetch } = await import('./mobile/transport')
  window.fetch = mobileFetch(window.fetch.bind(window), options => CapacitorHttp.request(options), import.meta.env.VITE_MOBILE_ORIGIN)
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
    {/* Real-user page performance; URLs are stripped of ids and codes first. */}
    {import.meta.env.MODE !== 'mobile' && <SpeedInsights beforeSend={anonymiseVital} />}
  </StrictMode>,
)
