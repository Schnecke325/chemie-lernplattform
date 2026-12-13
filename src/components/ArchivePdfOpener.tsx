import { lazy, Suspense, useCallback, useState, type ReactNode } from 'react'
import { useAccount } from '../account/AccountContext'
import { formatDate, todayBerlin } from '../account/profile'

const ProtectedPdfViewer = lazy(() => import('./ProtectedPdfViewer'))

interface Viewing { path: string; title: string }

/**
 * Öffnen von Archiv-PDFs (Chemie und Mathe): Admins wie bisher über einen kurzlebigen Link im
 * neuen Tab, alle anderen Konten mit Archiv-Recht nur in der geschützten Ansicht mit Wasserzeichen.
 */
export function useArchivePdfOpener(): { open: (path: string, title: string) => Promise<void>; viewer: ReactNode } {
  const { state } = useAccount()
  const profile = state.status === 'signed-in' ? state.profile : null
  const [viewing, setViewing] = useState<Viewing | null>(null)

  const open = useCallback(async (path: string, title: string) => {
    if (!profile?.is_admin) { setViewing({ path, title }); return }
    // Fenster sofort öffnen, sonst blockieren Browser das Pop-up nach dem Warten auf den Link
    const target = window.open('', '_blank')
    try {
      const { signedArchiveUrl } = await import('../practice/remote')
      const url = await signedArchiveUrl(path)
      if (target) target.location.href = url
      else window.location.href = url
    } catch (error) {
      target?.close()
      throw error
    }
  }, [profile?.is_admin])

  const path = viewing?.path
  const load = useCallback(async () => {
    const { downloadArchivePdf } = await import('../practice/remote')
    return downloadArchivePdf(path!)
  }, [path])
  const close = useCallback(() => setViewing(null), [])

  const watermark = profile ? `${profile.display_name} · ${profile.username} · ${formatDate(todayBerlin())}` : formatDate(todayBerlin())
  const viewer = viewing && <Suspense fallback={null}>
    <ProtectedPdfViewer title={viewing.title} load={load} watermark={watermark} onClose={close}/>
  </Suspense>
  return { open, viewer }
}
