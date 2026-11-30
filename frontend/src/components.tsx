import { useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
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

export function Barcode({ wire, large = false, exportable = false, miniature = false }: { wire: Wire; large?: boolean; exportable?: boolean; miniature?: boolean }) {
  const svg = useRef<SVGSVGElement>(null)
  const [invalid, setInvalid] = useState(false)
  const { barcode_value: value, reference } = wire

  useLayoutEffect(() => {
    const image = svg.current
    if (!image) return
    try {
      image.replaceChildren()
      JsBarcode(image, value, {
        format: 'CODE128', text: reference, height: large ? 110 : 34,
        width: large ? 3 : 1.5, fontSize: large ? 25 : 13, margin: 13,
      })
      const width = Number.parseFloat(image.getAttribute('width') ?? '')
      const height = Number.parseFloat(image.getAttribute('height') ?? '')
      if (!width || !height || !image.querySelector('rect')) throw new Error('Code 128 vide')
      image.setAttribute('viewBox', '0 0 ' + width + ' ' + height)
      setInvalid(false)
    } catch {
      image.replaceChildren()
      setInvalid(true)
    }
  }, [value, reference, large])

  function download() {
    if (!svg.current || invalid) return
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg.current)], { type: 'image/svg+xml' }))
    const link = document.createElement('a')
    link.href = url
    link.download = wire.reference + '.svg'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const content = <>
    <svg ref={svg} style={invalid ? { display: 'none' } : undefined} role="img" aria-label={'Code 128 ' + reference} />
    {invalid && (miniature ? <span className="barcode-error">Code-barres indisponible</span>
      : <p className="error" role="alert">Impossible de générer le code-barres Code 128 pour {reference}.</p>)}
    {exportable && !invalid && <button className="secondary" onClick={download}>Exporter en SVG</button>}
  </>
  return miniature ? <span className="barcode">{content}</span> : <div className="barcode">{content}</div>
}

export function Modal({ title, children, close, className, busy = false }: {
  title: string; children: ReactNode; close: () => void; className?: string; busy?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current
    const opener = document.activeElement
    element?.showModal()
    return () => {
      element?.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])
  return <dialog ref={dialog} className={className} onCancel={event => { event.preventDefault(); if (!busy) close() }} aria-label={title}>
    <header className="section-head"><h2>{title}</h2><button className="secondary" disabled={busy} onClick={close}>Fermer</button></header>
    <div className="dialog-body">{children}</div>
  </dialog>
}

export function PortGrid({ ports, select, operator = false, highlighted, matches }: {
  ports: Port[]; select: (port: Port) => void; operator?: boolean
  highlighted?: ReadonlySet<number>; matches?: ReadonlySet<number>
}) {
  return <div className="levels">{['A', 'B', 'C'].map(level =>
    <section key={level} aria-label={'Niveau ' + level}>
      <h2 className="level-label">Niveau {level}</h2>
      <div className="port-row">{ports.filter(port => port.level === level).sort((left, right) => left.code.localeCompare(right.code)).map(port => {
        const reference = port.wire?.reference ?? 'Libre'
        const referenceSize = operator && port.wire ? { '--wire-length': reference.length } as CSSProperties : undefined
        const label = <><span>{port.code}</span><strong style={referenceSize}>{reference}</strong></>
        const className = 'port ' + (port.wire ? 'assigned' : 'free')
        return operator && !port.wire
          ? <div className={className} key={port.id} data-updated={highlighted?.has(port.id)}>{label}</div>
          : <button className={className} key={port.id} data-updated={highlighted?.has(port.id)}
              data-match={matches?.has(port.id)} onClick={() => select(port)}>{label}</button>
      })}</div>
    </section>
  )}</div>
}

export function HistoryTable({ changes, filtered = false }: { changes: Change[]; filtered?: boolean }) {
  return changes.length === 0 ? <div className="empty-state" role="status"><History size={21} aria-hidden="true" />
    <p>{filtered ? 'Aucune modification ne correspond aux filtres.' : 'Aucune modification enregistrée.'}</p></div> :
    <div className="table-scroll"><table className="history-table">
      <thead><tr>{['Pagoda', 'Port', 'Ancienne référence', 'Nouvelle référence', 'Date et heure', 'Utilisateur'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{changes.map(change => <tr key={change.id}>
        <td>{change.pagoda}</td><td><span className="code-tag">{change.port}</span></td>
        <td className="old-reference">{change.old_reference ?? 'Libre'}</td>
        <td className="new-reference">{change.new_reference ?? 'Libre'}</td>
        <td><time dateTime={change.changed_at}>{dateTime(change.changed_at)}</time></td><td>{change.changed_by}</td>
      </tr>)}</tbody>
    </table></div>
}

export function WireDetail({ wire, close }: { wire: Wire; close: () => void }) {
  const fields = [
    ['Projet', wire.project], ['Type de Wire', wire.wire_type], ['Couleur principale', wire.color_1],
    ['Couleur secondaire', wire.color_2], ['Longueur', wire.length], ['Type de stockage', wire.storage_type],
    ['Adresse 3 niveaux', wire.address_3level], ['Valeur encodée', wire.barcode_value], ['Symbologie', wire.barcode_type],
  ]
  return <Modal title={wire.reference} close={close}>
    <dl className="port-details">{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}</dl>
    <p className="notice">{barcodeNotice}</p>
    <Barcode wire={wire} large exportable />
  </Modal>
}
