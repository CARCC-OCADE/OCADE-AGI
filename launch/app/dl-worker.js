// Downloads the offline model into OPFS: parallel 16 MiB byte ranges written straight to disk
// through sync access handles, each range checked against its SHA-256 from the signed manifest.
// A `.done` file keeps one byte per range, so an interrupted download resumes where it stopped.

const PARALLEL = 6
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')

async function fetchRange(url, token, start, end, attempt = 0) {
  try {
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token, Range: `bytes=${start}-${end}` } })
    if (r.status === 401 || r.status === 403) throw Object.assign(new Error('auth'), { fatal: true })
    if (r.status !== 206 && r.status !== 200) throw new Error('http ' + r.status)
    return await r.arrayBuffer()
  } catch (error) {
    if (error.fatal || attempt >= 4) throw error
    await new Promise(res => setTimeout(res, 1000 * 2 ** attempt))
    return fetchRange(url, token, start, end, attempt + 1)
  }
}

// After a reload the previous page's download worker can still hold the file for a moment: wait for it.
async function openHandle(dir, name) {
  const file = await dir.getFileHandle(name, { create: true })
  for (let attempt = 0; ; attempt++) {
    try {
      return await file.createSyncAccessHandle()
    } catch (error) {
      if (error.name !== 'NoModificationAllowedError' || attempt >= 40) throw error
      await new Promise(res => setTimeout(res, 250))
    }
  }
}

async function downloadFile(dir, file, base, token, progress) {
  const handle = await openHandle(dir, file.name)
  const doneHandle = await openHandle(dir, file.name + '.done').catch(error => {
    handle.close()
    throw error
  })
  try {
    const done = new Uint8Array(file.chunks.length)
    if (doneHandle.getSize() === done.length) doneHandle.read(done, { at: 0 })
    if (handle.getSize() !== file.size) handle.truncate(file.size)
    const pending = file.chunks.map((_, i) => i).filter(i => !done[i])
    progress(file.chunks.length - pending.length, 0)
    const tries = new Map()
    let failed = 0 // since the last range that arrived
    const retry = i => {
      tries.set(i, (tries.get(i) || 0) + 1)
      if (tries.get(i) > 5) throw new Error('range ' + i + ' keeps failing')
      pending.push(i)
    }
    const next = async () => {
      while (pending.length) {
        const i = pending.shift()
        const start = i * file.chunk
        const end = Math.min(file.size, start + file.chunk) - 1
        let bytes
        try {
          bytes = await fetchRange(`${base}/${encodeURIComponent(file.name)}`, token, start, end)
        } catch (error) {
          if (error.fatal) throw error
          // Every range that was on its way failed, each after several tries: the server is down, not one range broken.
          if (++failed >= Math.min(PARALLEL, file.chunks.length)) throw Object.assign(error, { message: 'server' })
          retry(i) // retried later, after the other ranges
          continue
        }
        if (bytes.byteLength !== end - start + 1 || hex(await crypto.subtle.digest('SHA-256', bytes)) !== file.chunks[i]) {
          retry(i) // corrupted range: fetch it again
          continue
        }
        failed = 0
        handle.write(new Uint8Array(bytes), { at: start })
        handle.flush()
        done[i] = 1
        doneHandle.write(done, { at: 0 })
        doneHandle.flush()
        progress(1, bytes.byteLength)
      }
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL, pending.length || 1) }, next))
    if (done.some(d => !d)) throw new Error('incomplete')
  } finally {
    handle.close()
    doneHandle.close()
  }
}

self.onmessage = async ({ data }) => {
  const { files, base, token, dirName } = data
  try {
    const root = await navigator.storage.getDirectory()
    const dir = await (await root.getDirectoryHandle('ocade-models', { create: true })).getDirectoryHandle(dirName, { create: true })
    const total = files.reduce((n, f) => n + f.chunks.length, 0)
    let chunks = 0
    let bytes = 0
    for (const file of files)
      await downloadFile(dir, file, base, token, (c, b) => {
        chunks += c
        bytes += b
        self.postMessage({ type: 'progress', done: chunks, total, bytes })
      })
    self.postMessage({ type: 'done' })
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message || String(error) })
  }
}
