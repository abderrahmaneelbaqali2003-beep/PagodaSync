import { useEffect, useState } from 'react'
import { Clock3, Maximize, Minimize, Radio, TriangleAlert } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { barcodeNotice, dateTime } from './api'
import { Barcode, Brand, DemoBadge, Modal, PortGrid } from './components'
import { usePagodaDisplay } from './usePagodaDisplay'
import type { DisplayStatus } from './usePagodaDisplay'

const statusLabels: Record<DisplayStatus, string> = {
  connecting: 'Connexion en cours',
  connected: 'Connecté',
  syncing: 'Synchronisation en cours',
  disconnected: 'Déconnecté',
  'sync-error': 'Erreur de synchronisation',
}

export function Display() {
  const { code = '' } = useParams()
  return <OperatorDisplay key={code} code={code.toUpperCase()} />
}

function OperatorDisplay({ code }: { code: string }) {
  const { pagoda, ports, status, updated, warning, error, highlighted } = usePagodaDisplay(code)
  const [selected, setSelected] = useState<number | null>(null)
  const [fullscreenError, setFullscreenError] = useState('')
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement))
  const port = ports.find(item => item.id === selected)
  const pagodaCode = pagoda?.code ?? code
  const canShowBarcode = status === 'connected' && !warning

  useEffect(() => { document.title = 'PagodaSync Display' }, [])
  useEffect(() => {
    const updateFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', updateFullscreen)
    return () => document.removeEventListener('fullscreenchange', updateFullscreen)
  }, [])

  async function fullscreen() {
    setFullscreenError('')
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch { setFullscreenError('Le plein écran est indisponible dans ce navigateur.') }
  }

  return <main className="operator">
    <header className="operator-top">
      <Brand />
      <div className="operator-controls">
        <DemoBadge />
        <button className="secondary" onClick={() => void fullscreen()}>
          {isFullscreen ? <Minimize size={18} aria-hidden="true" /> : <Maximize size={18} aria-hidden="true" />}
          {isFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
        </button>
      </div>
    </header>
    <div className="operator-content">
      <section className="display-summary" aria-labelledby="display-title">
        <div>
          <h1 id="display-title">Pagoda {pagodaCode}</h1>
          {pagoda && <p>Projet {pagoda.project} · Zone {pagoda.zone} (provisoire) · Affectations provisoires</p>}
        </div>
        <div className="sync">
          <span className="connection" data-status={status} role="status"><Radio size={17} aria-hidden="true" />{statusLabels[status]}</span>
          <span className="sync-time"><Clock3 size={16} aria-hidden="true" />Dernière synchronisation {updated ? <time dateTime={updated}>{dateTime(updated)}</time> : '—'}</span>
        </div>
      </section>
      {warning && <div className="connection-warning" role="alert">
        <TriangleAlert size={23} aria-hidden="true" />
        <div>
          <strong>CONNEXION PERDUE</strong>
          <p>Les références affichées peuvent être obsolètes. Vérification nécessaire avant utilisation.</p>
          {error && <p>{error}</p>}
        </div>
      </div>}
      {!warning && error && <p role="alert" className="error">{error}</p>}
      {fullscreenError && <p role="alert" className="error">{fullscreenError}</p>}
      {!!ports.length && <PortGrid ports={ports} select={item => setSelected(item.id)} highlighted={highlighted} operator />}
    </div>
    {port && <Modal title={'Port ' + port.code} close={() => setSelected(null)} className="operator-dialog">
      <dl className="port-details">
        <div><dt>Pagoda</dt><dd>{pagodaCode}</dd></div>
        <div><dt>Niveau</dt><dd>{port.level}</dd></div>
        <div><dt>Référence Wire</dt><dd>{port.wire?.reference ?? 'Libre'}</dd></div>
        {port.wire && canShowBarcode && <div><dt>Valeur encodée</dt><dd>{port.wire.barcode_value}</dd></div>}
      </dl>
      {warning ? <p className="error" role="alert">Connexion perdue. Les références peuvent être obsolètes. Code-barres masqué jusqu’à la prochaine synchronisation réussie.</p>
        : port.wire && <div className="operator-barcode">
          {canShowBarcode ? <><p className="notice">{barcodeNotice}</p><Barcode wire={port.wire} large /></>
            : <p role="status">Synchronisation en cours. Code-barres temporairement masqué.</p>}
        </div>}
      <div className="actions"><button className="primary" onClick={() => setSelected(null)}>Retour à la Pagoda</button></div>
    </Modal>}
  </main>
}
