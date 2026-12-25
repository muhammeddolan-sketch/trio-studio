import { Dialog } from '../../components/ui.tsx'
import { show } from '../../stores/app.ts'
import { releases } from './releases.ts'

export function ChangelogDialog() {
  return <Dialog title="Ne eklendi?" onClose={() => show(null)}>
    {releases.map(r => <section key={r.version} className="release">
      <h3>{r.version}<small>{r.date}</small></h3>
      <ul>{r.items.map(item => <li key={item}>{item}</li>)}</ul>
    </section>)}
  </Dialog>
}
