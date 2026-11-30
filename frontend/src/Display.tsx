import { useEffect, useState } from 'react'
import { Layers3, Maximize, Radio } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { api, barcodeNotice, dateTime } from './api'
import type { Pagoda, Port } from './api'
import { Barcode, Modal, PortGrid } from './components'

function useDisplay(code: string) {
  const [pagoda, setPagoda] = useState<Pagoda | null>(null)
  const [ports, setPorts] = useState<Port[]>([])
  const [status, setStatus] = useState('Connexion…')
  const [updated, setUpdated] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    let socket: WebSocket | undefined
    let retry = 0
    let revision = 0
    const controller = new AbortController()
    setPagoda(null)
    setPorts([])
    setUpdated(null)
    setStatus('Connexion…')
    setError('')

    async function refresh(id: number) {
      const request = ++revision
      try {
        const result = await api<Port[]>('/pagodas/' + id + '/ports', { signal: controller.signal })
        if (!active || request !== revision) return
        setPorts(result)
        setUpdated(new Date().toISOString())
        setError('')
        if (socket?.readyState === WebSocket.OPEN) setStatus('Connecté')
      } catch {
        if (!active || request !== revision) return
        setError('Impossible de synchroniser les ports.')
        setStatus('Déconnecté')
        socket?.close()
      }
    }

    async function connect() {
      try {
        const list = await api<Pagoda[]>('/pagodas', { signal: controller.signal })
        if (!active) return
        const item = list.find(candidate => candidate.code === code)
        if (!item) {
          setError('Pagoda introuvable.')
          setStatus('Déconnecté')
          return
        }
        setPagoda(item)
        const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
        socket = new WebSocket(protocol + '//' + location.host + '/ws/pagodas/' + item.id)
        socket.onmessage = () => { void refresh(item.id) }
        socket.onerror = () => socket?.close()
        socket.onclose = () => {
          if (!active) return
          setStatus('Déconnecté')
          retry = window.setTimeout(connect, 2000)
        }
        void refresh(item.id)
      } catch {
        if (!active) return
        setStatus('Déconnecté')
        setError('Serveur inaccessible.')
        retry = window.setTimeout(connect, 2000)
      }
    }

    void connect()
    return () => {
      active = false
      controller.abort()
      window.clearTimeout(retry)
      socket?.close()
    }
  }, [code])
  return { pagoda, ports, status, updated, error }
}

export function Display() {
  const { code = '' } = useParams()
  const { pagoda, ports, status, updated, error } = useDisplay(code.toUpperCase())
  const [selected, setSelected] = useState<number | null>(null)
  const [fullscreenError, setFullscreenError] = useState('')
  const port = ports.find(item => item.id === selected)

  async function fullscreen() {
    setFullscreenError('')
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch { setFullscreenError('Le plein écran est indisponible dans ce navigateur.') }
  }

  return <main className="operator">
    <header className="operator-top">
      <div>
        <div className="brand"><Layers3 aria-hidden="true" />PagodaSync</div>
        <h1>Pagoda {pagoda?.code ?? code.toUpperCase()}</h1>
        {pagoda && <p>Projet {pagoda.project} · Zone {pagoda.zone} · Affectations provisoires</p>}
      </div>
      <div className="operator-controls">
        <strong className="demo">DEMO - Non validé pour la production</strong>
        <button className="secondary" onClick={() => void fullscreen()}><Maximize size={18} />Plein écran</button>
      </div>
    </header>
    <div className="sync" role="status"><span className={status === 'Connecté' ? 'online' : ''}><Radio size={19} />{status}</span>
      <span>Dernière synchronisation {updated ? dateTime(updated) : '—'}</span></div>
    {error && <p role="alert" className="error">{error}</p>}
    {fullscreenError && <p role="alert" className="error">{fullscreenError}</p>}
    {!!ports.length && <PortGrid ports={ports} select={item => setSelected(item.id)} operator />}
    {port && <Modal title={'Port ' + port.code} close={() => setSelected(null)}>
      {port.wire ? <><p className="notice">{barcodeNotice}</p><Barcode wire={port.wire} large /></> : <p>Libre</p>}
      <div className="actions"><button className="primary" onClick={() => setSelected(null)}>Retour à la grille</button></div>
    </Modal>}
  </main>
}
