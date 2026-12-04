import { Archive, Check, ChevronDown, Columns3, Eye, EyeOff, LogOut, Settings, Users } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { demoAccounts, loginSchema, type User } from '@taskflow/shared'
import { apiBase, errorMessage, getToken, request, RequestError, saveToken } from './api'
import { AdminUsersView, ApiSettings } from './admin'
import { ArchiveView, Board } from './board'
import { Avatar, Busy, ErrorState, Logo, roleNames, useNotify } from './ui'

const navigation = [
  { to: '/board', label: 'Доска задач', icon: Columns3 },
  { to: '/archive', label: 'Архив', icon: Archive },
  { to: '/admin/users', label: 'Пользователи', icon: Users, admin: true },
  { to: '/settings/api', label: 'API и настройки', icon: Settings },
]

function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [credentials, setCredentials] = useState({ email: '', password: '', rememberMe: false })
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function login(input: typeof credentials) {
    setBusy(true)
    setError('')
    try {
      const { user, token } = await request<{ user: User; token: string }>('/auth/login', {
        method: 'POST', body: loginSchema.parse(input), anonymous: true,
      })
      saveToken(token, input.rememberMe)
      onLogin(user)
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void login(credentials)
  }

  return <main className="login">
    <div className="login-pane">
      <div className="login-content">
        <Logo />
        <div className="login-heading">
          <h1>Вход в систему</h1>
          <p>Войдите, чтобы открыть доску задач команды.</p>
        </div>
        {!apiBase && <ErrorState error="Сервер TaskFlow ещё не подключён." />}
        {error && <ErrorState error={error} />}
        <form className="login-form" onSubmit={submit}>
          <label className="field">
            <span>Email</span>
            <input type="email" placeholder="name@company.com" autoComplete="email" required maxLength={254}
              value={credentials.email} onChange={event => setCredentials({ ...credentials, email: event.target.value })} />
          </label>
          <div className="field">
            <div className="spread">
              <label htmlFor="password">Пароль</label>
              <button type="button" className="text-button" aria-expanded={forgot} onClick={() => setForgot(!forgot)}>Забыли пароль?</button>
            </div>
            <div className="password-wrap">
              <input id="password" type={passwordVisible ? 'text' : 'password'} placeholder="••••••••" autoComplete="current-password"
                required maxLength={256} value={credentials.password} onChange={event => setCredentials({ ...credentials, password: event.target.value })} />
              <button type="button" className="icon-button" aria-label={passwordVisible ? 'Скрыть пароль' : 'Показать пароль'}
                onClick={() => setPasswordVisible(!passwordVisible)}>{passwordVisible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
            </div>
            {forgot && <span className="muted small">Обратитесь к администратору для сброса пароля.</span>}
          </div>
          <label className="check-label"><input type="checkbox" checked={credentials.rememberMe}
            onChange={event => setCredentials({ ...credentials, rememberMe: event.target.checked })} />Запомнить меня</label>
          <button type="submit" className="button primary login-submit" disabled={busy || !apiBase}>{busy ? 'Вход…' : 'Войти'}</button>
        </form>

        <div className="demo">
          <p>Быстрый вход для демонстрации</p>
          <div className="demo-options">
            {demoAccounts.slice(0, 2).map(account => <button key={account.id} className="demo-option" disabled={busy || !apiBase}
              onClick={() => void login({ email: account.email, password: account.password, rememberMe: credentials.rememberMe })}>
              <Avatar user={account} size={34} /><span><strong>{roleNames[account.role]}</strong><small>{account.email}</small></span>
            </button>)}
          </div>
        </div>
      </div>
    </div>
    <div className="login-art" aria-hidden="true">
      <div className="art-grid" /><div className="orbit orbit-one" /><div className="orbit orbit-two" />
      <div className="art-card">
        <div className="spread art-meta"><span><span className="art-box" />Канбан-спринт</span><Avatar user={demoAccounts[1]} size={34} /></div>
        <div className="art-title"><span><Check size={16} /></span>Обновление UI/UX</div>
        <div className="art-progress"><span /></div>
        <div className="art-roles"><span>Администратор</span><span>Участник</span></div>
      </div>
    </div>
  </main>
}

function Layout({ user, onLogout }: { user: User; onLogout: () => Promise<void> }) {
  const notify = useNotify()
  const [busy, setBusy] = useState(false)
  async function logout() {
    setBusy(true)
    try { await onLogout() } catch (reason) { notify(errorMessage(reason), true) }
    finally { setBusy(false) }
  }
  return <div className="shell">
    <aside className="sidebar">
      <NavLink to="/board" className="brand-link" aria-label="TaskFlow — доска задач"><Logo /></NavLink>
      <nav aria-label="Главное меню">
        {navigation.filter(item => !item.admin || user.role === 'ADMIN').map(({ to, label, icon: Icon }) =>
          <NavLink key={to} to={to} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')} title={label}>
            <Icon size={19} /><span>{label}</span>
          </NavLink>,
        )}
      </nav>
      <details className="profile">
        <summary aria-label={user.name + " — меню профиля"}><Avatar user={user} size={34} /><span className="profile-name"><strong>{user.name}</strong><small>{roleNames[user.role]}</small></span><ChevronDown size={15} /></summary>
        <div className="profile-menu"><button className="button secondary" disabled={busy} onClick={() => void logout()}><LogOut size={16} />Выйти</button></div>
      </details>
    </aside>
    <main className="workspace"><Outlet /></main>
  </div>
}

export function App() {
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(Boolean(getToken()))
  const [error, setError] = useState('')
  const location = useLocation()
  const navigate = useNavigate()

  async function check() {
    if (!getToken()) return
    setChecking(true)
    setError('')
    try { setUser(await request<User>('/auth/me')) }
    catch (reason) {
      if (!(reason instanceof RequestError && reason.status === 401)) setError(errorMessage(reason))
    } finally { setChecking(false) }
  }

  useEffect(() => {
    const expired = () => { setUser(null); setError('') }
    window.addEventListener('taskflow:expired', expired)
    void check()
    return () => window.removeEventListener('taskflow:expired', expired)
  }, [])

  async function logout() {
    await request('/auth/logout', { method: 'POST' })
    saveToken(null)
    setUser(null)
    navigate('/login', { replace: true })
  }

  if (checking) return <Busy label="Проверяем сессию…" />
  if (error) return <div className="session-error"><ErrorState error={error} retry={() => void check()} /></div>
  if (!user) {
    return location.pathname === '/login' ? <Login onLogin={setUser} />
      : <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  const target = location.state?.from
  return <Routes>
    <Route path="/login" element={<Navigate to={navigation.some(item => item.to === target) ? target : '/board'} replace />} />
    <Route element={<Layout user={user} onLogout={logout} />}>
      <Route path="/board" element={<Board user={user} />} />
      <Route path="/archive" element={<ArchiveView user={user} />} />
      <Route path="/admin/users" element={user.role === 'ADMIN' ? <AdminUsersView user={user} /> : <Navigate to="/board" replace />} />
      <Route path="/settings/api" element={<ApiSettings user={user} />} />
      <Route path="*" element={<Navigate to="/board" replace />} />
    </Route>
  </Routes>
}
