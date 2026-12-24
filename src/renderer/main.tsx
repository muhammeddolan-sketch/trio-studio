import { createRoot } from 'react-dom/client'
import { Button, FeedbackHost } from './components/ui.tsx'
import { PopoverHost, TooltipHost } from './components/popover.tsx'
import { Shell } from './layouts/Shell.tsx'
import { boot } from './stores/app.ts'
import './styles/tokens.css'
import './styles/components.css'
import './styles/app.css'

const element = document.getElementById('root')!
const fatal = (title: string, error: unknown) => <div className="fatal"><b>{title}</b><p>{error instanceof Error ? error.message : String(error)}</p><Button onClick={() => location.reload()}>Yeniden yükle</Button></div>
// Yakalanmayan çizim hatası ekranı boşaltır; yerine sebep ve çıkış yolu gösterilir. Görevler ana süreçte sürer.
const root = createRoot(element, { onUncaughtError: error => { console.error(error); queueMicrotask(() => createRoot(element.appendChild(document.createElement('div'))).render(fatal('Ekran çizilemedi', error))) } })
root.render(<><Shell /><FeedbackHost /><PopoverHost /><TooltipHost /></>)
boot().catch(error => root.render(fatal('Trio Studio açılamadı', error)))
