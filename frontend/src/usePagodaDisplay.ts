import { useEffect, useState } from 'react'
import { api } from './api'
import type { Pagoda, Port } from './api'

export type DisplayStatus = 'connecting' | 'connected' | 'syncing' | 'disconnected' | 'sync-error'

type DisplaySnapshot = {
  pagoda: Pagoda | null
  ports: Port[]
  status: DisplayStatus
  updated: string | null
  warning: boolean
  error: string
}

const initialSnapshot: DisplaySnapshot = {
  pagoda: null, ports: [], status: 'connecting', updated: null, warning: false, error: '',
}
const retryDelay = 2000
const refreshInterval = 15000
const requestTimeout = 5000
const highlightDuration = 2000
const physicalPorts = ['A', 'B', 'C'].flatMap(level =>
  Array.from({ length: 7 }, (_, index) => level + '0' + (index + 1)))

export function usePagodaDisplay(code: string) {
  const [snapshot, setSnapshot] = useState(initialSnapshot)
  const [highlighted, setHighlighted] = useState<ReadonlySet<number>>(new Set())

  useEffect(() => {
    let active = true
    let retryTimer = 0
    let stopConnection: (() => void) | undefined
    let refreshOnResume: (() => void) | undefined
    let previousPorts: Port[] = []
    const highlightTimers = new Map<number, number>()

    setSnapshot(initialSnapshot)
    setHighlighted(new Set())

    function highlightChanges(ports: Port[]) {
      const previous = new Map(previousPorts.map(port => [port.id, port]))
      previousPorts = ports
      const changed = ports.filter(port => {
        const old = previous.get(port.id)
        return old && old.wire?.reference !== port.wire?.reference
      })
      if (!changed.length) return
      setHighlighted(current => new Set([...current, ...changed.map(port => port.id)]))
      for (const { id } of changed) {
        window.clearTimeout(highlightTimers.get(id))
        highlightTimers.set(id, window.setTimeout(() => {
          highlightTimers.delete(id)
          setHighlighted(current => {
            const remaining = new Set(current)
            remaining.delete(id)
            return remaining
          })
        }, highlightDuration))
      }
    }

    async function connect() {
      const controller = new AbortController()
      let socket: WebSocket | undefined
      let closed = false
      let refreshing = false
      let refreshPending = false
      let refreshTimer = 0
      let readyTimer = 0

      function stop() {
        closed = true
        controller.abort()
        window.clearTimeout(refreshTimer)
        window.clearTimeout(readyTimer)
        refreshOnResume = undefined
        socket?.close()
      }
      stopConnection = stop

      function fail(status: 'disconnected' | 'sync-error', error: string, retry = true) {
        if (!active || closed) return
        stop()
        setSnapshot(current => ({ ...current, status, warning: retry || Boolean(current.updated), error }))
        if (retry) retryTimer = window.setTimeout(connect, retryDelay)
      }

      async function read<T>(path: string) {
        const timer = window.setTimeout(() => controller.abort(), requestTimeout)
        try {
          return await api<T>(path, { signal: controller.signal })
        } finally {
          window.clearTimeout(timer)
        }
      }

      let pagoda: Pagoda | undefined
      try {
        const pagodas = await read<Pagoda[]>('/pagodas')
        if (closed) return
        pagoda = pagodas.find(item => item.code === code)
      } catch {
        fail('disconnected', 'Serveur inaccessible.')
        return
      }
      if (!pagoda) {
        fail('sync-error', 'Pagoda introuvable.', false)
        return
      }

      const currentPagoda = pagoda
      setSnapshot(current => ({ ...current, pagoda: currentPagoda }))
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      try {
        socket = new WebSocket(protocol + '//' + location.host + '/ws/pagodas/' + currentPagoda.id)
      } catch {
        fail('disconnected', 'Connexion au serveur temps réel impossible.')
        return
      }

      async function refresh() {
        if (closed || socket?.readyState !== WebSocket.OPEN) return
        if (refreshing) {
          refreshPending = true
          return
        }
        refreshing = true
        window.clearTimeout(refreshTimer)
        setSnapshot(current => ({ ...current, status: 'syncing' }))
        try {
          const ports = await read<Port[]>('/pagodas/' + currentPagoda.id + '/ports')
          if (closed) return
          if (socket?.readyState !== WebSocket.OPEN) {
            fail('disconnected', 'Connexion au serveur temps réel interrompue.')
            return
          }
          const codes = new Set(ports.filter(port => port.code[0] === port.level).map(port => port.code))
          if (ports.length !== physicalPorts.length || !physicalPorts.every(code => codes.has(code))) {
            throw new Error('Grille de ports incomplète')
          }
          highlightChanges(ports)
          setSnapshot({
            pagoda: currentPagoda, ports, status: 'connected', updated: new Date().toISOString(),
            warning: false, error: '',
          })
        } catch {
          fail('sync-error', 'Impossible de synchroniser les ports.')
        } finally {
          refreshing = false
          if (!closed) {
            if (refreshPending) {
              refreshPending = false
              void refresh()
            } else {
              refreshTimer = window.setTimeout(refresh, refreshInterval)
            }
          }
        }
      }

      readyTimer = window.setTimeout(() => fail('disconnected', 'Le serveur temps réel ne répond pas.'), requestTimeout)
      socket.onmessage = () => {
        // The server signals readiness after subscribing, then sends assignment changes.
        window.clearTimeout(readyTimer)
        refreshOnResume = refresh
        void refresh()
      }
      socket.onerror = socket.onclose = () => fail('disconnected', 'Connexion au serveur temps réel interrompue.')
    }

    function resume() {
      if (document.visibilityState === 'visible') refreshOnResume?.()
    }

    document.addEventListener('visibilitychange', resume)
    void connect()
    return () => {
      active = false
      document.removeEventListener('visibilitychange', resume)
      window.clearTimeout(retryTimer)
      stopConnection?.()
      for (const timer of highlightTimers.values()) window.clearTimeout(timer)
    }
  }, [code])

  return { ...snapshot, highlighted }
}
