export type Wire = {
  id: number; reference: string; project: string; barcode_value: string; barcode_type: string;
  wire_type: string | null; color_1: string | null; color_2: string | null; length: string | null;
  storage_type: string | null; address_3level: string | null; outside_pagoda: boolean | null
}
export type Pagoda = { id: number; name: string; code: string; project: string; zone: string; status: string }
export type Port = { id: number; level: string; code: string; capacity: number; wire: Wire | null }
export type Change = {
  id: number; pagoda: string; port: string; old_reference: string | null; new_reference: string | null;
  changed_at: string; changed_by: string
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api' + path, { cache: 'no-store', ...init })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(typeof body?.detail === 'string' ? body.detail : 'Erreur du serveur (' + response.status + ')')
  }
  return response.json()
}

export const dateTime = (value: string) => new Date(value).toLocaleString('fr-FR')
export const barcodeNotice = 'Codes-barres de démonstration : format et valeurs à confirmer par IE.'
