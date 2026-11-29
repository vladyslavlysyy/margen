import { AnimatePresence, motion } from 'motion/react'
import { useRegisterSW } from 'virtual:pwa-register/react'

/** Aviso de versión nueva: se actualiza solo cuando tú tocas, para no interrumpir. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // comprobar si hay versión nueva cada hora mientras la app está abierta
      if (reg) setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
    },
  })
  return (
    <AnimatePresence>
      {needRefresh && (
        <motion.div
          className="toast"
          style={{ position: 'fixed', left: 12, right: 12, top: 'calc(var(--safe-top) + 10px)', zIndex: 70, maxWidth: 560, margin: '0 auto' }}
          initial={{ y: -80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -80, opacity: 0 }}
        >
          <span className="grow">Hay una versión nueva de Margen.</span>
          <button onClick={() => setNeedRefresh(false)} style={{ color: '#A3A8B0', fontWeight: 500 }}>
            Luego
          </button>
          <button onClick={() => updateServiceWorker(true)}>Actualizar</button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
