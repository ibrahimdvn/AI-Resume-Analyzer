import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { FaGithub, FaInstagram, FaLinkedin } from 'react-icons/fa'
import {
  ArrowLeft, ArrowRight, BarChart3, BriefcaseBusiness, Check, ChevronRight,
  CircleUserRound, Clock3, FileText, LayoutDashboard, LogOut,
  Download, Menu, Moon, Search, Sparkles, Sun, Trash2, UploadCloud, X,
} from 'lucide-react'
import { getJobListings, rankJobListings, summarizeMatches } from './jobListings'
import { cropGeometry } from './avatarCrop'
import { historyKey, readUserHistory } from './historyStorage'

const API_BASE = import.meta.env.DEV && window.location.protocol === 'http:' &&
  ['localhost', '127.0.0.1'].includes(window.location.hostname)
  ? `http://${window.location.hostname}:8000/api`
  : '/api'
const ROUTE_KEY = 'resume-current-page'
const PAGES = ['landing', 'dashboard', 'analysis', 'job', 'history', 'account']

function readRoute() {
  try {
    const route = JSON.parse(sessionStorage.getItem(ROUTE_KEY) || 'null')
    return route && PAGES.includes(route.page) ? route : { page: 'landing' }
  } catch (err) {
    console.error('Sayfa bilgisi okunamadı:', err)
    return { page: 'landing' }
  }
}

function App() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
  const [initialRoute] = useState(readRoute)
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('resume-user') || 'null') } catch { return null }
  })
  const [page, setPage] = useState(() => user ? initialRoute.page : 'landing')
  const [authOpen, setAuthOpen] = useState(false)
  const [authMode, setAuthMode] = useState('login')
  const [sessionMessage, setSessionMessage] = useState('')
  const [initialHistory] = useState(() => {
    try { return { records: readUserHistory(localStorage, user?.id), error: '' } }
    catch (err) {
      console.error('Analiz geçmişi okunamadı:', err)
      return { records: [], error: 'Analiz geçmişi okunamadı. Mevcut kayıtlar değiştirilmedi.' }
    }
  })
  const [history, setHistory] = useState(initialHistory.records)
  const historyRef = useRef(history)
  const historyWritable = useRef(!initialHistory.error)
  const currentUserId = useRef(user?.id ?? null)
  const accountEpoch = useRef(0)
  const [historyError, setHistoryError] = useState(initialHistory.error)
  const [resumeText, setResumeText] = useState('')
  const [analysis, setAnalysis] = useState(() => {
    const record = initialRoute.page === 'analysis' && history.find((item) => item.id === initialRoute.analysisId)
    return record ? { ...record.result, _analysisId: record.id } : null
  })
  const [adaptation, setAdaptation] = useState(null)
  const [error, setError] = useState('')
  const [processing, setProcessing] = useState(false)
  const [processingStartedAt, setProcessingStartedAt] = useState(null)
  const [processingFileName, setProcessingFileName] = useState('')
  const [activeTab, setActiveTab] = useState('summary')
  const [savedJobMatch, setSavedJobMatch] = useState(null)
  const [restoreJobId, setRestoreJobId] = useState(() => user && initialRoute.page === 'job' ? initialRoute.jobId : null)
  const [restoreJobError, setRestoreJobError] = useState('')
  const jobRouteRef = useRef(restoreJobId)
  const [mobileNav, setMobileNav] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [sessionChecking, setSessionChecking] = useState(Boolean(user))
  const [sessionCheckFailed, setSessionCheckFailed] = useState(false)
  const fileRef = useRef(null)
  const sessionCheck = useRef(null)

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    const applyTheme = () => {
      flushSync(() => {
        document.documentElement.dataset.theme = next
        setTheme(next)
      })
    }

    if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.startViewTransition(applyTheme)
    } else {
      applyTheme()
    }

    try {
      localStorage.setItem('resume-theme', next)
    } catch (err) {
      console.error('Tema tercihi kaydedilemedi:', err)
      setSessionMessage('Tema tercihi kaydedilemedi; yenilemeden sonra varsayılan tema kullanılabilir.')
    }
  }

  const clearAccountMemory = () => {
    accountEpoch.current += 1
    currentUserId.current = null
    historyRef.current = []
    historyWritable.current = true
    setHistory([])
    setHistoryError('')
    setAnalysis(null)
    setResumeText('')
    setAdaptation(null)
    setSavedJobMatch(null)
    setRestoreJobId(null)
    setRestoreJobError('')
    setProcessing(false)
    setProcessingStartedAt(null)
    jobRouteRef.current = null
    setMobileNav(false)
  }

  const activateUser = (nextUser) => {
    if (currentUserId.current !== nextUser.id) {
      clearAccountMemory()
      currentUserId.current = nextUser.id
      try {
        const records = readUserHistory(localStorage, nextUser.id)
        historyRef.current = records
        setHistory(records)
      } catch (err) {
        console.error('Analiz geçmişi okunamadı:', err)
        historyWritable.current = false
        setHistoryError('Analiz geçmişi okunamadı. Mevcut kayıtlar değiştirilmedi.')
      }
    }
    setUser(nextUser)
  }

  const saveRoute = (route) => {
    try {
      sessionStorage.setItem(ROUTE_KEY, JSON.stringify(route))
    } catch (err) {
      console.error('Sayfa bilgisi kaydedilemedi:', err)
      setSessionMessage('Sayfa konumu kaydedilemedi; yenilemede yeniden açmanız gerekebilir.')
    }
  }

  useEffect(() => {
    saveRoute({
      page,
      analysisId: page === 'analysis' ? analysis?._analysisId || null : null,
      jobId: page === 'job' ? savedJobMatch?.id || jobRouteRef.current : null,
    })
  }, [page, analysis?._analysisId, savedJobMatch])

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    sessionCheck.current = controller
    fetch(`${API_BASE}/auth/me`, { credentials: 'include', signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) {
          clearAccountMemory()
          setUser(null)
          localStorage.removeItem('resume-user')
          setPage('landing')
          setAuthMode('login')
          setSessionMessage('Oturumunuz sona erdi. Lütfen tekrar giriş yapın.')
          setAuthOpen(true)
        } else if (!response.ok) {
          throw new Error('Oturum doğrulanamadı. Sunucuyu kontrol edin.')
        } else {
          const payload = await response.json()
          if (currentUserId.current !== payload.user.id) setPage('dashboard')
          activateUser(payload.user)
          localStorage.setItem('resume-user', JSON.stringify(payload.user))
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          console.error('Oturum doğrulanamadı:', err)
          setSessionMessage('Oturum doğrulanamadı. Sunucunun çalıştığını kontrol edin.')
          setSessionCheckFailed(true)
        }
      })
      .finally(() => { if (!controller.signal.aborted) setSessionChecking(false) })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const onStorage = (event) => {
      if (event.storageArea !== localStorage) return
      if (event.key === 'resume-user') {
        let nextId = null
        try { nextId = event.newValue ? JSON.parse(event.newValue)?.id ?? null : null }
        catch (err) { console.error('Diğer sekmedeki oturum okunamadı:', err) }
        if (nextId !== currentUserId.current) {
          sessionCheck.current?.abort()
          clearAccountMemory()
          setUser(null)
          setPage('landing')
          setSessionChecking(false)
          setSessionCheckFailed(false)
          setAuthOpen(false)
          setSessionMessage('Oturum başka bir sekmede değişti. Devam etmek için yeniden giriş yapın.')
        }
      } else if (currentUserId.current && event.key === historyKey(currentUserId.current)) {
        try {
          const records = readUserHistory(localStorage, currentUserId.current)
          historyRef.current = records
          historyWritable.current = true
          setHistory(records)
          setHistoryError('')
          setAnalysis((current) => current && !records.some((item) => item.id === current._analysisId) ? null : current)
        } catch (err) {
          console.error('Analiz geçmişi okunamadı:', err)
          historyWritable.current = false
          setHistoryError('Analiz geçmişi okunamadı. Mevcut kayıtlar değiştirilmedi.')
        }
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => {
    if (page !== 'job' || !restoreJobId) return
    const controller = new AbortController()
    fetch(`${API_BASE}/job-matches`, { credentials: 'include', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Kayıtlı iş eşleştirmesi yüklenemedi.')
        const payload = await response.json()
        if (!Array.isArray(payload.matches)) throw new Error('İş eşleştirmeleri için geçersiz yanıt alındı.')
        const record = payload.matches.find((item) => item.id === restoreJobId)
        if (!record) throw new Error('Kayıtlı iş eşleştirmesi bulunamadı.')
        if (!controller.signal.aborted) {
          setSavedJobMatch(record)
          setRestoreJobId(null)
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          console.error('İş eşleştirmesi yüklenemedi:', err)
          setRestoreJobError(err.message || 'Kayıtlı iş eşleştirmesi yüklenemedi.')
        }
      })
    return () => controller.abort()
  }, [page, restoreJobId])

  const navigate = (next) => {
    if (next !== 'landing' && !user) {
      setAuthMode('login')
      setAuthOpen(true)
      return
    }
    if (next === 'job') {
      setSavedJobMatch(null)
      setRestoreJobId(null)
      setRestoreJobError('')
      jobRouteRef.current = null
    }
    setPage(next)
    setMobileNav(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const updateHistory = (update) => {
    if (!user || currentUserId.current !== user.id) throw new Error('Oturum değişti. İşlem kaydedilmedi.')
    if (!historyWritable.current) throw new Error('Analiz geçmişi okunamadığı için değiştirilemiyor.')
    const updated = update(historyRef.current)
    localStorage.setItem(historyKey(user.id), JSON.stringify(updated))
    historyRef.current = updated
    setHistory(updated)
  }

  const loadModelEvidence = async (text, analysisId, epoch) => {
    let update
    try {
      const response = await fetch(`${API_BASE}/model-evidence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.slice(0, 2200) }),
      })
      if (!response.ok) throw new Error('AI alıntıları alınamadı.')
      const payload = await response.json()
      update = { summaryEvidence: payload.summaryEvidence, summaryNotice: payload.summaryNotice, summaryPending: false }
    } catch (err) {
      console.error('AI alıntıları alınamadı:', err)
      update = { summaryEvidence: [], summaryNotice: 'AI alıntıları alınamadı; CV metninden oluşturulan değerlendirme gösteriliyor.', summaryPending: false }
    }
    if (accountEpoch.current !== epoch) return
    setAnalysis((current) => current?._analysisId === analysisId ? { ...current, ...update } : current)
    try {
      updateHistory((current) => current.map((item) => item.id === analysisId
        ? { ...item, result: { ...item.result, ...update } }
        : item))
    } catch (err) {
      console.error('Analiz geçmişi güncellenemedi:', err)
      setHistoryError('Analiz geçmişi güncellenemedi. Tarayıcı depolama izinlerini kontrol edin.')
    }
  }

  const handleFile = async (file) => {
    if (!file) return
    const epoch = accountEpoch.current
    setError('')
    setProcessingFileName(file.name)
    setProcessingStartedAt(Date.now())
    setProcessing(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const response = await fetch(`${API_BASE}/analyze`, { method: 'POST', body: form })
      const responseText = await response.text()
      let payload
      try {
        payload = JSON.parse(responseText)
      } catch {
        throw new Error('Backend geçerli bir JSON yanıtı vermedi.')
      }
      if (!response.ok) throw new Error(payload.detail || 'Dosya analiz edilirken bir hata oluştu.')
      if (accountEpoch.current !== epoch) return

      const result = { ...payload.analysis, _analysisId: crypto.randomUUID() }
      const record = {
        id: result._analysisId,
        name: result.profile.name,
        date: new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date()),
        score: result.ats.total,
        result: {
          ...result,
          summaryPending: false,
          summaryNotice: 'AI alıntıları henüz tamamlanmadı; CV metninden oluşturulan değerlendirme gösteriliyor.',
        },
      }
      updateHistory((current) => [record, ...current])
      setAnalysis(result)
      setResumeText(payload.text)
      setAdaptation(payload.adaptation)
      setActiveTab('summary')
      navigate('analysis')
      void loadModelEvidence(payload.text, record.id, epoch)
    } catch (err) {
      if (accountEpoch.current === epoch) setError(err.message || 'Dosya işlenirken beklenmeyen bir hata oluştu.')
    } finally {
      if (accountEpoch.current === epoch) {
        setProcessing(false)
        setProcessingStartedAt(null)
      }
    }
  }

  const openHistory = (record) => {
    setAnalysis({ ...record.result, _analysisId: record.id })
    setResumeText('')
    setAdaptation(null)
    setActiveTab('summary')
    navigate('analysis')
  }

  const openJobHistory = (record) => {
    jobRouteRef.current = record.id
    setRestoreJobId(null)
    setRestoreJobError('')
    setSavedJobMatch(record)
    setPage('job')
    setMobileNav(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const startNewAnalysis = () => {
    setAnalysis(null)
    setResumeText('')
    setAdaptation(null)
    setError('')
    navigate('analysis')
  }

  const deleteHistory = (id) => {
    try {
      updateHistory((current) => current.filter((item) => item.id !== id))
      setHistoryError('')
      if (analysis?._analysisId === id) {
        setAnalysis(null)
        setResumeText('')
        setAdaptation(null)
      }
      return true
    } catch (err) {
      console.error('Analiz geçmişi silinemedi:', err)
      setHistoryError('Kayıt silinemedi. Tarayıcı depolama izinlerini kontrol edin.')
      return false
    }
  }

  const updateUser = (nextUser) => {
    setUser(nextUser)
    try {
      localStorage.setItem('resume-user', JSON.stringify(nextUser))
    } catch (err) {
      console.error('Yerel profil bilgisi güncellenemedi:', err)
      setSessionMessage('Profil güncellendi ancak tarayıcıdaki profil bilgisi kaydedilemedi.')
    }
  }

  const finishAccountDeletion = () => {
    sessionCheck.current?.abort()
    const deletedUserId = currentUserId.current
    clearAccountMemory()
    const failures = []
    try {
      localStorage.removeItem('resume-user')
    } catch (err) {
      console.error('Yerel profil verisi temizlenemedi:', err)
      failures.push('profil bilgisi')
    }
    try {
      localStorage.removeItem(historyKey(deletedUserId))
    } catch (err) {
      console.error('Yerel analiz geçmişi temizlenemedi:', err)
      failures.push('CV analizleri')
    }
    setUser(null)
    setSessionMessage(failures.length ? `Hesap silindi, ancak bu tarayıcıdaki ${failures.join(' ve ')} temizlenemedi.` : '')
    setPage('landing')
  }

  const logout = async () => {
    setLoggingOut(true)
    setSessionMessage('')
    try {
      await accountRequest('/auth/logout', { method: 'POST' })
      sessionCheck.current?.abort()
      clearAccountMemory()
      let message = ''
      try {
        localStorage.removeItem('resume-user')
      } catch (err) {
        console.error('Yerel profil verisi temizlenemedi:', err)
        message = 'Çıkış yapıldı, ancak tarayıcıdaki profil bilgisi temizlenemedi.'
      }
      setUser(null)
      setPage('landing')
      setSessionMessage(message)
    } catch (err) {
      console.error('Çıkış yapılamadı:', err)
      setSessionMessage(err.message || 'Çıkış yapılamadı. Lütfen tekrar deneyin.')
    } finally {
      setLoggingOut(false)
    }
  }

  if (sessionChecking || sessionCheckFailed) {
    return <main className="page">{sessionCheckFailed ? <><p className="error-banner" role="alert">{sessionMessage}</p><button className="button light" onClick={() => window.location.reload()}>Tekrar dene</button></> : <p role="status">Oturum doğrulanıyor…</p>}</main>
  }

  return (
    <div className="app-shell">
      {page !== 'landing' && (
        <Sidebar
          page={page}
          navigate={navigate}
          mobileNav={mobileNav}
          close={() => setMobileNav(false)}
          user={user}
          onNewAnalysis={startNewAnalysis}
          onLogout={logout}
          loggingOut={loggingOut}
        />
      )}
      <main className={page === 'landing' ? 'landing-main' : 'main-content'}>
        {sessionMessage && !authOpen && <div className="error-banner" role="alert">{sessionMessage}</div>}
        {page !== 'landing' && (
          <header className="topbar">
            <button className="icon-button menu-button" onClick={() => setMobileNav(true)} aria-label="Menüyü aç"><Menu size={20}/></button>
            <div className="topbar-title">
              {page === 'dashboard' && 'Kontrol Paneli'}
              {page === 'analysis' && 'CV Analizi'}
              {page === 'job' && 'İş İlanı Eşleştirme'}
              {page === 'history' && 'Analiz Geçmişi'}
              {page === 'account' && 'Hesap Ayarları'}
            </div>
            <div className="topbar-actions">
              <button className="theme-toggle" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'} title={theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'}>
                <span className="theme-icon theme-moon" aria-hidden="true"><Moon size={18}/></span>
                <span className="theme-icon theme-sun" aria-hidden="true"><Sun size={18}/></span>
              </button>
              <button className="avatar" onClick={() => navigate('account')} aria-label="Hesap ayarları"><AvatarContent user={user}/></button>
            </div>
          </header>
        )}

        {page === 'landing' && (
          <Landing navigate={navigate} openAuth={(mode) => { setAuthMode(mode); setAuthOpen(true) }} user={user} />
        )}
        {page === 'dashboard' && (
          <Dashboard history={history} navigate={navigate} openHistory={openHistory}/>
        )}
        {page === 'analysis' && (
          <AnalysisView
            resumeText={resumeText}
            setResumeText={setResumeText}
            analysis={analysis}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            fileRef={fileRef}
            handleFile={handleFile}
            processing={processing}
            processingStartedAt={processingStartedAt}
            processingFileName={processingFileName}
            error={error}
            navigate={navigate}
            onNewAnalysis={startNewAnalysis}
            adaptation={adaptation}
          />
        )}
        {page === 'job' && (
          restoreJobId ? (
            <div className="page">
              {restoreJobError ? <><p className="error-banner" role="alert">{restoreJobError}</p><button className="button light" onClick={() => navigate('job')}>Yeni eşleştirme</button></> : <p role="status">İş eşleştirmesi yükleniyor…</p>}
            </div>
          ) : <JobView key={savedJobMatch?.id || 'new'} savedJobMatch={savedJobMatch} onFileStart={() => {
            jobRouteRef.current = null
            saveRoute({ page: 'job' })
          }} onSaved={(id) => {
            jobRouteRef.current = id
            saveRoute({ page: 'job', jobId: id })
          }}/>
        )}
        {page === 'history' && (
          <HistoryView history={history} openHistory={openHistory} openJobHistory={openJobHistory} navigate={navigate} deleteHistory={deleteHistory} historyError={historyError}/>
        )}
        {page === 'account' && <AccountSettings user={user} onUserChange={updateUser} onDelete={finishAccountDeletion}/>}
      </main>
      {authOpen && (
        <AuthModal
          mode={authMode}
          setMode={setAuthMode}
          sessionMessage={sessionMessage}
          close={() => setAuthOpen(false)}
          onAuth={(nextUser) => {
            sessionCheck.current?.abort()
            activateUser(nextUser)
            localStorage.setItem('resume-user', JSON.stringify(nextUser))
            setSessionMessage('')
            setAuthOpen(false)
            setPage('dashboard')
          }}
        />
      )}
    </div>
  )
}

function Sidebar({ page, navigate, mobileNav, close, user, onNewAnalysis, onLogout, loggingOut }) {
  const items = [
    ['dashboard', LayoutDashboard, 'Kontrol Paneli'],
    ['analysis', FileText, 'Yeni Analiz'],
    ['job', BriefcaseBusiness, 'İş Eşleştirme'],
    ['history', Clock3, 'Geçmiş'],
  ]
  return (
    <>
      {mobileNav && <button className="nav-backdrop" onClick={close} aria-label="Menüyü kapat"/>}
      <aside className={`sidebar ${mobileNav ? 'open' : ''}`}>
        <button className="brand" onClick={() => navigate('landing')}>
          <BrandMark />
          <span>AI Resume Analyzer</span>
        </button>
        <nav className="side-nav">
          {items.map(([key, Icon, label]) => (
            <button key={key} className={page === key ? 'active' : ''} onClick={() => key === 'analysis' ? onNewAnalysis() : navigate(key)}>
              <Icon size={18}/>
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <button className="sidebar-logout" onClick={onLogout} disabled={loggingOut}><LogOut size={17}/> {loggingOut ? 'Çıkış yapılıyor…' : 'Çıkış yap'}</button>
        <button className="sidebar-profile" onClick={() => navigate('account')} aria-label="Hesap ayarlarını aç">
          <span className="profile-avatar"><AvatarContent user={user}/></span>
          <span className="profile-details">
            <strong title={user?.name}>{user?.name || 'Kullanıcı'}</strong>
            <small title={user?.email}>{user?.email || 'Hesap'}</small>
          </span>
        </button>
      </aside>
    </>
  )
}

function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 185 220" aria-hidden="true" focusable="false">
      <path d="M25 8h100l43 43v141a18 18 0 0 1-18 18H25a18 18 0 0 1-18-18V26A18 18 0 0 1 25 8Z" fill="none" stroke="currentColor" strokeWidth="8" strokeLinejoin="round" />
      <path d="M125 8v33a10 10 0 0 0 10 10h33M40 61h49M40 97h60M40 133h17c23 0 45-12 62-29M116 132h22M40 169h60" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="130" cy="96" r="13" fill="#c6ef24" />
    </svg>
  )
}

function Landing({ navigate, openAuth, user }) {
  return (
    <>
      <header className="landing-nav">
        <button className="brand" onClick={() => navigate('landing')}><BrandMark /><span>AI Resume Analyzer</span></button>
        <nav>
          <button onClick={() => document.getElementById('how').scrollIntoView({ behavior: 'smooth' })}>Nasıl çalışır</button>
          <button onClick={() => navigate('job')}>İş eşleştirme</button>
        </nav>
        {user ? (
          <button className="button dark" onClick={() => navigate('dashboard')}>Panele git <ArrowRight size={16}/></button>
        ) : (
          <div className="landing-auth">
            <button className="button light" onClick={() => openAuth('login')}>Giriş</button>
            <button className="button dark" onClick={() => openAuth('register')}>Kayıt ol</button>
          </div>
        )}
      </header>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">CV analiz & kariyer platformu</p>
          <h1>CV’nizi daha güçlü anlatın.</h1>
          <p className="hero-lead">Bölümlerini inceleyin, ATS uyumunu görün ve hedeflediğiniz ilana göre somut aksiyonlar alın.</p>
          <div className="hero-actions">
            <button className="button dark" onClick={() => navigate('analysis')}><UploadCloud size={18}/> CV yükle</button>
            <button className="button light" onClick={() => navigate('job')}>İlan eşleştir <ArrowRight size={16}/></button>
          </div>
          <div className="trust-row"><span><Check size={14}/> PDF ve DOCX</span></div>
        </div>
        <div className="hero-report">
          <div className="report-header">
            <div><small>Analiz raporu</small><strong>Yüklediğiniz CV</strong></div>
            <span className="status-dot">Dinamik analiz</span>
          </div>
          <div className="score-row">
            <div className="score-ring"><span>—</span><small>/100</small></div>
            <div><small>ATS uyumu</small><strong>Güçlü temel</strong></div>
          </div>
          <div className="mini-criteria">
            {[
              ['Bölüm yapısı', 0],
              ['Okunabilirlik', 0],
              ['Somut kanıt', 0],
              ['İletişim', 0],
            ].map(([label, value]) => (
              <div className="criterion" key={label}><div><span>{label}</span><strong>{value}</strong></div><span className="bar"><i style={{ width: `${value}%` }}/></span></div>
            ))}
          </div>
        </div>
      </section>
      <section className="proof-strip" id="how">
        <div><strong>01</strong><span>CV’yi yükleyin</span></div>
        <div><strong>02</strong><span>Yapıyı ve içeriği analiz edin</span></div>
        <div><strong>03</strong><span>İlana göre aksiyon alın</span></div>
      </section>
      <section className="feature-section">
        <p className="eyebrow">Analiz kapsamı</p>
        <h2>CV analizi ve iş eşleştirme.</h2>
        <div className="feature-grid">
          {[
            ['ATS & özet', 'Yapı, kelime dili ve okunabilirlik için kriter kırılımı.', '01'],
            ['İçerik', 'Güçlü yönler, eksikler ve kaynak kanıtları.', '02'],
            ['İş eşleşmesi', 'CV’nizdeki becerilere göre ilanları keşfedin.', '03'],
            ['Kariyer yolu', 'Beceri, proje ve öğrenme aksiyonları için yol haritası.', '04'],
          ].map(([title, copy, num]) => (
            <article key={title}><small>{num}</small><h3>{title}</h3><p>{copy}</p></article>
          ))}
        </div>
      </section>
      <footer className="landing-footer">
        <p>© {new Date().getFullYear()} AI Resume Analyzer. Tüm hakları saklıdır.</p>
        <nav className="footer-social" aria-label="Sosyal medya bağlantıları">
          <a href="https://www.linkedin.com/in/ibrahim-can-duven/" target="_blank" rel="noopener noreferrer" aria-label="LinkedIn"><FaLinkedin size={18} aria-hidden="true"/></a>
          <a href="https://www.instagram.com/ibrahimdven/" target="_blank" rel="noopener noreferrer" aria-label="Instagram"><FaInstagram size={18} aria-hidden="true"/></a>
          <a href="https://github.com/ibrahimdvn" target="_blank" rel="noopener noreferrer" aria-label="GitHub"><FaGithub size={18} aria-hidden="true"/></a>
        </nav>
      </footer>
    </>
  )
}

function Dashboard({ history, navigate, openHistory }) {
  const latest = history[0]
  return (
    <div className="page">
      <div className="page-heading">
        <div><p className="eyebrow">Genel bakış</p><h1>Kontrol paneli</h1></div>
        <button className="button dark" onClick={() => navigate('analysis')}><UploadCloud size={17}/> Yeni analiz</button>
      </div>
      <div className="metrics-grid">
        <Metric label="Toplam analiz" value={String(history.length)} note="Kaydedilen rapor" />
        <Metric label="En yüksek ATS" value={history.length ? `${Math.max(...history.map((item) => item.score))}` : '—'} note="100 üzerinden" />
        <Metric label="Son analiz" value={latest ? latest.date : 'Henüz yok'} note={latest?.name || 'Başlamak için CV yükleyin'} />
      </div>
      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-head"><div><p className="eyebrow">Son raporlar</p><h2>Analiz geçmişi</h2></div><button className="text-button" onClick={() => navigate('history')}>Tümünü gör <ChevronRight size={15}/></button></div>
          {history.length ? (
            <div className="report-list">
              {history.slice(0, 4).map((item) => (
                <button key={item.id} className="report-row" onClick={() => openHistory(item)}>
                  <span className="file-icon"><FileText size={18}/></span>
                  <span className="report-name"><strong>{item.name}</strong><small>{item.date} · CV analizi</small></span>
                  <span className="score-badge">{item.score}</span>
                  <ChevronRight size={16}/>
                </button>
              ))}
            </div>
          ) : (
            <div className="empty-state"><FileText size={28}/><h3>Henüz rapor yok</h3><p>İlk CV dosyanızı yükleyerek dinamik analizi başlatın.</p><button className="button light" onClick={() => navigate('analysis')}>CV yükle</button></div>
          )}
        </section>
        <section className="panel action-panel">
          <p className="eyebrow">Sonraki adım</p>
          <h2>İş ilanına göre güçlendirin</h2>
          <p>CV’nizi hedeflediğiniz pozisyonla karşılaştırın ve öncelikli eksikleri görün.</p>
          <button className="button dark" onClick={() => navigate('job')}>İlanları keşfet <ArrowRight size={16}/></button>
        </section>
      </div>
    </div>
  )
}

function Metric({ label, value, note }) {
  return <article className="metric"><p>{label}</p><strong>{value}</strong><small>{note}</small></article>
}

function AnalysisView(props) {
  const { analysis, activeTab, setActiveTab, fileRef, handleFile, processing, processingStartedAt, processingFileName, error, navigate, onNewAnalysis, adaptation, resumeText } = props

  if (!analysis || processing) {
    return (
      <div className="page analysis-start">
        <div className="page-heading"><div><p className="eyebrow">Yeni değerlendirme</p><h1>CV’nizi analiz edin</h1></div></div>
        {error && <div className="error-banner">{error}</div>}
        <div className="upload-grid single">
          {processing ? (
            <AnalysisProgress startedAt={processingStartedAt} fileName={processingFileName} />
          ) : (
            <>
              <button className="dropzone" onClick={() => fileRef.current?.click()}>
                <span className="upload-icon"><UploadCloud size={28}/></span>
                <strong>CV dosyasını yükleyin</strong>
                <small>PDF veya DOCX · en fazla 10 MB</small>
              </button>
              <input ref={fileRef} type="file" accept=".pdf,.docx" hidden onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                handleFile(file)
              }}/>
            </>
          )}
        </div>
      </div>
    )
  }

  const tabs = [
    ['summary', 'Genel özet'],
    ['content', 'İçerik & yeniden yazım'],
    ['roadmap', 'Kariyer yolu'],
  ]

  return (
    <div className="page report-page">
      <div className="report-title-row">
        <div><p className="eyebrow">CV analizi / Rapor</p><h1>{analysis.profile.name || 'CV Analiz Raporu'}</h1></div>
        <div className="report-tools">
          <button className="button light" onClick={onNewAnalysis}>Yeni analiz</button>
          <button className="button dark" onClick={() => navigate('job')}>İlana göre eşleştir <ArrowRight size={16}/></button>
        </div>
      </div>
      <div className="tab-bar">
        {tabs.map(([key, label], index) => (
          <button key={key} className={activeTab === key ? 'active' : ''} onClick={() => setActiveTab(key)}>
            <small>0{index + 1}</small>{label}
          </button>
        ))}
      </div>

      {activeTab === 'summary' && <SummaryModule analysis={analysis}/>}
      {activeTab === 'content' && <ContentModule analysis={analysis} adaptation={adaptation} resumeText={resumeText} onNewAnalysis={onNewAnalysis}/>}
      {activeTab === 'roadmap' && <RoadmapModule analysis={analysis}/>}
    </div>
  )
}

function AnalysisProgress({ startedAt, fileName }) {
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    const update = () => setSeconds(Math.floor((Date.now() - startedAt) / 1000))
    update()
    const interval = window.setInterval(update, 1000)
    return () => window.clearInterval(interval)
  }, [startedAt])

  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

  return (
    <div className="analysis-progress" role="status" aria-live="polite">
      <span className="progress-spinner" aria-hidden="true" />
      <strong>CV’niz analiz ediliyor</strong>
      <span className="progress-filename" title={fileName}>{fileName}</span>
      <span className="progress-track" aria-hidden="true"><span /></span>
      <p>Dosyanız okunuyor ve raporunuz hazırlanıyor. AI alıntıları rapor açıldıktan sonra hazırlanır.</p>
      <small aria-hidden="true">Geçen süre: {elapsed}</small>
    </div>
  )
}

function SummaryModule({ analysis }) {
  const { ats } = analysis
  const isCurrentSummary = analysis.summaryVersion === 2
  return (
    <div className="module-grid">
      <section className="module-main">
        <p className="eyebrow">Profesyonel profil</p>
        <h2>Genel değerlendirme</h2>
        {isCurrentSummary ? (
          <>
            <p className="summary-copy">{analysis.summary}</p>
            {analysis.summaryPending && <p className="summary-notice" role="status">AI alıntıları arka planda hazırlanıyor; raporunuz hazır.</p>}
            {analysis.summaryNotice && <p className="summary-notice" role="status">{analysis.summaryNotice}</p>}
            {analysis.summaryEvidence?.length > 0 && (
              <div className="summary-evidence">
                <h3>CV’den doğrulanmış alıntılar</h3>
                {analysis.summaryEvidence.map((quote, index) => <blockquote key={index}>“{quote}”</blockquote>)}
              </div>
            )}
          </>
        ) : (
          <p className="summary-notice">Bu eski raporun özeti doğrulanamadığı için gösterilmiyor. Güncel değerlendirme için CV’nizi yeniden yükleyin.</p>
        )}
        <div className="two-col-findings">
          <FindingList title="Güçlü yönler" items={analysis.strengths} type="strength" showSources={isCurrentSummary}/>
          <FindingList title="Geliştirilmesi gerekenler" items={analysis.weaknesses} type="weakness" showSources={isCurrentSummary}/>
        </div>
      </section>
      <aside className="ats-panel">
        <p className="eyebrow">ATS uyumluluğu</p>
        <div className="large-score"><strong>{ats.total}</strong><span>/100</span></div>
        <div className="score-label">{ats.total >= 80 ? 'Güçlü' : ats.total >= 60 ? 'Orta' : 'Geliştirilmeli'}</div>
        <div className="ats-criteria">
          {ats.criteria.map((item) => (
            <div className="criterion" key={item.key}>
              <div><span>{item.label}</span><strong>{Math.round(item.score)} / {item.weight}</strong></div>
              <span className="bar"><i style={{ width: `${Math.min(100, (item.score / item.weight) * 100)}%` }}/></span>
              <small>{item.detail}</small>
            </div>
          ))}
        </div>
      </aside>
    </div>
  )
}

function FindingList({ title, items, type, showSources }) {
  return (
    <div className="finding-list">
      <h3>{title}</h3>
      {items.length ? items.map((item) => (
        <article className={`finding ${type}`} key={item.title}>
          <span className="finding-mark">{type === 'strength' ? '+' : '—'}</span>
          <div><strong>{item.title}</strong><p>{item.detail}</p>{showSources && item.source && <blockquote>“{item.source}”</blockquote>}</div>
        </article>
      )) : <p className="muted">Bu kategoride belirgin veri bulunmadı.</p>}
    </div>
  )
}

function ContentModule({ analysis, adaptation, resumeText, onNewAnalysis }) {
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState('')

  const downloadResume = async () => {
    setDownloadError('')
    setDownloading(true)
    try {
      const response = await fetch(`${API_BASE}/adapted-resume.docx`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: resumeText }),
      })
      if (!response.ok) {
        const payload = await response.json()
        throw new Error(typeof payload.detail === 'string' ? payload.detail : 'CV indirilemedi.')
      }
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = 'uyarlanmis-cv.docx'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      setDownloadError(err.message || 'CV indirilemedi. Lütfen tekrar deneyin.')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="content-module">
      <div className="section-heading"><div><p className="eyebrow">İçerik & yeniden yazım</p><h2>CV’niz için hazırlanmış taslak</h2></div></div>
      {adaptation && resumeText ? (
        <section className="adapted-resume">
          <div className="adapted-header">
            <div>
              <strong>{adaptation.changes.length ? `${adaptation.changes.length} ifade güncellendi` : 'Otomatik değişiklik yapılmadı'}</strong>
              <p>{adaptation.changes.length ? 'Tespit edilen ifadeler, yeni bilgi eklenmeden doğrudan CV metnine uygulandı.' : 'Güvenle değiştirilebilecek desteklenen bir ifade bulunamadı.'}</p>
            </div>
            <button className="button dark" onClick={downloadResume} disabled={downloading}><Download size={16}/>{downloading ? 'Hazırlanıyor…' : 'CV’yi DOCX indir'}</button>
          </div>
          {downloadError && <p className="error-banner" role="alert">{downloadError}</p>}
          <p className="adaptation-note">Yalnızca desteklenen ifade kalıpları dönüştürülür; indirmeden önce gözden geçirin. DOCX, çıkarılan metinden oluşturulur; özgün düzen, tablo biçimi, görseller ve üst/altbilgiler korunmaz. Kaynak dosyanız değiştirilmez.</p>
          {adaptation.changes.length > 0 && (
            <div className="adaptation-changes">
              <h3>Neler değişti?</h3>
              <ul>{adaptation.changes.map((change, index) => (
                <li key={index}><span className="change-original">{change.original}</span><ArrowRight size={15} aria-hidden="true"/><strong>{change.updated}</strong><small>Satır {change.line}</small></li>
              ))}</ul>
            </div>
          )}
          <details className="adaptation-preview"><summary>Hazırlanan CV metnini görüntüle</summary><pre>{adaptation.text}</pre></details>
        </section>
      ) : (
        <div className="adaptation-unavailable">
          <p>Gizlilik için CV metni geçmişte saklanmaz. Uyarlanmış taslağı hazırlamak için CV’nizi yeniden yükleyin.</p>
          <button className="button light" onClick={onNewAnalysis}>CV’yi yeniden yükle</button>
        </div>
      )}
      <div className="section-table">
        <div className="table-head"><span>Bölüm</span><span>Durum</span><span>Not</span></div>
        {[
          ['Deneyim', analysis.profile.sections.deneyim ? 'Mevcut' : 'Eksik', 'Görev ve sonuç odaklı yazım'],
          ['Eğitim', analysis.profile.sections.egitim ? 'Mevcut' : 'Belirsiz', 'Kurum ve bölüm bilgisi'],
          ['Beceriler', analysis.profile.skills.length ? 'Mevcut' : 'Eksik', `${analysis.profile.skills.length} beceri tespit edildi`],
          ['Projeler', analysis.profile.sections.projeler ? 'Mevcut' : 'Belirsiz', 'Somut çıktı ve teknoloji bilgisi'],
        ].map((row) => (
          <div className="table-row" key={row[0]}><strong>{row[0]}</strong><span className={row[1] === 'Mevcut' ? 'present' : 'missing'}>{row[1]}</span><span>{row[2]}</span></div>
        ))}
      </div>
    </div>
  )
}

function RoadmapModule({ analysis }) {
  const skills = analysis.missingByCategory.technical.slice(0, 4)
  const roadmap = [
    { period: '0–30 gün', title: 'Temel güçlendirme', items: skills.length ? skills : ['ATS anahtar kelimeleri', 'Beceri bölümünü güncelleyin'] },
    { period: '1–3 ay', title: 'Uygulamalı kanıt', items: ['Ölçülebilir bir portfolyo projesi', 'Teknik vaka çalışması', 'Küçük açık kaynak katkısı'] },
    { period: '3–6 ay', title: 'Konumlanma', items: ['Hedef rol için sertifika', 'Simülasyon mülakatı', 'CV ve LinkedIn tutarlılığı'] },
  ]
  return (
    <div className="roadmap">
      <div className="section-heading"><div><p className="eyebrow">Kariyer yol haritası</p><h2>Sonraki 6 ay</h2></div></div>
      <div className="timeline">
        {roadmap.map((phase, index) => (
          <article key={phase.period}>
            <div className="timeline-marker"><span>{index + 1}</span></div>
            <div className="phase-head"><small>{phase.period}</small><h3>{phase.title}</h3></div>
            <ul>{phase.items.map((item) => <li key={item}>{item}</li>)}</ul>
          </article>
        ))}
      </div>
    </div>
  )
}

async function saveJobMatch(payload, signal) {
  const response = await fetch(`${API_BASE}/job-matches`, {
    method: 'POST',
    credentials: 'include',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const body = await response.json()
    throw new Error(typeof body.detail === 'string' ? body.detail : 'Eşleştirme kaydedilemedi.')
  }
}

function JobView({ savedJobMatch, onSaved, onFileStart }) {
  const jobFileRef = useRef(null)
  const mounted = useRef(false)
  const [resumeText, setResumeText] = useState('')
  const [resumeFileName, setResumeFileName] = useState('')
  const [runId, setRunId] = useState(null)
  const [showSaved, setShowSaved] = useState(Boolean(savedJobMatch))
  const [processing, setProcessing] = useState(false)
  const [processingFileName, setProcessingFileName] = useState('')
  const [error, setError] = useState('')
  const [results, setResults] = useState(savedJobMatch?.results || [])
  const [partial, setPartial] = useState(Boolean(savedJobMatch?.partial))
  const [loadingJobs, setLoadingJobs] = useState(false)
  const [jobsError, setJobsError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const [pendingSave, setPendingSave] = useState(null)
  const [savedNotice, setSavedNotice] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const handleJobFile = async (file) => {
    onFileStart()
    setError('')
    setProcessingFileName(file.name)
    setProcessing(true)
    try {
      const { extractResumeText } = await import('./parsers')
      const text = await extractResumeText(file)
      if (mounted.current) {
        setShowSaved(false)
        setResults([])
        setSaveError('')
        setSavedNotice('')
        setPendingSave(null)
        setResumeText(text)
        setResumeFileName(file.name)
        setRunId(crypto.randomUUID())
      }
    } catch (err) {
      console.error('CV okunamadı:', err)
      if (mounted.current) setError(err.message || 'CV okunamadı. Geçerli bir PDF veya DOCX dosyası seçin.')
    } finally {
      if (mounted.current) setProcessing(false)
    }
  }

  useEffect(() => {
    if (!resumeText || !runId) return
    const controller = new AbortController()
    setLoadingJobs(true)
    setJobsError('')
    getJobListings(controller.signal)
      .then(async ({ jobs, partial: partialResults }) => {
        if (controller.signal.aborted) return
        const matched = summarizeMatches(rankJobListings(jobs, resumeText))
        const payload = { id: runId, results: matched, partial: partialResults }
        setResults(matched)
        setPartial(partialResults)
        setPendingSave(payload)
        setLoadingJobs(false)
        setSaving(true)
        try {
          await saveJobMatch(payload, controller.signal)
          if (!controller.signal.aborted) {
            setPendingSave(null)
            setSavedNotice('İş eşleştirmesi geçmişe kaydedildi.')
            onSaved(payload.id)
          }
        } catch (err) {
          if (!controller.signal.aborted) {
            console.error('Eşleştirme kaydedilemedi:', err)
            setSaveError(err.message || 'Eşleştirme sunucuya kaydedilemedi.')
          }
        } finally {
          if (!controller.signal.aborted) setSaving(false)
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          console.error('İş ilanları alınamadı:', err)
          setJobsError(err.message || 'İş ilanları alınamadı. Bağlantınızı kontrol edip tekrar deneyin.')
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoadingJobs(false) })
    return () => controller.abort()
  }, [resumeText, runId, retry])

  const retrySave = async () => {
    if (!pendingSave) return
    setSaving(true)
    setSaveError('')
    try {
      await saveJobMatch(pendingSave)
      if (mounted.current) {
        setPendingSave(null)
        setSavedNotice('İş eşleştirmesi geçmişe kaydedildi.')
        onSaved(pendingSave.id)
      }
    } catch (err) {
      console.error('Eşleştirme kaydedilemedi:', err)
      if (mounted.current) setSaveError(err.message || 'Eşleştirme sunucuya kaydedilemedi.')
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  return (
    <div className="page job-page">
      <div className="page-heading"><div><p className="eyebrow">Kariyer fırsatları</p><h1>İş ilanı eşleştirme</h1><p className="job-intro">CV’nizdeki becerilerle örtüşen iş ilanlarını keşfedin.</p></div></div>
      {error && <div className="error-banner" role="alert">{error}</div>}
      <div className="job-grid">
        <section className="job-results" aria-busy={processing || loadingJobs}>
          <div className="job-results-head"><div><p className="eyebrow">{showSaved ? 'Geçmiş eşleştirme' : 'Seçilen CV’ye göre'}</p><h2>Önerilen ilanlar</h2></div>{(resumeText || showSaved) && !loadingJobs && !processing && !jobsError && <span>{results.length} eşleşme</span>}</div>
          <p className="job-method">Erişilebilir ilanlar ortak teknik beceri sayısına göre sıralanır; en fazla 100 sonuç gösterilir. Konum ve başvuru koşullarını ilanda kontrol edin.{showSaved && ' Kaydedilen ilanların güncelliğini kontrol edin.'}</p>
          {partial && <p className="job-method" role="status">Bazı ilan kaynaklarına ulaşılamadı; sonuçlar eksik olabilir.</p>}
          {saving && <p className="job-method" role="status">Eşleştirme geçmişe kaydediliyor…</p>}
          {savedNotice && <p className="job-method" role="status">{savedNotice}</p>}
          {saveError && <div className="job-method"><p className="error-banner" role="alert">{saveError}</p><button className="button light" disabled={saving} onClick={retrySave}>Kaydetmeyi tekrar dene</button></div>}
          {processing ? (
            <div className="job-empty" role="status">CV işleniyor: {processingFileName}</div>
          ) : !resumeText && !showSaved ? (
            <div className="job-empty"><FileText size={28}/><strong>Size uygun ilanları bulun</strong><p>Başlamak için PDF veya DOCX biçiminde CV’nizi seçin.</p></div>
          ) : loadingJobs ? (
            <div className="job-empty" role="status">Güncel iş ilanları getiriliyor ve CV’nizle karşılaştırılıyor…</div>
          ) : jobsError ? (
            <div className="job-empty"><p className="error-banner" role="alert">{jobsError}</p><button className="button light" onClick={() => setRetry((value) => value + 1)}>Tekrar dene</button></div>
          ) : results.length ? (
            <div className="job-list">
              {results.map(({ job, matched }) => (
                <article className="job-listing" key={job.id}>
                  <div className="job-listing-top"><div><p className="eyebrow">{job.companyName}</p><h3>{job.jobTitle}</h3></div><span className="job-overlap">{matched.length} ortak beceri</span></div>
                  <p className="job-meta">{job.jobGeo.trim() || 'Konum belirtilmemiş'} · {job.remote ? 'Uzaktan' : 'İş yeri / belirtilmemiş'}{job.jobType.length ? ` · ${job.jobType.join(', ')}` : ''}{Number.isFinite(Date.parse(job.pubDate)) ? ` · ${new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(job.pubDate))}` : ''}</p>
                  <div className="skill-tags">{matched.map((skill) => <span className="matched" key={skill}>{skill}</span>)}</div>
                  <div className="job-listing-actions"><a className="button light" href={job.url} target="_blank" rel="noopener noreferrer">İlana git <ArrowRight size={16}/></a></div>
                </article>
              ))}
            </div>
          ) : (
            <div className="job-empty"><strong>Bu ilanlarda ortak beceri bulunamadı</strong><p>Desteklenen teknik beceriler CV’nizde açıkça yer almıyor veya alınan ilanlarda eşleşme yok. Daha sonra tekrar deneyin.</p></div>
          )}
          <p className="job-attribution">Bazı ilanlar <a href="https://jobicy.com/" target="_blank" rel="noopener noreferrer">Jobicy</a> tarafından sağlanır.</p>
        </section>
        <aside className="job-side">
          <p className="eyebrow">CV dosyanız</p>
          <div className="source-card"><span className="file-icon"><FileText size={18}/></span><div><strong>{resumeText ? 'Yüklenen CV' : 'CV seçilmedi'}</strong><small title={resumeFileName}>{resumeText ? resumeFileName : 'PDF veya DOCX · en fazla 10 MB'}</small></div>{resumeText && <Check size={16}/>}</div>
          <button className="button light job-file-button" disabled={processing} onClick={() => jobFileRef.current?.click()}><UploadCloud size={16}/> {resumeText ? 'CV değiştir' : 'CV dosyası seç'}</button>
          <input ref={jobFileRef} type="file" accept=".pdf,.docx" aria-label="CV dosyası" hidden onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void handleJobFile(file)
          }}/>
          <div className="match-info"><strong>Nasıl çalışır?</strong><ul><li>CV’nizden beceriler tespit edilir.</li><li>Ortak beceri içeren ilanlar sıralanır.</li><li>İlanın tüm koşullarını kaynağında inceleyin.</li></ul></div>
        </aside>
      </div>
    </div>
  )
}

function HistoryView({ history, openHistory, openJobHistory, navigate, deleteHistory, historyError }) {
  const [selected, setSelected] = useState(null)
  const [notice, setNotice] = useState('')

  return (
    <div className="page">
      <div className="page-heading"><div><p className="eyebrow">Geçmiş kayıtlar</p><h1>Analiz geçmişi</h1></div><button className="button dark" onClick={() => navigate('analysis')}><UploadCloud size={17}/> Yeni analiz</button></div>
      <JobHistory openJobHistory={openJobHistory}/>
      <h2 className="history-section-title">CV analizleri</h2>
      {notice && <p className="history-notice" role="status">{notice}</p>}
      {historyError && !selected && <p className="error-banner" role="alert">{historyError}</p>}
      {history.length ? (
        <div className="history-table">
          <div className="table-head"><span>Dosya</span><span>Tarih</span><span>ATS puanı</span><span>İşlem</span></div>
          {history.map((item) => (
            <div className="history-row" key={item.id}>
              <button className="history-open" onClick={() => openHistory(item)} aria-label={`${item.name || 'CV analizi'}, ${item.date} raporunu aç`}>
                <span className="history-file"><span className="file-icon"><FileText size={18}/></span><strong>{item.name || 'CV analizi'}</strong></span>
                <span className="history-date">{item.date}</span><span className="score-badge">{item.score}</span><ChevronRight size={16}/>
              </button>
              <button className="history-delete" onClick={() => { setNotice(''); setSelected(item) }} aria-label={`${item.name || 'CV analizi'}, ${item.date} kaydını sil`}>
                <Trash2 size={16}/><span>Sil</span>
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-state large"><FileText size={32}/><h2>Geçmişiniz boş</h2><p>İlk CV analizinizi tamamladığınızda rapor burada görünecek.</p><button className="button dark" onClick={() => navigate('analysis')}>CV yükle</button></div>
      )}
      {selected && (
        <DeleteHistoryDialog
          item={selected}
          error={historyError}
          onCancel={() => setSelected(null)}
          onConfirm={() => {
            if (deleteHistory(selected.id)) {
              setSelected(null)
              setNotice('Analiz geçmişten silindi.')
            }
          }}
        />
      )}
    </div>
  )
}

function JobHistory({ openJobHistory }) {
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    fetch(`${API_BASE}/job-matches`, { credentials: 'include', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(response.status === 401 ? 'Oturumunuz sona erdi. Sayfayı yenileyip tekrar giriş yapın.' : 'İş eşleştirmeleri alınamadı.')
        const payload = await response.json()
        if (!Array.isArray(payload.matches)) throw new Error('İş eşleştirmeleri için geçersiz yanıt alındı.')
        if (!controller.signal.aborted) setRecords(payload.matches)
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          console.error('İş eşleştirmeleri alınamadı:', err)
          setError(err.message || 'İş eşleştirmeleri alınamadı.')
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [reload])

  const deleteRecord = async () => {
    setDeleting(true)
    setError('')
    try {
      const response = await fetch(`${API_BASE}/job-matches/${selected.id}`, { method: 'DELETE', credentials: 'include' })
      if (!response.ok) throw new Error(response.status === 401 ? 'Oturumunuz sona erdi. Sayfayı yenileyip tekrar giriş yapın.' : 'Eşleştirme silinemedi.')
      setRecords((current) => current.filter((item) => item.id !== selected.id))
      setSelected(null)
    } catch (err) {
      console.error('Eşleştirme silinemedi:', err)
      setError(err.message || 'Eşleştirme silinemedi.')
    } finally {
      setDeleting(false)
    }
  }

  const date = (record) => new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(record.createdAt * 1000))

  return (
    <section className="job-history">
      <h2 className="history-section-title">İş eşleştirmeleri</h2>
      {loading ? <p role="status">İş eşleştirmeleri yükleniyor…</p> :
        error && !selected ? <div className="error-banner" role="alert">{error} <button className="text-button" onClick={() => setReload((value) => value + 1)}>Tekrar dene</button></div> :
        records.length ? (
          <div className="history-table">
            <div className="table-head"><span>Kayıt</span><span>Tarih</span><span>İlan sayısı</span><span>İşlem</span></div>
            {records.map((record) => (
              <div className="history-row" key={record.id}>
                <button className="history-open" onClick={() => openJobHistory(record)} aria-label={`${date(record)} iş eşleştirmesini aç`}>
                  <span className="history-file"><span className="file-icon"><BriefcaseBusiness size={18}/></span><strong>İş eşleştirme</strong></span>
                  <span className="history-date">{date(record)}</span><span className="score-badge">{record.results.length} ilan</span><ChevronRight size={16}/>
                </button>
                <button className="history-delete" onClick={() => setSelected(record)} aria-label={`${date(record)} iş eşleştirmesini sil`}><Trash2 size={16}/><span>Sil</span></button>
              </div>
            ))}
          </div>
        ) : <p className="job-history-empty">Henüz kaydedilmiş iş eşleştirmesi yok.</p>}
      {selected && <DeleteHistoryDialog item={{ name: 'İş eşleştirme', date: date(selected) }} isJob error={error} busy={deleting} onCancel={() => { if (!deleting) { setSelected(null); setError('') } }} onConfirm={deleteRecord}/>}
    </section>
  )
}

function DeleteHistoryDialog({ item, error, onCancel, onConfirm, isJob = false, busy = false }) {
  const dialogRef = useRef(null)

  useEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog ref={dialogRef} className="delete-dialog" aria-labelledby="delete-title" aria-describedby="delete-description" onCancel={(event) => { event.preventDefault(); onCancel() }} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onCancel() } }}>
      <p className="eyebrow">Analiz geçmişi</p>
      <h2 id="delete-title">{isJob ? 'Bu eşleştirmeyi sil?' : 'Bu analizi sil?'}</h2>
      <p id="delete-description"><strong>{item.name || 'CV analizi'}</strong> · {item.date} tarihli {isJob ? 'kayıt sunucudaki' : 'rapor bu tarayıcıdaki'} geçmişten silinecek. Bu işlem geri alınamaz.</p>
      {error && <p className="error-banner" role="alert">{error}</p>}
      <div className="delete-dialog-actions">
        <button className="button light" onClick={onCancel} disabled={busy} autoFocus>Vazgeç</button>
        <button className="button delete-confirm" onClick={onConfirm} disabled={busy}><Trash2 size={16}/> {isJob ? 'Eşleştirmeyi sil' : 'Analizi sil'}</button>
      </div>
    </dialog>
  )
}

function getInitials(name) {
  if (!name) return 'K'
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('')
}

function AvatarContent({ user }) {
  return user?.hasAvatar
    ? <img src={`${API_BASE}/account/avatar?v=${user.avatarVersion || 0}`} alt=""/>
    : getInitials(user?.name)
}

async function accountRequest(path, options) {
  const response = await fetch(`${API_BASE}${path}`, { ...options, credentials: 'include' })
  const body = await response.text()
  let payload
  try {
    payload = JSON.parse(body)
  } catch {
    throw new Error('Sunucudan geçerli bir yanıt alınamadı.')
  }
  if (!response.ok) {
    throw new Error(typeof payload.detail === 'string' ? payload.detail : 'Hesap işlemi tamamlanamadı.')
  }
  return payload
}

function AccountSettings({ user, onUserChange, onDelete }) {
  const fileRef = useRef(null)
  const [cropFile, setCropFile] = useState(null)
  const [photoError, setPhotoError] = useState('')
  const [photoNotice, setPhotoNotice] = useState('')
  const [photoBusy, setPhotoBusy] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordNotice, setPasswordNotice] = useState('')
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const selectPhoto = (file) => {
    if (!file) return
    setPhotoError('')
    setPhotoNotice('')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setPhotoError('En fazla 2 MB boyutunda JPEG, PNG veya WebP resmi seçin.')
      return
    }
    setCropFile(file)
  }

  const uploadPhoto = async (file) => {
    setPhotoError('')
    setPhotoBusy(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const result = await accountRequest('/account/avatar', { method: 'PUT', body: form })
      onUserChange({ ...user, hasAvatar: true, avatarVersion: Date.now() })
      setPhotoNotice(result.message)
      return true
    } catch (err) {
      console.error('Profil resmi güncellenemedi:', err)
      setPhotoError(err.message || 'Profil resmi güncellenemedi.')
      return false
    } finally {
      setPhotoBusy(false)
    }
  }

  const changePassword = async (event) => {
    event.preventDefault()
    setPasswordError('')
    setPasswordNotice('')
    if (newPassword !== confirmPassword) {
      setPasswordError('Yeni şifreler eşleşmiyor.')
      return
    }
    setPasswordBusy(true)
    try {
      const result = await accountRequest('/account/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordNotice(result.message)
    } catch (err) {
      console.error('Şifre güncellenemedi:', err)
      setPasswordError(err.message || 'Şifre güncellenemedi.')
    } finally {
      setPasswordBusy(false)
    }
  }

  return (
    <div className="page account-page">
      <div className="page-heading"><div><p className="eyebrow">Profil</p><h1>Hesap ayarları</h1></div></div>
      <section className="account-section">
        <div className="account-section-intro"><p className="eyebrow">01 / Profil</p><h2>Profil resmi</h2><p>Hesabınızda görünecek resmi değiştirin.</p></div>
        <div className="account-section-content">
          <div className="account-profile">
            <span className="account-avatar"><AvatarContent user={user}/></span>
            <div className="account-identity"><strong>{user?.name}</strong><span>{user?.email}</span></div>
          </div>
          <button className="button light" type="button" disabled={photoBusy} onClick={() => fileRef.current?.click()}><UploadCloud size={16}/> {photoBusy ? 'Yükleniyor…' : 'Resim seç'}</button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Profil resmi" hidden onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            selectPhoto(file)
          }}/>
          <p className="account-hint">JPEG, PNG veya WebP · en fazla 2 MB</p>
          {photoError && <p className="error-banner" role="alert">{photoError}</p>}
          {photoNotice && <p className="account-notice" role="status">{photoNotice}</p>}
        </div>
      </section>
      <section className="account-section">
        <div className="account-section-intro"><p className="eyebrow">02 / Güvenlik</p><h2>Şifre değiştir</h2><p>Değişiklikten sonra diğer oturumlarınız kapatılır.</p></div>
        <form className="account-section-content account-form" onSubmit={changePassword}>
          <label>Mevcut şifre<input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required/></label>
          <label>Yeni şifre<input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={8} required/></label>
          <label>Yeni şifreyi doğrula<input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} required/></label>
          {passwordError && <p className="error-banner" role="alert">{passwordError}</p>}
          {passwordNotice && <p className="account-notice" role="status">{passwordNotice}</p>}
          <button className="button dark" type="submit" disabled={passwordBusy}>{passwordBusy ? 'Kaydediliyor…' : 'Şifreyi güncelle'}</button>
        </form>
      </section>
      <section className="account-section account-danger">
        <div className="account-section-intro"><p className="eyebrow">03 / Hesap</p><h2>Hesabı sil</h2><p>Bu işlem geri alınamaz.</p></div>
        <div className="account-section-content">
          <p>Hesabınız, profil resminiz, iş eşleştirmeleriniz ve bu hesaba ait bu tarayıcıdaki CV analizleri silinir. Diğer tarayıcılardaki ve eski sürümden hesaba bağlanmamış kayıtlar silinmez.</p>
          <button className="button light account-delete-button" type="button" onClick={() => setDeleteOpen(true)}><Trash2 size={16}/> Hesabı sil</button>
        </div>
      </section>
      {cropFile && <AvatarCropDialog file={cropFile} busy={photoBusy} error={photoError} onCancel={() => { setCropFile(null); setPhotoError('') }} onSave={uploadPhoto}/>}
      {deleteOpen && <DeleteAccountDialog onCancel={() => setDeleteOpen(false)} onDelete={onDelete}/>}
    </div>
  )
}

function AvatarCropDialog({ file, busy, error, onCancel, onSave }) {
  const dialogRef = useRef(null)
  const canvasRef = useRef(null)
  const dragRef = useRef(null)
  const [image, setImage] = useState(null)
  const [imageError, setImageError] = useState('')
  const [zoom, setZoom] = useState(1)
  const [horizontal, setHorizontal] = useState(0)
  const [vertical, setVertical] = useState(0)

  useEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    const url = URL.createObjectURL(file)
    const nextImage = new Image()
    nextImage.onload = () => {
      if (nextImage.naturalWidth * nextImage.naturalHeight > 16_000_000) {
        setImageError('Resim en fazla 16 megapiksel olabilir.')
      } else {
        setImage(nextImage)
      }
    }
    nextImage.onerror = () => setImageError('Resim okunamadı. Geçerli bir resim seçin.')
    nextImage.src = url
    return () => {
      nextImage.onload = null
      nextImage.onerror = null
      URL.revokeObjectURL(url)
      dialog.close()
    }
  }, [file])

  useEffect(() => {
    if (!image) return
    const canvas = canvasRef.current
    const context = canvas.getContext('2d')
    if (!context) {
      setImageError('Resim kırpma alanı açılamadı.')
      return
    }
    const rect = cropGeometry(image.naturalWidth, image.naturalHeight, zoom, horizontal, vertical)
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, rect.x, rect.y, rect.width, rect.height)
  }, [image, zoom, horizontal, vertical])

  const moveImage = (event) => {
    if (!dragRef.current || !image) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const rect = cropGeometry(image.naturalWidth, image.naturalHeight, zoom, horizontal, vertical)
    const dx = (event.clientX - dragRef.current.x) * 280 / bounds.width
    const dy = (event.clientY - dragRef.current.y) * 280 / bounds.height
    dragRef.current = { x: event.clientX, y: event.clientY }
    if (rect.width > 280) setHorizontal((value) => Math.max(-100, Math.min(100, value + dx * 200 / (rect.width - 280))))
    if (rect.height > 280) setVertical((value) => Math.max(-100, Math.min(100, value + dy * 200 / (rect.height - 280))))
  }

  const save = async () => {
    try {
      const blob = await new Promise((resolve) => canvasRef.current.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error('Kırpılan resim hazırlanamadı.')
      if (await onSave(new File([blob], 'profile.png', { type: 'image/png' }))) onCancel()
    } catch (err) {
      console.error('Kırpılan resim hazırlanamadı:', err)
      setImageError('Kırpılan resim hazırlanamadı. Lütfen tekrar deneyin.')
    }
  }

  return (
    <dialog ref={dialogRef} className="delete-dialog crop-dialog" aria-labelledby="crop-title" onCancel={(event) => { event.preventDefault(); if (!busy) onCancel() }}>
      <p className="eyebrow">Profil resmi</p>
      <h2 id="crop-title">Resmi kırpın</h2>
      <p>Resmi sürükleyin veya konum ve yakınlaştırma ayarlarını kullanın.</p>
      <canvas ref={canvasRef} width="280" height="280" className="crop-preview" aria-label="Kırpılacak profil resmi önizlemesi"
        onPointerDown={(event) => { if (!image || busy) return; event.currentTarget.setPointerCapture(event.pointerId); dragRef.current = { x: event.clientX, y: event.clientY } }}
        onPointerMove={moveImage} onPointerUp={() => { dragRef.current = null }} onPointerCancel={() => { dragRef.current = null }}/>
      <div className="crop-controls">
        <label>Yakınlaştır <input type="range" min="1" max="3" step="0.01" value={zoom} disabled={!image || busy} onChange={(event) => setZoom(Number(event.target.value))}/></label>
        <label>Yatay konum <input type="range" min="-100" max="100" value={horizontal} disabled={!image || busy} onChange={(event) => setHorizontal(Number(event.target.value))}/></label>
        <label>Dikey konum <input type="range" min="-100" max="100" value={vertical} disabled={!image || busy} onChange={(event) => setVertical(Number(event.target.value))}/></label>
      </div>
      {(imageError || error) && <p className="error-banner" role="alert">{imageError || error}</p>}
      <div className="delete-dialog-actions">
        <button className="button light" type="button" onClick={onCancel} disabled={busy} autoFocus>Vazgeç</button>
        <button className="button dark" type="button" onClick={save} disabled={!image || Boolean(imageError) || busy}>{busy ? 'Kaydediliyor…' : 'Kırp ve kaydet'}</button>
      </div>
    </dialog>
  )
}

function DeleteAccountDialog({ onCancel, onDelete }) {
  const dialogRef = useRef(null)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      await accountRequest('/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      onDelete()
    } catch (err) {
      console.error('Hesap silinemedi:', err)
      setError(err.message || 'Hesap silinemedi.')
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="delete-dialog" aria-labelledby="account-delete-title" aria-describedby="account-delete-description" onCancel={(event) => { event.preventDefault(); if (!busy) onCancel() }}>
      <p className="eyebrow">Hesap ayarları</p>
      <h2 id="account-delete-title">Hesabınızı silmek istiyor musunuz?</h2>
      <p id="account-delete-description">Hesabınız, profil resminiz, iş eşleştirmeleriniz ve bu hesaba ait bu tarayıcıdaki CV analizleri kalıcı olarak silinir. Diğer tarayıcılardaki ve eski sürümden hesaba bağlanmamış kayıtlar silinmez. Bu işlem geri alınamaz.</p>
      <form className="account-form" onSubmit={submit}>
        <label>Mevcut şifre<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required/></label>
        {error && <p className="error-banner" role="alert">{error}</p>}
        <div className="delete-dialog-actions">
          <button className="button light" type="button" onClick={onCancel} disabled={busy} autoFocus>Vazgeç</button>
          <button className="button delete-confirm" type="submit" disabled={busy}><Trash2 size={16}/> {busy ? 'Siliniyor…' : 'Hesabı kalıcı olarak sil'}</button>
        </div>
      </form>
    </dialog>
  )
}

function AuthModal({ mode, setMode, close, onAuth, sessionMessage }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const response = await fetch(`${API_BASE}/auth/${mode}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      })
      const responseText = await response.text()
      let payload
      try {
        payload = JSON.parse(responseText)
      } catch {
        throw new Error('Sunucu ile bağlantı kurulamadı. Backend açık mı kontrol edin.')
      }
      if (!response.ok) throw new Error(payload.detail || 'Hesap işlemi tamamlanamadı.')
      onAuth(payload.user)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}>
      <section className="auth-modal" role="dialog" aria-modal="true" aria-label="Hesap">
        <button className="auth-close" onClick={close} aria-label="Kapat"><X size={18}/></button>
        <p className="eyebrow">AI Resume Analyzer</p>
        <h2>{mode === 'login' ? 'Hesabınıza giriş yapın' : 'Yeni hesap oluşturun'}</h2>
        {(error || sessionMessage) && <div className="error-banner" role="alert">{error || sessionMessage}</div>}
        <form onSubmit={submit}>
          {mode === 'register' && (
            <label>Ad soyad<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Adınız Soyadınız" required /></label>
          )}
          <label>E-posta<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="ornek@mail.com" required /></label>
          <label>Şifre<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="En az 8 karakter" minLength={8} required /></label>
          <button className="button dark" type="submit" disabled={loading}>{loading ? 'İşleniyor…' : mode === 'login' ? 'Giriş yap' : 'Kayıt ol'} <ArrowRight size={16}/></button>
        </form>
        <button className="auth-switch" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }}>
          {mode === 'login' ? 'Hesabınız yok mı? Kayıt olun' : 'Zaten hesabınız var mı? Giriş yapın'}
        </button>
      </section>
    </div>
  )
}

export default App
