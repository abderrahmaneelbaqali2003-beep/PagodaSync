import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { History, TriangleAlert } from 'lucide-react'
import JsBarcode from 'jsbarcode'
import yazakiLogo from './assets/yazaki-logo.jpg'
import type { Change, Port, Wire } from './api'
import { barcodeNotice, dateTime } from './api'

export function Brand() {
  return <div className="brand">
    <div className="brand-plate">
      <div className="brand-crop">
        <img src={yazakiLogo} width={1096} height={612} alt="Yazaki" />
      </div>
    </div>
    <div className="brand-text">
      <span className="brand-name">PagodaSync</span>
      <span className="brand-subtitle">Digital Wire Labeling &amp; Pagoda Management System</span>
    </div>
  </div>
}

export function DemoBadge() {
  return <strong className="demo"><TriangleAlert size={15} aria-hidden="true" />DEMO - Non validé pour la production</strong>
}

export function Barcode({ wire, large = false, exportable = false }: { wire: Wire; large?: boolean; exportable?: boolean }) {
  const svg = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => {
    if (!svg.current) return
    JsBarcode(svg.current, wire.barcode_value, {
      format: 'CODE128', text: wire.reference, height: large ? 110 : 34,
      width: large ? 3 : 1.5, fontSize: large ? 25 : 13, margin: 13,
    })
    const width = svg.current.getAttribute('width')!.replace('px', '')
    const height = svg.current.getAttribute('height')!.replace('px', '')
    svg.current.setAttribute('viewBox', '0 0 ' + width + ' ' + height)
  }, [wire, large])

  function download() {
    if (!svg.current) return
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg.current)], { type: 'image/svg+xml' }))
    const link = document.createElement('a')
    link.href = url
    link.download = wire.reference + '.svg'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <div className="barcode">
    <svg ref={svg} role="img" aria-label={'Code 128 ' + wire.reference} />
    {exportable && <button className="secondary" onClick={download}>Exporter en SVG</button>}
  </div>
}

export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} onCancel={event => { event.preventDefault(); close() }} aria-label={title}>
    <header className="section-head"><h2>{title}</h2><button className="secondary" onClick={close}>Fermer</button></header>
    <div className="dialog-body">{children}</div>
  </dialog>
}

export function PortGrid({ ports, select, operator = false }: { ports: Port[]; select: (port: Port) => void; operator?: boolean }) {
  return <div className="levels">{['A', 'B', 'C'].map(level =>
    <section key={level} aria-label={'Niveau ' + level}>
      <h2 className="level-label">Niveau {level}</h2>
      <div className="port-row">{ports.filter(port => port.level === level).map(port => {
        const label = <><span>{port.code}</span><strong>{port.wire?.reference ?? 'Libre'}</strong></>
        const className = 'port ' + (port.wire ? 'assigned' : 'free')
        return operator && !port.wire
          ? <div className={className} key={port.id}>{label}</div>
          : <button className={className} key={port.id} onClick={() => select(port)}>{label}</button>
      })}</div>
    </section>
  )}</div>
}

export function HistoryTable({ changes }: { changes: Change[] }) {
  return changes.length === 0 ? <div className="empty-state"><History size={21} aria-hidden="true" /><p>Aucune modification enregistrée.</p></div> :
    <div className="table-scroll"><table>
      <thead><tr>{['Pagoda', 'Port', 'Ancienne référence', 'Nouvelle référence', 'Date et heure', 'Utilisateur'].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{changes.map(change => <tr key={change.id}>
        <td>{change.pagoda}</td><td><span className="code-tag">{change.port}</span></td><td>{change.old_reference ?? 'Libre'}</td>
        <td>{change.new_reference ?? 'Libre'}</td><td>{dateTime(change.changed_at)}</td><td>{change.changed_by}</td>
      </tr>)}</tbody>
    </table></div>
}

export function WireDetail({ wire, close }: { wire: Wire; close: () => void }) {
  return <Modal title={wire.reference} close={close}>
    <p className="notice">{barcodeNotice}</p>
    <Barcode wire={wire} large exportable />
  </Modal>
}
