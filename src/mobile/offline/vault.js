import { nativeAuth } from '../auth'

const enc = new TextEncoder()
const bytes = value => Uint8Array.from(atob(value), char => char.charCodeAt(0))
function base64(data) {
  const parts = []
  for (let i = 0; i < data.length; i += 16384) parts.push(String.fromCharCode(...data.subarray(i, i + 16384)))
  return btoa(parts.join(''))
}

export const lifetime = 24 * 60 * 60 * 1000
export function valid(snapshot, now = Date.now()) {
  const age = now - snapshot?.verified
  return age >= 0 && age < lifetime
}

// Every write uses a fresh filename and nonce. Authenticate the record's
// identity as well as its contents to prevent swapping files between drafts.
export async function cipher(secret, owner) {
  const key = await crypto.subtle.importKey('raw', bytes(secret), 'AES-GCM', false, ['encrypt', 'decrypt'])
  const params = (id, iv) => ({ name: 'AES-GCM', iv, additionalData: enc.encode(owner + '/' + id) })
  return {
    async seal(id, data) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const body = await crypto.subtle.encrypt(params(id, iv), key, data)
      const result = new Uint8Array(12 + body.byteLength)
      result.set(iv)
      result.set(new Uint8Array(body), 12)
      return base64(result)
    },
    async open(id, value) {
      const data = bytes(value)
      return crypto.subtle.decrypt(params(id, data.slice(0, 12)), key, data.subarray(12))
    },
  }
}

export async function authenticate() {
  const { BiometricAuth } = await import('@aparajita/capacitor-biometric-auth')
  const status = await BiometricAuth.checkBiometry()
  if (!status.deviceIsSecure && !status.isAvailable) throw Error('Set up a device passcode or biometrics first.')
  await BiometricAuth.authenticate({ reason: 'Unlock LearnScope offline records', allowDeviceCredential: true })
}

const pointer = uid => nativeAuth.storageKey + '-offline-v1-' + uid

export async function pendingCount(uid) {
  const head = await nativeAuth.storage.getItem(pointer(uid))
  return head ? JSON.parse(head).count : 0
}

// Only the pointer, key and pending count live in Keychain/Keystore.
// An interrupted write leaves the previous complete manifest reachable.
export async function openVault(uid, create = false) {
  const storage = nativeAuth.storage
  const slot = pointer(uid)
  let value = await storage.getItem(slot)
  if (!value && !create) return null
  const head = value ? JSON.parse(value) : {
    secret: base64(crypto.getRandomValues(new Uint8Array(32))), dir: crypto.randomUUID(),
  }
  const { Directory, Filesystem } = await import('@capacitor/filesystem')
  const { Capacitor } = await import('@capacitor/core')
  const directory = Capacitor.getPlatform() === 'ios' ? Directory.LibraryNoCloud : Directory.Data
  const path = 'offline/' + head.dir
  const entry = id => ({ directory, path: path + '/' + id })
  const codec = await cipher(head.secret, slot)
  async function write(data) {
    const id = crypto.randomUUID()
    await Filesystem.writeFile({ ...entry(id), data: await codec.seal(id, data), recursive: true })
    return id
  }
  async function read(id) {
    return codec.open(id, (await Filesystem.readFile(entry(id))).data)
  }
  const state = head.id ? JSON.parse(new TextDecoder().decode(await read(head.id))) :
    { tasks: [], lessons: [], people: [], snapshot: null }
  return {
    state,
    async attach(file) {
      return { id: await write(await file.arrayBuffer()), name: file.name, type: file.type, size: file.size }
    },
    async file(ref) {
      return new File([await read(ref.id)], ref.name, { type: ref.type })
    },
    async commit() {
      const id = await write(enc.encode(JSON.stringify(state)))
      const next = { ...head, id, count: state.tasks.length }
      if (await storage.getItem(slot) !== value) throw Error('Offline records changed. Reopen to refresh.')
      await storage.setItem(slot, JSON.stringify(next))
      value = JSON.stringify(next)
      const keep = new Set([id, ...state.tasks.flatMap(t => t.files.map(f => f.id)),
        ...state.lessons.map(l => l.media?.id)])
      // Clean orphaned attachments only after the new pointer is durable.
      try {
        for (const file of (await Filesystem.readdir({ directory, path })).files) {
          if (!keep.has(file.name)) await Filesystem.deleteFile(entry(file.name))
        }
      } catch { /* retry on next commit */ }
    },
    async erase() {
      await storage.removeItem(slot)
      await Filesystem.rmdir({ directory, path, recursive: true }).catch(() => {})
    },
  }
}

// Serialize manifest mutations, including foreground/background transitions.
let tail = Promise.resolve()
export function exclusive(fn) {
  const work = tail.then(fn)
  tail = work.catch(() => {})
  return work
}

export async function beforeLogout(uid) {
  return exclusive(async () => {
    const info = await nativeAuth.storage.getItem(pointer(uid))
    if (!info) return true
    if (JSON.parse(info).count && !window.confirm('Signing out will permanently remove unsent work on this phone. Discard it and sign out?')) return false
    const vault = await openVault(uid)
    await vault.erase()
    return true
  })
}
