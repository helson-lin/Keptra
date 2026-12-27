import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './index.css'
import { ThemeProvider } from '@/components/agndex/theme-provider'
import { I18nProvider } from '@/lib/i18n'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <ThemeProvider defaultTheme="light" storageKey="xboard-theme">
        <App />
      </ThemeProvider>
    </I18nProvider>
  </StrictMode>,
)