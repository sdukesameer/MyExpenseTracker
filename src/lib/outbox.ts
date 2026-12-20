/* ---------------------------------------------------------------------------
   Offline writes — an outbox in IndexedDB

   An add that cannot reach Supabase is kept here and sent when the connection
   returns. Queued rows show in the lists marked PENDING and count towards the
   month's totals, so adding something offline never looks like it did nothing.
   Same database and store names as 1.x, so anything queued before the upgrade
   is still sent.
   --------------------------------------------------------------------------- */

import type { Expense, NewExpense } from './types'

const DB = 'expense-tracker'
const STORE = 'outbox'

interface Entry {
  id: string
  userId: string
  fields: NewExpense & { user_id: string }
  queuedAt: string
}

let dbPromise: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (!('indexedDB' in globalThis)) return reject(new Error('No IndexedDB'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }).catch((e) => {
    dbPromise = null
    throw e
  })
  return dbPromise
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const req = fn(t.objectStore(STORE))
    t.oncomplete = () => resolve(req ? req.result : undefined)
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error)
  })
}

export async function queueExpense(fields: NewExpense, userId: string): Promise<Expense> {
  const entry: Entry = {
    id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    userId,
    fields: { user_id: userId, amount: fields.amount, date: fields.date, type: fields.type, note: fields.note, billed: !!fields.billed },
    queuedAt: new Date().toISOString(),
  }
  await tx('readwrite', (s) => {
    s.put(entry)
  })
  return toExpense(entry)
}

const toExpense = (e: Entry): Expense => ({
  id: e.id,
  amount: Number(e.fields.amount),
  date: e.fields.date,
  type: e.fields.type,
  note: e.fields.note,
  billed: !!e.fields.billed,
  updated_at: e.queuedAt,
  created_at: e.queuedAt,
  pending: true,
})

export async function pendingExpenses(userId: string): Promise<Expense[]> {
  try {
    const rows = ((await tx<Entry[]>('readonly', (s) => s.getAll())) ?? []) as Entry[]
    return rows
      .filter((r) => r.userId === userId)
      .sort((a, b) => (a.queuedAt < b.queuedAt ? 1 : -1))
      .map(toExpense)
  } catch {
    return []
  }
}

export async function removeQueued(id: string) {
  try {
    await tx('readwrite', (s) => {
      s.delete(id)
    })
  } catch {
    /* already gone */
  }
}
