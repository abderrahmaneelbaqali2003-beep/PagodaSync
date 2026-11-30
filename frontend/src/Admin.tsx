import { useEffect, useRef, useState } from 'react'
import { Barcode as BarcodeIcon, Boxes, CircleCheck, CircleDashed, ExternalLink, Gauge, Grid2X2, History, LoaderCircle, PackageCheck, Search, Trash2, TriangleAlert } from 'lucide-react'
import { Link, NavLink, Route, Routes } from 'react-router-dom'
import { api, barcodeNotice } from './api'
import type { Change, Pagoda, Port, Wire } from './api'
import { Barcode, Brand, DemoBadge, HistoryTable, Modal, PortGrid, WireDetail } from './components'

type Inventory = { pagodas: Pagoda[]; wires: Wire[]; ports: Port[][]; history: Change[] }

async function getInventory(): Promise<Inventory> {
  const [pagodas, wires, history] = await Promise.all([
    api<Pagoda[]>('/pagodas'), api<Wire[]>('/wires'), api<Change[]>('/assignments/history?limit=200'),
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
    { label: 'Hors Pagodas (source)', value: data.wires.some(wire => wire.outside_pagoda !== null)
      ? data.wires.filter(wire => wire.outside_pagoda).length : '—', Icon: Search },
    { label: 'Affectations provisoires', value: data.pagodas.reduce((total, pagoda, index) =>
      total + (pagoda.status === 'PROVISOIRE' ? data.ports[index].filter(port => port.wire).length : 0), 0), Icon: TriangleAlert },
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

function matchesQuery(query: string, ...values: (string | null | undefined)[]) {
  return values.some(value => value?.toLowerCase().includes(query))
}

function Wires({ wires }: { wires: Wire[] }) {
  const [query, setQuery] = useState('')
  const [wireType, setWireType] = useState('')
  const [storageType, setStorageType] = useState('')
  const [page, setPage] = useState(0)
  const [detail, setDetail] = useState<Wire | null>(null)
  const types = [...new Set(wires.flatMap(wire => wire.wire_type ? [wire.wire_type] : []))].sort()
  const storage = [...new Set(wires.flatMap(wire => wire.storage_type ? [wire.storage_type] : []))].sort()
  const matches = wires.filter(wire => matchesQuery(query.trim().toLowerCase(), wire.reference)
    && (!wireType || wire.wire_type === wireType) && (!storageType || wire.storage_type === storageType))
  const pageSize = 25
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize))
  const currentPage = Math.min(page, pageCount - 1)
  const first = currentPage * pageSize
  return <>
    <h1>Références Wire</h1>
    <p className="notice">{barcodeNotice}</p>
    <div className="management-fields">
      <label className="field">Rechercher une référence
        <span className="search-field"><Search size={17} aria-hidden="true" /><input type="search" value={query}
          onChange={event => { setQuery(event.target.value); setPage(0) }} placeholder="Ex. S007876360" /></span>
      </label>
      <label className="field">Type de Wire<select value={wireType} onChange={event => { setWireType(event.target.value); setPage(0) }}>
        <option value="">Tous les types</option>{types.map(type => <option key={type}>{type}</option>)}
      </select></label>
      <label className="field">Type de stockage<select value={storageType} onChange={event => { setStorageType(event.target.value); setPage(0) }}>
        <option value="">Tous les stockages</option>{storage.map(type => <option key={type}>{type}</option>)}
      </select></label>
    </div>
    <div className="panel table-scroll"><table className="wire-table">
      <thead><tr>{['Référence', 'Projet', 'Type de Wire', 'Couleur principale', 'Couleur secondaire', 'Longueur', 'Stockage',
        'Adresse 3 niveaux', 'Valeur encodée', 'Symbologie'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{matches.slice(first, first + pageSize).map(wire => <tr key={wire.id}>
        <td><button className="reference-link" onClick={() => setDetail(wire)}>{wire.reference}</button></td>
        <td>{wire.project}</td><td>{wire.wire_type ?? '—'}</td><td>{wire.color_1 ?? '—'}</td><td>{wire.color_2 ?? '—'}</td>
        <td>{wire.length ?? '—'}</td><td>{wire.storage_type ?? '—'}</td><td>{wire.address_3level ?? '—'}</td>
        <td className="wire-reference">{wire.barcode_value}</td><td><span className="code-tag">{wire.barcode_type}</span></td>
      </tr>)}</tbody>
    </table>{!matches.length && <p className="empty-state" role="status">Aucune référence ne correspond à la recherche.</p>}</div>
    <div className="catalogue-pagination">
      <p role="status">{matches.length ? `${first + 1}–${Math.min(first + pageSize, matches.length)} sur ${matches.length} références` : '0 référence'}</p>
      <div className="actions">
        <button className="secondary" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Précédente</button>
        <button className="secondary" disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>Suivante</button>
      </div>
    </div>
    {detail && <WireDetail wire={detail} close={() => setDetail(null)} />}
  </>
}

function AssignmentEditor({ pagoda, port, wires, close, saved }: {
  pagoda: Pagoda; port: Port; wires: Wire[]; close: () => void; saved: () => void
}) {
  const [query, setQuery] = useState('')
  const [choice, setChoice] = useState<number | null | undefined>(undefined)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const comparison = useRef<HTMLHeadingElement>(null)
  const [error, setError] = useState('')
  const current = port.wire?.id ?? null
  const selected = wires.find(wire => wire.id === choice)
  const matches = wires.filter(wire => matchesQuery(query.trim().toLowerCase(), wire.reference))

  useEffect(() => { if (confirm) comparison.current?.focus() }, [confirm])

  async function save() {
    if (choice === undefined || saving.current) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      await api('/ports/' + port.id + '/assignment', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wire_reference_id: choice }),
      })
      saved()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Erreur inconnue.')
      saving.current = false
      setBusy(false)
    }
  }

  return <Modal title={'Affectation · ' + port.code} close={close} busy={busy}>
    <dl className="port-details">
      <div><dt>Pagoda</dt><dd>{pagoda.code}</dd></div>
      <div><dt>Port</dt><dd>{port.code}</dd></div>
      <div><dt>Niveau</dt><dd>{port.level}</dd></div>
      <div><dt>Capacité</dt><dd>{port.capacity}</dd></div>
    </dl>
    {confirm ? <>
      <h3 className="comparison-title" ref={comparison} tabIndex={-1}>Confirmer l’affectation provisoire</h3>
      <dl className="assignment-preview">
        <div><dt>Ancienne référence</dt><dd>{port.wire?.reference ?? 'Libre'}</dd></div>
        <div><dt>Nouvelle référence</dt><dd>{selected?.reference ?? 'Libre'}</dd></div>
      </dl>
      <p className="notice">Cette confirmation enregistre uniquement l’affectation dans PagodaSync. Le déplacement physique reste à vérifier.</p>
      <div className="actions"><button className="secondary" disabled={busy} onClick={() => { setError(''); setConfirm(false) }}>Retour</button>
        <button className="primary" disabled={busy} aria-busy={busy} onClick={() => void save()}>
          {busy && <LoaderCircle className="loading-icon" size={17} aria-hidden="true" />}{busy ? 'Enregistrement…' : 'Confirmer'}
        </button>
      </div>
    </> : <>
      <p>Référence actuelle <strong>{port.wire?.reference ?? 'Libre'}</strong></p>
      {port.wire && <Barcode wire={port.wire} />}
      <label className="field">Rechercher une référence<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="field">Nouvelle affectation
        <select value={choice === null ? 'free' : choice ?? ''} onChange={event => setChoice(
          event.target.value === 'free' ? null : event.target.value ? Number(event.target.value) : undefined
        )}>
          <option value="">Choisir une référence</option><option value="free">Libérer le port</option>
          {selected && !matches.includes(selected) && <option value={selected.id}>{selected.reference}</option>}
          {matches.map(wire => <option value={wire.id} key={wire.id}>{wire.reference}</option>)}
        </select>
      </label>
      {selected && selected.id !== current && <Barcode wire={selected} large />}
      {(port.wire || selected) && <p className="notice">{barcodeNotice}</p>}
      <div className="actions"><button className="primary" disabled={choice === undefined || choice === current} onClick={() => setConfirm(true)}>Vérifier la modification</button></div>
    </>}
    {error && <p role="alert" className="error">Échec de l’enregistrement. {error}</p>}
  </Modal>
}

function ClearPagodaDialog({ pagoda, total, assigned, close, saved }: {
  pagoda: Pagoda; total: number; assigned: number; close: () => void; saved: (count: number) => void
}) {
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saving = useRef(false)
  const operationId = useRef<string | undefined>(undefined)

  async function clear() {
    if (saving.current || confirmation !== pagoda.code) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      operationId.current ??= crypto.randomUUID?.()
      const result = await api<{ cleared_ports: number }>('/pagodas/' + pagoda.id + '/clear-assignments', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation, operation_id: operationId.current }),
        signal: AbortSignal.timeout(15000),
      })
      saved(result.cleared_ports)
    } catch (failure) {
      if (failure instanceof TypeError || (failure instanceof DOMException && failure.name === 'TimeoutError')) {
        setError('Connexion interrompue ou délai dépassé. Résultat non confirmé. Vous pouvez réessayer la même demande.')
      } else {
        setError(failure instanceof Error ? failure.message : 'La libération a échoué.')
      }
      saving.current = false
      setBusy(false)
    }
  }

  return <Modal title={'Libérer tous les ports · ' + pagoda.code} close={close} busy={busy}>
    <dl className="port-details">
      <div><dt>Pagoda</dt><dd>{pagoda.code}</dd></div>
      <div><dt>Projet</dt><dd>{pagoda.project}</dd></div>
      <div><dt>Nombre total de ports</dt><dd>{total}</dd></div>
      <div><dt>Ports actuellement affectés</dt><dd>{assigned}</dd></div>
      <div><dt>Ports à libérer</dt><dd>{assigned}</dd></div>
    </dl>
    <p className="notice">Cette action libérera tous les ports de la Pagoda sélectionnée. Les références seront conservées dans le catalogue.</p>
    <form onSubmit={event => { event.preventDefault(); void clear() }}>
      <label className="field">Saisissez le code exact {pagoda.code} pour confirmer
        <input value={confirmation} onChange={event => setConfirmation(event.target.value)}
          autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={busy} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="secondary" type="button" disabled={busy} onClick={close}>Annuler</button>
        <button className="primary" type="submit" disabled={busy || confirmation !== pagoda.code} aria-busy={busy}>
          {busy && <LoaderCircle className="loading-icon" size={17} aria-hidden="true" />}
          {busy ? 'Libération en cours…' : 'Confirmer la libération'}
        </button>
      </div>
    </form>
  </Modal>
}

function Management({ data, reload, emptied }: { data: Inventory; reload: () => void; emptied: (id: number) => void }) {
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<Port | null>(null)
  const [clearing, setClearing] = useState(false)
  const [message, setMessage] = useState('')
  const [query, setQuery] = useState('')
  const pagoda = data.pagodas[index]
  if (!pagoda) return <p>Aucune Pagoda disponible.</p>

  const ports = data.ports[index]
  const assigned = ports.filter(port => port.wire).length
  const term = query.trim().toLowerCase()
  const results = term ? ports.filter(port => matchesQuery(term, port.code, port.wire?.reference)) : []
  const matchIds = term ? new Set(results.map(port => port.id)) : undefined

  return <>
    <h1>Gestion des Pagodas</h1>
    <div className="management-fields">
      <label className="field">Pagoda<select value={index} onChange={event => { setIndex(Number(event.target.value)); setQuery(''); setMessage('') }}>
        {data.pagodas.map((item, offset) => <option key={item.id} value={offset}>{item.name}</option>)}
      </select></label>
      <label className="field">Rechercher un port ou une référence
        <span className="search-field"><Search size={17} aria-hidden="true" /><input type="search" value={query}
          onChange={event => setQuery(event.target.value)} placeholder="Ex. A01 ou S007876360" /></span>
      </label>
    </div>
    <ul className="pagoda-summary" aria-label="Informations de la Pagoda">
      <li>Pagoda <strong>{pagoda.code}</strong></li><li>Projet <strong>{pagoda.project}</strong></li><li>Zone <strong>{pagoda.zone}</strong> (provisoire)</li>
      <li><strong>{assigned}</strong> affectés</li><li><strong>{ports.length - assigned}</strong> libres</li>
    </ul>
    {term && <div className="port-results">
      <p role="status">{results.length ? `${results.length} port(s) trouvé(s)` : 'Aucun port ne correspond à la recherche.'}</p>
      {results.map(port => <button className="secondary" key={port.id} onClick={() => setSelected(port)}>
        <strong>{port.code}</strong> {port.wire?.reference ?? 'Libre'}
      </button>)}
    </div>}
    <p className="notice">Affectations provisoires · Validation IE requise</p>
    <div className="pagoda-actions">
      <Link className="secondary" to={'/display/' + pagoda.code} target="_blank" rel="noopener"><ExternalLink size={16} />Écran opérateur {pagoda.code}</Link>
      <button className="secondary danger-outline" type="button" disabled={assigned === 0} onClick={() => setClearing(true)}>
        <Trash2 size={16} aria-hidden="true" />Libérer tous les ports
      </button>
    </div>
    {message && <p className="success" role="status">{message}</p>}
    <PortGrid ports={ports} select={setSelected} matches={matchIds} />
    {selected && <AssignmentEditor pagoda={pagoda} port={selected} wires={data.wires.filter(wire => wire.project === pagoda.project)}
      close={() => setSelected(null)} saved={() => { setMessage('Affectation enregistrée.'); setSelected(null); reload() }} />}
    {clearing && <ClearPagodaDialog pagoda={pagoda} total={ports.length} assigned={assigned} close={() => setClearing(false)}
      saved={count => {
        setMessage(count ? 'Tous les ports de la Pagoda ' + pagoda.code + ' ont été libérés.'
          : 'Tous les ports de la Pagoda ' + pagoda.code + ' étaient déjà libres.')
        setClearing(false)
        emptied(pagoda.id)
      }} />}
  </>
}

function localDate(value: string) {
  const date = new Date(value)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-')
}

function HistoryPage({ changes }: { changes: Change[] }) {
  const [query, setQuery] = useState('')
  const [date, setDate] = useState('')
  const term = query.trim().toLowerCase()
  const filtered = changes.filter(change =>
    (!term || matchesQuery(term, change.port, change.old_reference, change.new_reference))
    && (!date || localDate(change.changed_at) === date))
  return <>
    <h1>Historique</h1>
    <div className="management-fields">
      <label className="field">Rechercher dans l’historique
        <span className="search-field"><Search size={17} aria-hidden="true" /><input type="search" value={query}
          onChange={event => setQuery(event.target.value)} placeholder="Port ou référence" /></span>
      </label>
      <label className="field">Date de modification<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
      {(query || date) && <button className="secondary" onClick={() => { setQuery(''); setDate('') }}>Effacer les filtres</button>}
    </div>
    <section className="panel"><HistoryTable changes={filtered} filtered={Boolean(term || date)} /></section>
    {changes.length === 200 && <p className="history-scope">Filtres appliqués aux 200 dernières modifications.</p>}
  </>
}

export function Admin() {
  const [data, setData] = useState<Inventory | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const reload = () => {
    setError('')
    setLoading(true)
    setRevision(value => value + 1)
  }
  function refreshAfterClear(pagodaId: number) {
    setData(current => current && ({
      ...current,
      ports: current.ports.map((ports, index) => current.pagodas[index].id === pagodaId
        ? ports.map(port => ({ ...port, wire: null })) : ports),
    }))
    reload()
  }

  useEffect(() => { document.title = 'PagodaSync Admin' }, [])
  useEffect(() => {
    let active = true
    getInventory().then(result => { if (active) { setData(result); setError('') } })
      .catch(failure => { if (active) setError(failure instanceof Error ? failure.message : 'Erreur inconnue.') })
      .finally(() => { if (active) setLoading(false) })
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
      {!!data?.pagodas.length && <nav className="operator-links" aria-label="Écrans opérateur">
        <p><ExternalLink size={15} aria-hidden="true" />Écrans opérateur</p>
        <div>{data.pagodas.map(pagoda => <Link to={'/display/' + pagoda.code} key={pagoda.id} target="_blank"
          rel="noopener" aria-label={'Écran opérateur ' + pagoda.code}>{pagoda.code}</Link>)}</div>
      </nav>}
    </aside>
    <main className="workspace">
      <header className="topbar"><span className="area-label"><PackageCheck size={18} aria-hidden="true" />Supervision</span><DemoBadge /></header>
      <div className="content">
        {error && <div className="error load-error">
          <div role="alert"><TriangleAlert size={20} aria-hidden="true" /><span>
            <strong>{data ? 'Actualisation impossible.' : 'Les données de supervision sont indisponibles.'}</strong> {error}
          </span></div>
          <button className="secondary" onClick={reload}>Réessayer</button>
        </div>}
        {loading && <div className="loading-state" role="status"><LoaderCircle className="loading-icon" size={20} aria-hidden="true" />
          {data ? 'Actualisation des données…' : 'Chargement des données de supervision…'}</div>}
        {data ? <Routes>
          <Route index element={<Dashboard data={data} />} />
          <Route path="references" element={<Wires wires={data.wires} />} />
          <Route path="pagodas" element={<Management data={data} reload={reload} emptied={refreshAfterClear} />} />
          <Route path="historique" element={<HistoryPage changes={data.history} />} />
          <Route path="*" element={<Link to="/admin">Retour au tableau de bord</Link>} />
        </Routes> : null}
      </div>
    </main>
  </div>
}
