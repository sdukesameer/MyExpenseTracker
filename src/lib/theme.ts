import { useEffect, useState } from 'react'
import { readDevicePref, writeDevicePref, type ThemePref } from './settings'

const media = () => window.matchMedia('(prefers-color-scheme: light)')

export function resolvedTheme(pref: ThemePref): 'light' | 'dark' {
  if (pref === 'system') return media().matches ? 'light' : 'dark'
  return pref
}

export function applyTheme(pref: ThemePref) {
  const theme = resolvedTheme(pref)
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f4f5fb' : '#0b0d17')
}

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(() => readDevicePref<ThemePref>('theme', legacyTheme()))
  useEffect(() => {
    applyTheme(pref)
    writeDevicePref('theme', pref)
    if (pref !== 'system') return
    const m = media()
    const on = () => applyTheme('system')
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [pref])
  return [pref, setPref] as const
}

/** 1.x kept a single darkMode flag. */
function legacyTheme(): ThemePref {
  try {
    const old = localStorage.getItem('darkMode')
    if (old === 'true') return 'dark'
    if (old === 'false') return 'light'
  } catch {
    /* ignore */
  }
  return 'system'
}

export function usePrivacy() {
  const [on, setOn] = useState<boolean>(() => readDevicePref('privacy', false))
  useEffect(() => {
    document.documentElement.dataset.privacy = on ? 'on' : 'off'
    writeDevicePref('privacy', on)
  }, [on])
  return [on, setOn] as const
}
