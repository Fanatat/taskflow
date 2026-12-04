import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import '@fontsource-variable/inter'
import './styles.css'
import { App } from './app'
import { Notifications } from './ui'

createRoot(document.getElementById('root')!).render(
  <HashRouter><Notifications><App /></Notifications></HashRouter>,
)
