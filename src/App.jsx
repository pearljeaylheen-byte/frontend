import { useEffect, useRef, useState } from 'react'

// Backend address. Empty means same server (http://127.0.0.1:8000).
// On Vercel, set VITE_API_URL to http://127.0.0.1:8000
const API = import.meta.env.VITE_API_URL || ''

async function getJSON(url) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`server error ${r.status}`)
  return r.json()
}

export default function App() {
  const [query, setQuery] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [songs, setSongs] = useState([])
  const [total, setTotal] = useState(0)
  const [current, setCurrent] = useState(null)
  const [lyrics, setLyrics] = useState({ synced: false, lines: [] })
  const [activeLine, setActiveLine] = useState(-1)
  const [links, setLinks] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [log, setLog] = useState([])
  const [error, setError] = useState('')

  const videoRef = useRef(null)
  const lineRefs = useRef([])
  const searchRef = useRef(null)

  // Song list (works offline against the local server)
  useEffect(() => {
    const t = setTimeout(() => {
      getJSON(`${API}/api/songs?q=${encodeURIComponent(query)}`)
        .then(d => { setSongs(d.songs); setTotal(d.total); setError('') })
        .catch(e => setError(`Can't reach the karaoke server (${e.message}). Start start.bat first.`))
    }, 150)
    return () => clearTimeout(t)
  }, [query, refresh])

  // Lyrics for the chosen song
  useEffect(() => {
    if (!current) return
    setActiveLine(-1)
    lineRefs.current = []
    getJSON(`${API}/api/songs/${current.id}/lyrics`)
      .then(setLyrics)
      .catch(() => setLyrics({ synced: false, lines: [] }))
  }, [current])

  useEffect(() => {
    if (activeLine >= 0) {
      lineRefs.current[activeLine]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [activeLine])

  useEffect(() => {
    const onKey = e => {
      if (e.key === '/' && document.activeElement !== searchRef.current && document.activeElement.tagName !== 'TEXTAREA') {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function parseLinks(text) {
    // One link per line (or separated by spaces); duplicates removed
    return [...new Set(text.split(/\s+/).map(s => s.trim()).filter(Boolean))]
  }

  function onTimeUpdate() {
    if (!lyrics.synced || !videoRef.current) return
    const t = videoRef.current.currentTime
    let k = -1
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (lyrics.lines[i].t <= t) k = i
      else break
    }
    if (k !== activeLine) setActiveLine(k)
  }

  function onEnded() {
    const i = songs.findIndex(s => s.id === current?.id)
    if (i >= 0 && i + 1 < songs.length) setCurrent(songs[i + 1])
  }

  // Downloads links one by one, so the server is not overloaded
  async function downloadAll(e) {
    e.preventDefault()
    const urls = parseLinks(links)
    if (!urls.length) return

    setBusy(true)
    setLog([])
    const failed = []
    let saved = 0

    for (let i = 0; i < urls.length; i++) {
      const url = urls[i]
      setProgress(`${i + 1} of ${urls.length}`)
      try {
        const r = await fetch(`${API}/api/download`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
        })
        const data = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(data.detail || `failed (${r.status})`)
        setLog(l => [...l, {
          kind: data.already ? 'warn' : 'ok',
          text: data.already ? `Already saved: ${data.file}` : `Saved: ${data.file}`,
        }])
        saved++
        setRefresh(n => n + 1)
      } catch (err) {
        failed.push(url)
        setLog(l => [...l, { kind: 'bad', text: `Failed: ${url}. ${err.message}` }])
      }
    }

    // Keep only the failed links in the box so you can try again
    setLinks(failed.join('\n'))
    setProgress('')
    setBusy(false)
    setLog(l => [...l, { kind: 'info', text: `Finished: ${saved} saved, ${failed.length} failed.` }])
  }

  const linkCount = parseLinks(links).length

  return (
    <div className="app">
      <header>
        <h1>🎤 Offline Karaoke</h1>
      </header>

      <div className="download-bar">
        <form onSubmit={downloadAll}>
          <textarea
            className="link-input"
            placeholder={'Paste YouTube links here, one per line:\nhttps://youtu.be/...\nhttps://youtu.be/...'}
            value={links}
            onChange={e => setLinks(e.target.value)}
            disabled={busy}
            rows={3}
          />
          <button type="submit" disabled={busy || linkCount === 0}>
            {busy ? `Downloading ${progress}…` : `Download ${linkCount || ''} ${linkCount === 1 ? 'link' : 'links'}`}
          </button>
        </form>
        {log.length > 0 && (
          <ul className="log">
            {log.map((l, i) => (
              <li key={i} className={l.kind}>{l.text}</li>
            ))}
          </ul>
        )}
      </div>

      <main>
        <aside>
          <input
            ref={searchRef}
            className="search"
            placeholder="Search your songs (press /)"
            value={query}
            onChange={e => setQuery(e.target.value)}
            autoComplete="off"
          />
          <div className="status">{songs.length} of {total} songs</div>
          {error && <div className="error">{error}</div>}
          {!error && total === 0 && (
            <div className="empty">No songs yet. Paste YouTube links above and press Download.</div>
          )}
          <ul className="results">
            {songs.map(s => (
              <li
                key={s.id}
                className={'item' + (current?.id === s.id ? ' active' : '')}
                onClick={() => setCurrent(s)}
              >
                <div className="t">{s.title}</div>
                <div className="s">
                  {s.artist || 'Unknown artist'}
                  {!s.has_lyrics && ' · no lyrics'}
                </div>
                {s.matched_in_lyrics && <div className="m">matched in lyrics</div>}
              </li>
            ))}
          </ul>
        </aside>

        <section>
          <div className="now">
            {current ? (current.artist ? `${current.artist} — ${current.title}` : current.title) : 'Nothing playing'}
          </div>

          {current ? (
            <video
              ref={videoRef}
              key={current.id}
              className="player"
              src={`${API}/api/songs/${current.id}/video`}
              controls
              autoPlay
              onTimeUpdate={onTimeUpdate}
              onSeeked={onTimeUpdate}
              onEnded={onEnded}
            />
          ) : (
            <div className="placeholder">Click a song on the left to play it</div>
          )}

          <div className="lyrics">
            {current && !current.has_lyrics && (
              <div className="empty">No lyrics for this song.</div>
            )}
            {current && lyrics.lines.map((l, i) => (
              <div
                key={i}
                ref={el => (lineRefs.current[i] = el)}
                className={
                  'line' +
                  (lyrics.synced ? (i === activeLine ? ' on' : i < activeLine ? ' past' : '') : '')
                }
                onClick={() => {
                  if (lyrics.synced && l.t != null && videoRef.current) videoRef.current.currentTime = l.t
                }}
              >
                {l.text || '♪'}
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  )
}