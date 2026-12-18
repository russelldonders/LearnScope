import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import NotificationDrawer from '../src/components/NotificationDrawer'

const items = Array.from({ length: 12 }, (_, id) => ({
  id: String(id), title: 'Check-in due', detail: 'Review your skill rating.',
  source: 'Personal', actions: [{ label: 'Review', href: '/skills' }],
}))
const root = createRoot(document.getElementById('root'))
root.render(<MemoryRouter><NotificationDrawer items={items} onClose={() => root.unmount()} /></MemoryRouter>)
