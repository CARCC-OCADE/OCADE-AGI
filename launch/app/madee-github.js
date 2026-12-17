// GitHub from MADEE, straight from the browser to api.github.com with the person's own token (kept on this device
// only): import a repository, push the project as one commit to a branch, open a pull request.
const API = 'https://api.github.com'
const MAX_FILES = 400
const MAX_SIZE = 1_000_000

export function client(token) {
  const call = async (method, path, body) => {
    const r = await fetch(API + path, {
      method,
      headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    })
    const data = r.status === 204 ? {} : await r.json().catch(() => ({}))
    if (!r.ok) throw Object.assign(new Error(data.message || 'GitHub error ' + r.status), { status: r.status })
    return data
  }
  const b64 = text => { const bytes = new TextEncoder().encode(text); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s) }
  const unb64 = data => new TextDecoder().decode(Uint8Array.from(atob(data.replace(/\n/g, '')), c => c.charCodeAt(0)))
  const repoPath = repo => { if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Use owner/name, for example octocat/hello-world'); return '/repos/' + repo }
  return {
    user: () => call('GET', '/user'),
    /** Text files of a branch (default branch when none): { files, branch, skipped }. */
    async pull(repo, branch) {
      const base = repoPath(repo)
      branch ||= (await call('GET', base)).default_branch
      const { tree, truncated } = await call('GET', `${base}/git/trees/${encodeURIComponent(branch)}?recursive=1`)
      const files = {}
      let skipped = truncated ? 1 : 0
      for (const item of tree.filter(t => t.type === 'blob')) {
        if (Object.keys(files).length >= MAX_FILES || item.size > MAX_SIZE) { skipped++; continue }
        const blob = await call('GET', `${base}/git/blobs/${item.sha}`)
        const text = unb64(blob.content)
        if (text.includes('\u0000') || text.includes('\uFFFD')) { skipped++; continue } // binary
        files[item.path] = text
      }
      return { files, branch, skipped }
    },
    /** Commits `files` as the whole tree of `branch` (created from the default branch when missing). */
    async push(repo, branch, files, message) {
      const base = repoPath(repo)
      let parent
      try {
        parent = (await call('GET', `${base}/git/ref/heads/${encodeURIComponent(branch)}`)).object.sha
      } catch (e) {
        if (e.status !== 404) throw e
        const def = (await call('GET', base)).default_branch
        parent = (await call('GET', `${base}/git/ref/heads/${encodeURIComponent(def)}`)).object.sha
        await call('POST', `${base}/git/refs`, { ref: 'refs/heads/' + branch, sha: parent })
      }
      const entries = []
      for (const [path, text] of Object.entries(files)) {
        const blob = await call('POST', `${base}/git/blobs`, { content: b64(text), encoding: 'base64' })
        entries.push({ path, mode: '100644', type: 'blob', sha: blob.sha })
      }
      const tree = await call('POST', `${base}/git/trees`, { tree: entries })
      const commit = await call('POST', `${base}/git/commits`, { message, tree: tree.sha, parents: [parent] })
      await call('PATCH', `${base}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha })
      return commit
    },
    async pullRequest(repo, head, title, body) {
      const base = repoPath(repo)
      const def = (await call('GET', base)).default_branch
      return call('POST', `${base}/pulls`, { title, head, base: def, body })
    }
  }
}
