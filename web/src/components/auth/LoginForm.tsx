import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  Moon,
  Sun,
  User,
} from 'lucide-react'
import loginArtDark from '@/assets/login-art-dark.webp'
import loginArtLight from '@/assets/login-art-light.webp'
import { KeptraLogo } from '@/components/agndex/logo'
import { useTheme } from '@/components/agndex/theme-provider'
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher'
import { api } from '@/lib/api'
import { useI18n } from '@/lib/i18n'

function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span
      className={`select-none font-semibold tracking-[-0.025em] ${className}`}
    >
      Keptra
    </span>
  )
}

export function LoginForm({ onSuccess }: { onSuccess: () => void }) {
  const { resolvedTheme, setTheme } = useTheme()
  const { t } = useI18n()
  const isDark = resolvedTheme === 'dark'
  const usernameRef = useRef<HTMLInputElement>(null)

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const artworkSrc = isDark ? loginArtDark : loginArtLight

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(min-width: 1024px) and (pointer: fine)').matches
    ) {
      usernameRef.current?.focus()
    }
  }, [])

  function toggleTheme() {
    setTheme(isDark ? 'light' : 'dark')
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await api.login(username.trim(), password)
      onSuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('login.failed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="agndex-dashboard min-h-svh w-full bg-background text-foreground lg:flex lg:h-svh lg:overflow-hidden">
      {/* Mobile full-bleed upper hero */}
      <div className="relative h-[270px] w-full shrink-0 overflow-hidden bg-secondary sm:h-[310px] lg:hidden">
        <img
          src={artworkSrc}
          alt=""
          aria-hidden="true"
          className="h-full w-full object-cover object-[center_48%]"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background/55 to-transparent dark:from-background/75" />

        <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 py-4">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background/88 px-3.5 py-1.5 text-[16px] text-foreground shadow-xs backdrop-blur-md">
            <KeptraLogo className="size-4 shrink-0" />
            <Wordmark />
          </div>
          <div className="flex items-center gap-1.5">
            <LanguageSwitcher variant="glass" />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? t('common.switchToLight') : t('common.switchToDark')}
              className="flex size-9 items-center justify-center rounded-full border border-border/80 bg-background/88 text-foreground shadow-xs backdrop-blur-md transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            >
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Left Desktop Panel / Mobile Elevated Sheet */}
      <main className="relative z-10 -mt-9 flex min-h-[calc(100svh-234px)] flex-1 flex-col justify-between rounded-t-[28px] border-t border-white/90 bg-background px-6 pb-6 shadow-[0_-14px_36px_rgba(31,30,28,0.12)] dark:border-white/[0.09] dark:shadow-[0_-16px_40px_rgba(0,0,0,0.6)] sm:min-h-[calc(100svh-274px)] lg:mt-0 lg:min-h-0 lg:w-[52%] lg:flex-none lg:rounded-none lg:border-0 lg:bg-transparent lg:px-11 lg:py-8 lg:shadow-none dark:lg:bg-transparent">
        {/* Desktop top bar */}
        <header className="hidden items-center justify-between lg:flex">
          <div className="flex items-center gap-2 text-foreground">
            <KeptraLogo className="size-5 shrink-0" />
            <Wordmark className="text-[20px]" />
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher variant="pill" className="shadow-2xs" />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? t('common.switchToLight') : t('common.switchToDark')}
              className="flex size-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-2xs transition-colors hover:border-border-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          </div>
        </header>

        {/* Auth Form Stack */}
        <div className="mx-auto w-full max-w-[364px] lg:-mt-3">
          {/* Logo Medallion */}
          <div className="mx-auto -mt-7 mb-3.5 flex size-14 items-center justify-center rounded-[17px] border border-border bg-card text-foreground shadow-[0_10px_26px_-8px_rgba(31,30,28,0.18)] dark:shadow-[0_14px_28px_-8px_rgba(0,0,0,0.72)] lg:mt-0 lg:mb-5 lg:size-[54px] lg:rounded-[16px]">
            <KeptraLogo className="size-8" />
          </div>

          <div className="text-center">
            <h1 className="text-balance text-[22px] font-semibold tracking-[-0.025em] text-foreground lg:text-[24px]">
              {t('login.welcomeTitle')}
            </h1>
            <p className="mt-1.5 text-pretty text-[13px] leading-relaxed text-muted-foreground lg:text-[13.5px]">
              {t('login.welcomeSubtitle')}
            </p>
          </div>

          <form onSubmit={submit} className="mt-6 flex flex-col gap-3.5 lg:mt-7 lg:gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="username"
                className="text-[12.5px] font-medium text-muted-foreground"
              >
                {t('login.username')}
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-subtle" />
                <input
                  ref={usernameRef}
                  id="username"
                  type="text"
                  autoComplete="username"
                  required
                  placeholder={t('login.usernamePlaceholder')}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="h-[46px] w-full rounded-[11px] border border-input bg-card pl-10 pr-3.5 text-[16px] text-foreground shadow-2xs outline-none transition-[border-color,box-shadow] placeholder:text-subtle/75 focus:border-foreground/55 focus:ring-[3px] focus:ring-ring/12 dark:bg-card dark:focus:ring-ring/20 sm:text-[14px] lg:h-[44px]"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="password"
                className="text-[12.5px] font-medium text-muted-foreground"
              >
                {t('login.password')}
              </label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-subtle" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  placeholder={t('login.passwordPlaceholder')}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-[46px] w-full rounded-[11px] border border-input bg-card pl-10 pr-11 text-[16px] text-foreground shadow-2xs outline-none transition-[border-color,box-shadow] placeholder:text-subtle/75 focus:border-foreground/55 focus:ring-[3px] focus:ring-ring/12 dark:bg-card dark:focus:ring-ring/20 sm:text-[14px] lg:h-[44px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                  className="absolute right-1.5 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-subtle transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-[#f4c7c9] bg-[#fdecec] px-3 py-2 text-[13px] text-[#a91d22] dark:border-[#5c2b2b] dark:bg-[#3b1c1c] dark:text-[#ff948e]"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-1 flex h-[46px] w-full items-center justify-center gap-2 rounded-[11px] bg-primary text-[14px] font-medium text-primary-foreground transition-opacity hover:opacity-92 disabled:pointer-events-none disabled:opacity-60 dark:font-semibold lg:h-[44px]"
            >
              {loading ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>{t('login.signingIn')}</span>
                </>
              ) : (
                <>
                  <span>{t('login.enterBoard')}</span>
                  <ArrowRight className="size-4" />
                </>
              )}
            </button>
          </form>

          <div className="my-4 flex items-center gap-3 text-[12px] text-subtle lg:my-5">
            <span className="h-px flex-1 bg-border" />
            <span>{t('common.or')}</span>
            <span className="h-px flex-1 bg-border" />
          </div>

          <a
            href="/"
            className="flex h-[42px] w-full items-center justify-center gap-1.5 rounded-[11px] border border-border bg-card text-[13.5px] font-medium text-foreground shadow-2xs transition-colors hover:border-border-strong hover:bg-secondary/60"
          >
            <span>{t('login.browsePublic')}</span>
            <ArrowUpRight className="size-3.5" />
          </a>
        </div>

        <footer className="mt-6 text-center text-[11.5px] text-subtle lg:mt-0 lg:text-[12px]">
          {t('login.footerNote')}
        </footer>
      </main>

      {/* Desktop Right Artwork Panel */}
      <aside className="hidden lg:block lg:h-svh lg:w-[48%] lg:p-3.5 lg:pl-0">
        <div className="relative h-full w-full overflow-hidden rounded-[16px] bg-secondary">
          <img
            src={artworkSrc}
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover object-center"
          />
          <div className="pointer-events-none absolute inset-0 rounded-[16px] ring-1 ring-inset ring-black/[0.08] dark:ring-white/[0.1]" />
        </div>
      </aside>
    </div>
  )
}
