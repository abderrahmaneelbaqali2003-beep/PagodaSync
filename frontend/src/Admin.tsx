import { useEffect, useState } from 'react'
import { Barcode as BarcodeIcon, Boxes, CircleCheck, CircleDashed, ExternalLink, Gauge, Grid2X2, History, PackageCheck } from 'lucide-react'
import { Link, NavLink, Route, Routes } from 'react-router-dom'
import { api, barcodeNotice } from './api'
import type { Change, Pagoda, Port, Wire } from './api'
import { Barcode, Brand, DemoBadge, HistoryTable, Modal, PortGrid, WireDetail } from './components'

type Inventory = { pagodas: Pagoda[]; wires: Wire[]; ports: Port[][]; history: Change[] }

async function getInventory(): Promise<Inventory> {
  const [pagodas, wires, history] = await Promise.all([
    api<Pagoda[]>('/pagodas'), api<Wire[]>('/wires'), api<Change[]>('/assignments/history'),
  ])
  const ports = await Promise.all(pagodas.map(pagoda => api<Port[]>('/pagodas/' + pagoda.id + '/ports')))
  return { pagodas, wires, ports, history }
}

function Dashboard({ data }: { data: Inventory }) {
  const ports = data.ports.flat()
  const assigned = ports.filter(port => port.wire).length
  const stats = [
    { label: 'Pagodas', value: data.pagodas.length, Icon: Boxes },
    { label: 'Ports', value: ports.length, Icon: Grid2X2 },
    { label: 'Ports affectés', value: assigned, Icon: CircleCheck, tone: 'success' },
    { label: 'Ports libres', value: ports.length - assigned, Icon: CircleDashed },
    { label: 'Références disponibles', value: data.wires.length, Icon: BarcodeIcon },
  ]
  return <>
    <h1>Tableau de bord</h1>
    <dl className="stats">{stats.map(({ label, value, Icon, tone }) => <div className="stat" key={label}>
      <dt>{label}</dt>
      <dd>{value}</dd>
      <span className="stat-icon" data-tone={tone}><Icon size={20} aria-hidden="true" /></span>
    </div>)}</dl>
    <section className="panel">
      <header className="panel-header"><h2>Dernières modifications</h2><Link to="/admin/historique">Voir l’historique</Link></header>
      <HistoryTable changes={data.history.slice(0, 5)} />
    </section>
  </>
}

function Wires({ wires }: { wires: Wire[] }) {
  const [query, setQuery] = useState('')
  const [detail, setDetail] = useState<Wire | null>(null)
  const matches = wires.filter(wire => wire.reference.toLowerCase().includes(query.trim().toLowerCase()))
  return <>
    <h1>Références Wire</h1>
    <p className="notice">{barcodeNotice}</p>
    <label className="field">Rechercher une référence<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Ex. S007876360" /></label>
    <div className="panel table-scroll"><table>
      <thead><tr>{['Référence', 'Projet', 'Valeur encodée', 'Symbologie', 'Code-barres'].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{matches.map(wire => <tr key={wire.id}>
        <td><strong className="wire-reference">{wire.reference}</strong></td><td>{wire.project}</td><td className="wire-reference">{wire.barcode_value}</td><td><span className="code-tag">{wire.barcode_type}</span></td>
        <td><button className="barcode-button" onClick={() => setDetail(wire)} aria-label={'Agrandir ' + wire.reference}><Barcode wire={wire} /></button></td>
      </tr>)}</tbody>
    </table>{!matches.length && <p className="empty-state">Aucune référence trouvée.</p>}</div>
    {detail && <WireDetail wire={detail} close={() => setDetail(null)} />}
  </>
}

function AssignmentEditor({ port, wires, close, saved }: { port: Port; wires: Wire[]; close: () => void; saved: () => void }) {
  const [query, setQuery] = useState('')
  const [choice, setChoice] = useState<number | null | undefined>(undefined)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const current = port.wire?.id ?? null
  const selected = wires.find(wire => wire.id === choice)
  const matches = wires.filter(wire => wire.reference.toLowerCase().includes(query.trim().toLowerCase()))

  async function save() {
    if (choice === undefined || busy) return
    setBusy(true)
    setError('')
    try {
      await api('/ports/' + port.id + '/assignment', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wire_reference_id: choice }),
      })
      saved()
    } catch (failure) {
      setError(String(failure instanceof Error ? failure.message : failure))
      setBusy(false)
    }
  }

  return <Modal title={'Affectation · ' + port.code} close={() => { if (!busy) close() }}>
    <p>Référence actuelle <strong>{port.wire?.reference ?? 'Libre'}</strong> · Capacité {port.capacity}</p>
    {confirm ? <>
      <p>Confirmer l’affectation provisoire de <strong>{selected?.reference ?? 'Libre'}</strong> au port {port.code} ?</p>
      <div className="actions"><button className="secondary" disabled={busy} onClick={() => setConfirm(false)}>Retour</button>
        <button className="primary" disabled={busy} onClick={() => void save()}>{busy ? 'Enregistrement…' : 'Confirmer'}</button></div>
    </> : <>
      <label className="field">Rechercher une référence<input value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="field">Nouvelle affectation
        <select value={choice === null ? 'free' : choice ?? ''} onChange={event => setChoice(
          event.target.value === 'free' ? null : event.target.value ? Number(event.target.value) : undefined
        )}>
          <option value="">Choisir une référence</option><option value="free">Libérer le port</option>
          {selected && !matches.includes(selected) && <option value={selected.id}>{selected.reference}</option>}
          {matches.map(wire => <option value={wire.id} key={wire.id}>{wire.reference}</option>)}
        </select>
      </label>
      {selected && <><p className="notice">{barcodeNotice}</p><Barcode wire={selected} large /></>}
      <div className="actions"><button className="primary" disabled={choice === undefined || choice === current} onClick={() => setConfirm(true)}>Vérifier la modification</button></div>
    </>}
    {error && <p role="alert" className="error">{error}</p>}
  </Modal>
}

function Management({ data, reload }: { data: Inventory; reload: () => void }) {
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<Port | null>(null)
  const [message, setMessage] = useState('')
  const pagoda = data.pagodas[index]
  if (!pagoda) return <p>Aucune Pagoda disponible.</p>

  return <>
    <h1>Gestion des Pagodas</h1>
    <label className="field">Pagoda<select value={index} onChange={event => { setIndex(Number(event.target.value)); setMessage('') }}>
      {data.pagodas.map((item, offset) => <option key={item.id} value={offset}>{item.name} · {item.project} · {item.zone}</option>)}
    </select></label>
    <p className="notice">Affectations provisoires · Validation IE requise</p>
    {message && <p className="success" role="status">{message}</p>}
    <PortGrid ports={data.ports[index]} select={setSelected} />
    {selected && <AssignmentEditor port={selected} wires={data.wires.filter(wire => wire.project === pagoda.project)}
      close={() => setSelected(null)} saved={() => { setMessage('Affectation enregistrée.'); setSelected(null); reload() }} />}
  </>
}

export function Admin() {
  const [data, setData] = useState<Inventory | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const reload = () => setRevision(value => value + 1)
  useEffect(() => { document.title = 'PagodaSync Admin' }, [])
  useEffect(() => {
    let active = true
    getInventory().then(result => { if (active) { setData(result); setError('') } })
      .catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [revision])
  const navigation = [
    { to: '/admin', icon: Gauge, label: 'Tableau de bord' },
    { to: '/admin/references', icon: BarcodeIcon, label: 'Références Wire' },
    { to: '/admin/pagodas', icon: Boxes, label: 'Gestion des Pagodas' },
    { to: '/admin/historique', icon: History, label: 'Historique' },
  ]
  return <div className="shell">
    <aside className="sidebar">
      <Link to="/admin" className="sidebar-brand" aria-label="PagodaSync – tableau de bord"><Brand /></Link>
      <nav aria-label="Supervision">{navigation.map(({ to, icon: Icon, label }) =>
        <NavLink key={to} to={to} end><Icon size={19} aria-hidden="true" />{label}</NavLink>
      )}</nav>
      <Link className="display-link" to="/display/S03" target="_blank" rel="noopener"><ExternalLink size={17} />Écran opérateur S03</Link>
    </aside>
    <main className="workspace">
      <header className="topbar"><span className="area-label"><PackageCheck size={18} aria-hidden="true" />Supervision</span><DemoBadge /></header>
      <div className="content">
        {error && <p className="error" role="alert">{error} <button className="secondary" onClick={reload}>Réessayer</button></p>}
        {data ? <Routes>
          <Route index element={<Dashboard data={data} />} />
          <Route path="references" element={<Wires wires={data.wires} />} />
          <Route path="pagodas" element={<Management data={data} reload={reload} />} />
          <Route path="historique" element={<><h1>Historique</h1><section className="panel"><HistoryTable changes={data.history} /></section></>} />
          <Route path="*" element={<Link to="/admin">Retour au tableau de bord</Link>} />
        </Routes> : !error && <p role="status">Chargement…</p>}
      </div>
    </main>
  </div>
}
