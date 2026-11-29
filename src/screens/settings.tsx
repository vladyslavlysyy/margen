import { useEffect, useMemo, useRef, useState } from 'react'
import { db } from '../db/db'
import { BackupError, markBackupDone, readBackup, restoreBackup, serializeBackup, shareOrDownload, transactionsCSV, type BackupPreview } from '../db/backup'
import {
  addDebt,
  addDebtPayment,
  adjustAccountTo,
  closeDebt,
  deleteAccount,
  emptyTrash,
  restoreTransaction,
  saveAccount,
  saveCategory,
  saveTemplate,
  saveWish,
  updateSettings,
  wipeAll,
} from '../db/repo'
import { PALETTE } from '../db/seed'
import type { Account, AccountType, Category, CategoryKind, DebtDirection, IncomeMode, Template, Transaction, WishItem } from '../db/types'
import { affordability } from '../engine/advice'
import { conservativeIncome, earnedIncomeHistory, isoFromTimestamp } from '../engine/core'
import { addDays, formatLong, formatShort, pluralDays } from '../engine/dates'
import { centsToKeypad, formatMoney, parseMoney } from '../engine/money'
import { Icon, IconBubble, PICKABLE_ICONS } from '../lib/icons'
import { createPasskey, hashPin, passkeyAvailable } from '../lib/lock'
import { formatBytes, haptic, iosVersion, isStandalone, requestPersistence, storageInfo } from '../lib/platform'
import { useApp } from '../state/app'
import { Badge, Button, Chip, Empty, Field, KV, ListRow, Money, NavHeader, Page, Section, Segmented, SettingRow, Switch } from '../ui/kit'
import { AmountDisplay, Keypad, SheetBody, SheetHeader } from '../ui/sheet'
import { ConfirmSheet } from './goals'
import { InstallSheet } from './home'
import { ToggleRow } from './plan'
import { TxRow } from './transactions'
import { TxEditor } from './txEditor'

// ============================================================
// Más / Ajustes
// ============================================================

export function SettingsScreen() {
  const { push, ds, snap, openSheet } = useApp()
  const s = ds.settings
  const lastBackup = s.lastBackupAt ? Math.floor((Date.now() - s.lastBackupAt) / 86_400_000) : null
  return (
    <Page>
      <NavHeader title="Ajustes" />
      <div className="row-flex" style={{ padding: '4px 4px 8px' }}>
        <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width={48} height={48} style={{ borderRadius: 12 }} />
        <div>
          <div style={{ fontWeight: 700, fontSize: 20, fontFamily: 'var(--font-round)' }}>Margen</div>
          <div className="small muted">Tu margen para gastar, claro cada día.</div>
        </div>
      </div>

      <Section title="Tu dinero">
        <div className="card flush">
          <SettingRow icon="wallet" color="#7C9CFF" title="Cuentas" subtitle={`${ds.accounts.filter((a) => !a.archived).length} cuentas`} onClick={() => push('accounts')} />
          <SettingRow icon="tag" color="#FFD166" title="Categorías" onClick={() => push('categories')} />
          <SettingRow icon="zap" color="#C6F24E" title="Gastos rápidos" subtitle="Café, metro… con un toque" onClick={() => push('templates')} />
          <SettingRow icon="handshake" color="#4FD1C5" title="Deudas" subtitle={snap.debts.length ? (snap.debts.length === 1 ? '1 abierta' : `${snap.debts.length} abiertas`) : 'Me deben / debo'} onClick={() => push('debts')} />
          <SettingRow icon="heart" color="#FF6FA8" title="Lista de deseos" subtitle="Espera antes de comprar" onClick={() => push('wishlist')} />
        </div>
      </Section>

      <Section title="Plan">
        <div className="card flush">
          <SettingRow icon="briefcase" color="#B28DFF" title="Ingresos y trabajo" subtitle={INCOME_LABEL[s.incomeMode]} onClick={() => push('income')} />
          <SettingRow icon="piggy" color="#C6F24E" title="Ahorro y reparto" subtitle="Modo de reparto, redondeo, ingresos extra" onClick={() => push('saving')} />
          <SettingRow icon="repeat" color="#FF8A5B" title="Fijos y suscripciones" onClick={() => push('recurring')} />
        </div>
      </Section>

      <Section title="App">
        <div className="card flush">
          <SettingRow icon="bell" color="#FFB020" title="Recordatorios" subtitle={s.remindersEnabled ? 'Activados' : 'Desactivados'} onClick={() => push('reminders')} />
          <SettingRow icon="sun-moon" color="#A0A7B4" title="Apariencia y vibración" onClick={() => push('appearance')} />
          <SettingRow icon="lock" color="#14161A" title="Bloqueo" subtitle={s.lockEnabled ? (s.passkeyId ? 'PIN y Face ID' : 'PIN') : 'Desactivado'} onClick={() => push('lock')} />
        </div>
      </Section>

      <Section title="Datos">
        <div className="card flush">
          <SettingRow icon="shield" color="#8AD36B" title="Copia de seguridad" subtitle={lastBackup === null ? 'Aún no has guardado ninguna' : lastBackup === 0 ? 'Última: hoy' : `Última: hace ${pluralDays(lastBackup)}`} onClick={() => push('backup')} />
          <SettingRow icon="trash" color="#A0A7B4" title="Papelera" onClick={() => push('trash')} />
          <SettingRow icon="gauge" color="#7C9CFF" title="Diagnóstico del iPhone" subtitle="Almacenamiento, modo app…" onClick={() => push('diagnostics')} />
          {!isStandalone() && <SettingRow icon="download" color="#FFB020" title="Instalar en la pantalla de inicio" onClick={() => openSheet((c) => <InstallSheet close={c} />)} />}
        </div>
      </Section>

      <Section title="Próximamente">
        <div className="card flush">
          <SettingRow icon="laptop" title="Autónomo" subtitle="Facturas, IVA, IRPF y hucha de impuestos" onClick={() => push('freelance')} />
        </div>
      </Section>

      <Section title="Peligro">
        <div className="card flush">
          <ListRow
            plain
            title={<span className="bad">Borrar todos los datos</span>}
            subtitle="Empieza de cero. Guarda antes una copia."
            onClick={() =>
              openSheet((c) => (
                <ConfirmSheet
                  close={c}
                  title="¿Borrar todo?"
                  body="Se borran cuentas, movimientos, metas y ajustes de este iPhone. No se puede deshacer salvo que tengas una copia."
                  confirm="Borrar todo"
                  danger
                  onConfirm={async () => {
                    await wipeAll()
                    location.reload()
                  }}
                />
              ))
            }
          />
        </div>
      </Section>
      <p className="tiny faint center" style={{ marginTop: 20 }}>
        Margen {__APP_VERSION__} · tus datos viven solo en este iPhone
      </p>
    </Page>
  )
}

const INCOME_LABEL: Record<IncomeMode, string> = { none: 'Sin ingresos fijos', fixed: 'Sueldo fijo', variable: 'Sueldo variable', freelance: 'Autónomo (variable)' }

// ============================================================
// Cuentas
// ============================================================

export function AccountsScreen() {
  const { ds, snap, openSheet } = useApp()
  const active = ds.accounts.filter((a) => !a.archived)
  const archived = ds.accounts.filter((a) => a.archived)
  return (
    <Page>
      <NavHeader
        title="Cuentas"
        right={
          <button className="icon-btn" onClick={() => openSheet((c) => <AccountEditor close={c} />, { tall: true })} aria-label="Nueva cuenta">
            <Icon name="plus" />
          </button>
        }
      />
      <div className="card flush">
        {active.map((a) => (
          <ListRow key={a.id} icon={<IconBubble name={a.icon} color={a.color} />} title={a.name} subtitle={ACCOUNT_TYPES.find((t) => t.value === a.type)?.label} trail={<Money cents={snap.byAccount.get(a.id) ?? 0} />} onClick={() => openSheet((c) => <AccountSheet close={c} accountId={a.id} />, { tall: true })} />
        ))}
        <ListRow plain title="Total" trail={<Money cents={snap.totals.total} />} />
      </div>
      {archived.length > 0 && (
        <Section title="Archivadas">
          <div className="card flush">
            {archived.map((a) => (
              <ListRow key={a.id} icon={<IconBubble name={a.icon} color="#A0A7B4" />} title={a.name} trail={<Money cents={snap.byAccount.get(a.id) ?? 0} />} onClick={() => openSheet((c) => <AccountEditor close={c} account={a} />, { tall: true })} />
            ))}
          </div>
        </Section>
      )}
      <p className="tiny faint" style={{ marginTop: 12 }}>
        Añade las que uses: cuenta de ahorro, hucha física, PayPal… Para pasar dinero de una a otra usa + → Mover.
      </p>
    </Page>
  )
}

const ACCOUNT_TYPES: { value: AccountType; label: string; icon: string }[] = [
  { value: 'cash', label: 'Efectivo', icon: 'banknote' },
  { value: 'card', label: 'Tarjeta / banco', icon: 'credit-card' },
  { value: 'savings', label: 'Ahorro', icon: 'piggy' },
  { value: 'other', label: 'Otra', icon: 'wallet' },
]

export function AccountSheet({ close, accountId }: { close: () => void; accountId: string }) {
  const { ds, snap, openSheet, toast } = useApp()
  const a = ds.accounts.find((x) => x.id === accountId)
  const balance = snap.byAccount.get(accountId) ?? 0
  const [counting, setCounting] = useState(false)
  const [text, setText] = useState(centsToKeypad(Math.max(0, balance)))
  if (!a) return null
  const recent = ds.transactions
    .filter((t) => t.accountId === accountId || t.toAccountId === accountId)
    .sort((x, y) => (x.date === y.date ? y.createdAt - x.createdAt : x.date < y.date ? 1 : -1))
    .slice(0, 8)
  return (
    <>
      <SheetHeader
        title={a.name}
        onClose={close}
        right={
          <button className="icon-btn" onClick={() => openSheet((c) => <AccountEditor close={c} account={a} />, { tall: true })} aria-label="Editar">
            <Icon name="pencil" />
          </button>
        }
      />
      <SheetBody>
        {counting ? (
          <div className="stack">
            <p className="small muted center">¿Cuánto tienes de verdad en {a.name.toLowerCase()}? Apunto un ajuste por la diferencia.</p>
            <AmountDisplay text={text} />
            <Keypad value={text} onChange={setText} />
            <Button
              variant="primary"
              block
              onClick={async () => {
                const actual = parseMoney(text || '0') ?? 0
                await adjustAccountTo(accountId, actual, balance)
                haptic('success')
                toast(actual === balance ? 'Cuadra perfecto' : `Ajustado: ${formatMoney(actual - balance, { sign: true })}`)
                setCounting(false)
              }}
            >
              Ajustar saldo
            </Button>
            <Button variant="ghost" block onClick={() => setCounting(false)}>
              Volver
            </Button>
          </div>
        ) : (
          <div className="stack">
            <div className="center">
              <IconBubble name={a.icon} color={a.color} size={52} />
              <div className="num" style={{ fontSize: 36, fontWeight: 700, marginTop: 6 }}>
                {formatMoney(balance)}
              </div>
            </div>
            <div className="row-flex">
              <Button block icon="calculator" onClick={() => setCounting(true)}>
                Cuadrar saldo
              </Button>
              <Button block icon="transfer" onClick={() => openSheet((c) => <TxEditor close={c} kind="transfer" />, { tall: true })}>
                Mover
              </Button>
            </div>
            <div className="card flush">
              {recent.length ? recent.map((t) => <TxRow key={t.id} tx={t} onClick={() => openSheet((c) => <TxEditor close={c} tx={t} />, { tall: true })} />) : <ListRow plain title="Sin movimientos todavía" />}
            </div>
          </div>
        )}
      </SheetBody>
    </>
  )
}

export function AccountEditor({ close, account }: { close: () => void; account?: Account }) {
  const { toast, snap } = useApp()
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? 'savings')
  const [initial, setInitial] = useState(account ? centsToKeypad(account.initialBalance) : '')
  const [icon, setIcon] = useState(account?.icon ?? 'piggy')
  const [color, setColor] = useState(account?.color ?? PALETTE[3])
  const [error, setError] = useState<string | null>(null)
  async function save() {
    if (!name.trim()) return setError('Ponle un nombre')
    const init = parseMoney(initial || '0')
    if (init === null) return setError('Importe no válido')
    await saveAccount({ ...(account ?? {}), name: name.trim(), type, initialBalance: init, icon, color })
    toast('Cuenta guardada')
    close()
  }
  return (
    <>
      <SheetHeader title={account ? 'Editar cuenta' : 'Nueva cuenta'} onClose={close} right={<button className="icon-btn" style={{ fontWeight: 600 }} onClick={save}>Guardar</button>} />
      <SheetBody>
        <div className="stack">
          <Field label="Nombre">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Cuenta de ahorro" maxLength={30} />
          </Field>
          <Field label="Tipo">
            <div className="chips wrap">
              {ACCOUNT_TYPES.map((t) => (
                <Chip
                  key={t.value}
                  icon={t.icon}
                  selected={type === t.value}
                  onClick={() => {
                    setType(t.value)
                    setIcon(t.icon)
                  }}
                >
                  {t.label}
                </Chip>
              ))}
            </div>
          </Field>
          <Field label={account ? 'Saldo inicial (cuando la creaste)' : 'Saldo actual'}>
            <input className="input money" inputMode="decimal" value={initial} onChange={(e) => setInitial(e.target.value)} placeholder="0 €" />
          </Field>
          {account && <p className="tiny faint">Para corregir el saldo de hoy usa «Cuadrar saldo»: así no se altera tu historial.</p>}
          <IconColorPicker icon={icon} color={color} onIcon={setIcon} onColor={setColor} />
          {error && <div className="error-text">{error}</div>}
          <Button variant="primary" block onClick={save}>
            Guardar
          </Button>
          {account && (
            <>
              <Button
                block
                onClick={async () => {
                  await saveAccount({ ...account, archived: !account.archived })
                  toast(account.archived ? 'Cuenta recuperada' : 'Cuenta archivada')
                  close()
                }}
              >
                {account.archived ? 'Recuperar' : 'Archivar'}
              </Button>
              <Button
                variant="danger"
                block
                onClick={async () => {
                  if ((snap.byAccount.get(account.id) ?? 0) !== 0 && !(await deleteAccount(account.id))) return setError('Tiene movimientos: archívala en vez de borrarla.')
                  if (await deleteAccount(account.id)) {
                    toast('Cuenta borrada')
                    close()
                  } else setError('Tiene movimientos: archívala en vez de borrarla.')
                }}
              >
                Borrar
              </Button>
            </>
          )}
        </div>
      </SheetBody>
    </>
  )
}

function IconColorPicker({ icon, color, onIcon, onColor }: { icon: string; color: string; onIcon: (s: string) => void; onColor: (s: string) => void }) {
  return (
    <>
      <Field label="Icono">
        <div className="chips two-rows">
          {PICKABLE_ICONS.map((i) => (
            <button key={i} className="chip no-icon" aria-pressed={icon === i} onClick={() => onIcon(i)} style={{ padding: '0 10px' }} aria-label={i}>
              <Icon name={i} size={20} />
            </button>
          ))}
        </div>
      </Field>
      <Field label="Color">
        <div className="row-flex" style={{ gap: 10, flexWrap: 'wrap' }}>
          {PALETTE.map((c) => (
            <button key={c} onClick={() => onColor(c)} aria-label={c} style={{ width: 34, height: 34, borderRadius: '50%', background: c, border: color === c ? '3px solid var(--text)' : '3px solid transparent' }} />
          ))}
        </div>
      </Field>
    </>
  )
}

// ============================================================
// Categorías
// ============================================================

const KINDS: { value: CategoryKind; label: string }[] = [
  { value: 'essential', label: 'Esencial' },
  { value: 'variable', label: 'Variable' },
  { value: 'leisure', label: 'Ocio' },
]

export function CategoriesScreen() {
  const { ds, openSheet } = useApp()
  return (
    <Page>
      <NavHeader
        title="Categorías"
        right={
          <button className="icon-btn" onClick={() => openSheet((c) => <CategoryEditor close={c} />, { tall: true })} aria-label="Nueva categoría">
            <Icon name="plus" />
          </button>
        }
      />
      <p className="small muted" style={{ marginBottom: 10 }}>
        «Esencial» le dice a Margen que no te proponga recortarla; «Ocio» es lo primero que mira cuando quieres ahorrar.
      </p>
      <div className="card flush">
        {ds.categories.map((c) => (
          <ListRow
            key={c.id}
            icon={<IconBubble name={c.icon} color={c.archived ? '#A0A7B4' : c.color} />}
            title={c.name}
            subtitle={KINDS.find((k) => k.value === c.kind)?.label + (c.monthlyBudget ? ` · tope ${formatMoney(c.monthlyBudget, { decimals: 'none' })}` : '') + (c.archived ? ' · oculta' : '')}
            onClick={() => openSheet((cl) => <CategoryEditor close={cl} category={c} />, { tall: true })}
            chevron
          />
        ))}
      </div>
    </Page>
  )
}

function CategoryEditor({ close, category }: { close: () => void; category?: Category }) {
  const { toast } = useApp()
  const [name, setName] = useState(category?.name ?? '')
  const [kind, setKind] = useState<CategoryKind>(category?.kind ?? 'variable')
  const [icon, setIcon] = useState(category?.icon ?? 'tag')
  const [color, setColor] = useState(category?.color ?? PALETTE[0])
  const [budget, setBudget] = useState(category?.monthlyBudget ? centsToKeypad(category.monthlyBudget) : '')
  const [error, setError] = useState<string | null>(null)
  async function save() {
    if (!name.trim()) return setError('Ponle un nombre')
    await saveCategory({ ...(category ?? {}), name: name.trim(), kind, icon, color, monthlyBudget: budget ? parseMoney(budget) || null : null })
    toast('Categoría guardada')
    close()
  }
  return (
    <>
      <SheetHeader title={category ? 'Editar categoría' : 'Nueva categoría'} onClose={close} right={<button className="icon-btn" style={{ fontWeight: 600 }} onClick={save}>Guardar</button>} />
      <SheetBody>
        <div className="stack">
          <Field label="Nombre">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} />
          </Field>
          <Field label="Tipo">
            <Segmented value={kind} onChange={setKind} options={KINDS} />
          </Field>
          <Field label="Tope al mes (opcional)">
            <input className="input money" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="Sin tope" />
          </Field>
          <IconColorPicker icon={icon} color={color} onIcon={setIcon} onColor={setColor} />
          {error && <div className="error-text">{error}</div>}
          <Button variant="primary" block onClick={save}>
            Guardar
          </Button>
          {category && (
            <Button
              block
              onClick={async () => {
                await saveCategory({ ...category, archived: !category.archived })
                toast(category.archived ? 'Visible otra vez' : 'Oculta: tus movimientos se conservan')
                close()
              }}
            >
              {category.archived ? 'Mostrar de nuevo' : 'Ocultar'}
            </Button>
          )}
        </div>
      </SheetBody>
    </>
  )
}

// ============================================================
// Gastos rápidos
// ============================================================

export function TemplatesScreen() {
  const { ds, openSheet } = useApp()
  return (
    <Page>
      <NavHeader
        title="Gastos rápidos"
        right={
          <button className="icon-btn" onClick={() => openSheet((c) => <TemplateEditor close={c} />, { tall: true })} aria-label="Nuevo">
            <Icon name="plus" />
          </button>
        }
      />
      <p className="small muted" style={{ marginBottom: 10 }}>
        Aparecen arriba al tocar + : un toque y queda apuntado.
      </p>
      {ds.templates.length === 0 ? (
        <Empty icon="zap" title="Sin gastos rápidos" body="Crea los que repites: café, metro, súper…" />
      ) : (
        <div className="card flush">
          {ds.templates.map((t) => {
            const c = ds.categories.find((x) => x.id === t.categoryId)
            return <ListRow key={t.id} icon={<IconBubble name={c?.icon ?? 'zap'} color={c?.color ?? '#C6F24E'} />} title={t.name} subtitle={c?.name} trail={<Money cents={t.amount} />} onClick={() => openSheet((cl) => <TemplateEditor close={cl} template={t} />, { tall: true })} />
          })}
        </div>
      )}
    </Page>
  )
}

function TemplateEditor({ close, template }: { close: () => void; template?: Template }) {
  const { ds, toast } = useApp()
  const [name, setName] = useState(template?.name ?? '')
  const [amount, setAmount] = useState(template ? centsToKeypad(template.amount) : '')
  const [categoryId, setCategoryId] = useState<string | null>(template?.categoryId ?? null)
  const [accountId, setAccountId] = useState<string | null>(template?.accountId ?? ds.accounts[0]?.id ?? null)
  const [error, setError] = useState<string | null>(null)
  async function save() {
    const cents = parseMoney(amount) ?? 0
    if (!name.trim() || cents <= 0) return setError('Nombre e importe')
    if (!categoryId) return setError('Elige una categoría')
    await saveTemplate({ ...(template ?? {}), name: name.trim(), amount: cents, categoryId, accountId })
    toast('Guardado')
    close()
  }
  return (
    <>
      <SheetHeader title={template ? 'Editar' : 'Nuevo gasto rápido'} onClose={close} />
      <SheetBody>
        <div className="stack">
          <Field label="Nombre">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Café" maxLength={24} />
          </Field>
          <Field label="Importe">
            <input className="input money" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="1,80 €" />
          </Field>
          <Field label="Categoría">
            <div className="chips two-rows">
              {ds.categories
                .filter((c) => !c.archived)
                .map((c) => (
                  <Chip key={c.id} icon={c.icon} color={c.color} selected={categoryId === c.id} onClick={() => setCategoryId(c.id)}>
                    {c.name}
                  </Chip>
                ))}
            </div>
          </Field>
          <Field label="Cuenta">
            <div className="chips">
              {ds.accounts
                .filter((a) => !a.archived)
                .map((a) => (
                  <Chip key={a.id} icon={a.icon} color={a.color} selected={accountId === a.id} onClick={() => setAccountId(a.id)}>
                    {a.name}
                  </Chip>
                ))}
            </div>
          </Field>
          {error && <div className="error-text">{error}</div>}
          <Button variant="primary" block onClick={save}>
            Guardar
          </Button>
          {template && (
            <Button
              variant="danger"
              block
              onClick={async () => {
                await db.templates.delete(template.id)
                close()
              }}
            >
              Borrar
            </Button>
          )}
        </div>
      </SheetBody>
    </>
  )
}

// ============================================================
// Deudas
// ============================================================

export function DebtsScreen() {
  const { ds, snap, openSheet } = useApp()
  const closed = ds.debts.filter((d) => d.closed)
  const theyOwe = snap.debts.filter((d) => d.debt.direction === 'theyOwe')
  const iOwe = snap.debts.filter((d) => d.debt.direction === 'iOwe')
  const row = (d: (typeof snap.debts)[number]) => (
    <ListRow
      key={d.debt.id}
      icon={<IconBubble name="handshake" color={d.debt.direction === 'theyOwe' ? '#C6F24E' : '#FF8A5B'} />}
      title={d.debt.person}
      subtitle={d.debt.note || (d.outstanding <= 0 ? 'Saldada' : undefined)}
      trail={<Money cents={d.outstanding} className={d.outstanding <= 0 ? 'faint' : ''} />}
      onClick={() => openSheet((c) => <DebtSheet close={c} debtId={d.debt.id} />)}
    />
  )
  return (
    <Page>
      <NavHeader
        title="Deudas"
        right={
          <button className="icon-btn" onClick={() => openSheet((c) => <NewDebtSheet close={c} />, { tall: true })} aria-label="Nueva">
            <Icon name="plus" />
          </button>
        }
      />
      <p className="small muted" style={{ marginBottom: 10 }}>
        Prestar o pedir dinero no es un gasto ni un ingreso: el dinero sale o entra de tu cuenta, pero queda anotado quién lo debe.
      </p>
      {snap.debts.length === 0 && <Empty icon="handshake" title="Nadie te debe nada" body="Ni tú a nadie." />}
      {theyOwe.length > 0 && (
        <Section title="Me deben">
          <div className="card flush">{theyOwe.map(row)}</div>
        </Section>
      )}
      {iOwe.length > 0 && (
        <Section title="Debo">
          <div className="card flush">{iOwe.map(row)}</div>
        </Section>
      )}
      {closed.length > 0 && (
        <Section title="Cerradas">
          <div className="card flush">
            {closed.map((d) => (
              <ListRow key={d.id} plain title={d.person} subtitle={d.note} trail={<button className="link" onClick={() => closeDebt(d.id, false)}>Reabrir</button>} />
            ))}
          </div>
        </Section>
      )}
    </Page>
  )
}

function NewDebtSheet({ close }: { close: () => void }) {
  const { ds, toast } = useApp()
  const [direction, setDirection] = useState<DebtDirection>('theyOwe')
  const [person, setPerson] = useState('')
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState(ds.accounts[0]?.id ?? '')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <SheetHeader title="Nueva deuda" onClose={close} />
      <SheetBody>
        <div className="stack">
          <Segmented
            value={direction}
            onChange={setDirection}
            options={[
              { value: 'theyOwe', label: 'Presto yo' },
              { value: 'iOwe', label: 'Me prestan' },
            ]}
          />
          <Field label={direction === 'theyOwe' ? '¿A quién?' : '¿Quién?'}>
            <input className="input" value={person} onChange={(e) => setPerson(e.target.value)} maxLength={30} />
          </Field>
          <Field label="Importe">
            <input className="input money" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="20 €" />
          </Field>
          <Field label={direction === 'theyOwe' ? 'Sale de' : 'Entra en'}>
            <div className="chips">
              {ds.accounts
                .filter((a) => !a.archived)
                .map((a) => (
                  <Chip key={a.id} icon={a.icon} color={a.color} selected={accountId === a.id} onClick={() => setAccountId(a.id)}>
                    {a.name}
                  </Chip>
                ))}
            </div>
          </Field>
          <Field label="Nota">
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} />
          </Field>
          {error && <div className="error-text">{error}</div>}
          <Button
            variant="primary"
            block
            onClick={async () => {
              const cents = parseMoney(amount) ?? 0
              if (!person.trim() || cents <= 0) return setError('Persona e importe')
              await addDebt({ person: person.trim(), direction, amount: cents, accountId, note })
              toast('Deuda anotada')
              close()
            }}
          >
            Guardar
          </Button>
        </div>
      </SheetBody>
    </>
  )
}

function DebtSheet({ close, debtId }: { close: () => void; debtId: string }) {
  const { ds, snap, toast } = useApp()
  const d = snap.debts.find((x) => x.debt.id === debtId)
  const [text, setText] = useState(d ? centsToKeypad(Math.max(0, d.outstanding)) : '')
  const [accountId, setAccountId] = useState(ds.accounts[0]?.id ?? '')
  if (!d) return null
  const theyOwe = d.debt.direction === 'theyOwe'
  return (
    <>
      <SheetHeader title={d.debt.person} onClose={close} />
      <SheetBody>
        <div className="stack">
          <p className="center muted">{theyOwe ? `Te debe ${formatMoney(d.outstanding)}` : `Le debes ${formatMoney(d.outstanding)}`}</p>
          <AmountDisplay text={text} />
          <div className="chips">
            {ds.accounts
              .filter((a) => !a.archived)
              .map((a) => (
                <Chip key={a.id} icon={a.icon} color={a.color} selected={accountId === a.id} onClick={() => setAccountId(a.id)}>
                  {a.name}
                </Chip>
              ))}
          </div>
          <Keypad value={text} onChange={setText} />
          <Button
            variant="primary"
            block
            onClick={async () => {
              const cents = parseMoney(text || '0') ?? 0
              if (cents <= 0) return
              await addDebtPayment(debtId, cents, accountId)
              if (cents >= d.outstanding) await closeDebt(debtId)
              haptic('success')
              toast(cents >= d.outstanding ? 'Deuda saldada' : 'Devolución apuntada')
              close()
            }}
          >
            {theyOwe ? 'Me ha devuelto' : 'He devuelto'}
          </Button>
          <Button
            variant="ghost"
            block
            onClick={async () => {
              await closeDebt(debtId)
              toast('Cerrada')
              close()
            }}
          >
            Cerrar sin movimiento
          </Button>
        </div>
      </SheetBody>
    </>
  )
}

// ============================================================
// Lista de deseos
// ============================================================

export function WishlistScreen() {
  const { ds, snap, today, openSheet } = useApp()
  const waiting = snap.wishes
  const done = ds.wishlist.filter((w) => w.status !== 'waiting')
  return (
    <Page>
      <NavHeader
        title="Lista de deseos"
        right={
          <button className="icon-btn" onClick={() => openSheet((c) => <WishEditor close={c} />)} aria-label="Nuevo">
            <Icon name="plus" />
          </button>
        }
      />
      <p className="small muted" style={{ marginBottom: 10 }}>
        Apunta lo que te apetece comprar y espera unos días. Si sigues queriéndolo, te digo si cabe en tu margen y qué retrasa.
      </p>
      {waiting.length === 0 && <Empty icon="heart" title="Nada en espera" />}
      <div className="stack">
        {waiting.map((w) => {
          const aff = affordability(w.item.price, snap.plan.untilPeriodEnd, snap.capacity.capacity, today)
          return (
            <div key={w.item.id} className="card">
              <div className="spread">
                <div className="grow">
                  <div style={{ fontWeight: 600 }}>{w.item.name}</div>
                  <div className="tiny muted">{w.ready ? 'Ya pasó la espera' : `Espera hasta el ${formatShort(w.readyAt, today)}`}</div>
                </div>
                <Money cents={w.item.price} />
              </div>
              <p className="small" style={{ marginTop: 8 }}>
                {aff.now ? <span className="accent">Cabe en lo que te queda este mes.</span> : aff.date ? <>Podrías comprarlo hacia el {formatLong(aff.date, today)} sin tocar tus metas.</> : <span className="warn">Ahora mismo no te sobra para esto.</span>}
              </p>
              <div className="row-flex" style={{ marginTop: 10 }}>
                <Button
                  small
                  variant={w.ready ? 'primary' : 'secondary'}
                  onClick={() =>
                    openSheet((c) => (
                      <TxEditor
                        close={() => {
                          saveWish({ ...w.item, status: 'bought' })
                          c()
                        }}
                        presetAmount={w.item.price}
                      />
                    ), { tall: true })
                  }
                >
                  Lo compro
                </Button>
                <Button small onClick={() => saveWish({ ...w.item, status: 'discarded' })}>
                  Ya no lo quiero
                </Button>
              </div>
            </div>
          )
        })}
      </div>
      {done.length > 0 && (
        <Section title="Decididos">
          <div className="card flush">
            {done.map((w) => (
              <ListRow key={w.id} plain title={w.name} subtitle={w.status === 'bought' ? 'Comprado' : 'Descartado'} trail={<Money cents={w.price} className="faint" />} />
            ))}
          </div>
          {done.some((w) => w.status === 'discarded') && (
            <p className="small accent" style={{ padding: '0 4px' }}>
              Has evitado gastar {formatMoney(done.filter((w) => w.status === 'discarded').reduce((a, w) => a + w.price, 0))} esperando.
            </p>
          )}
        </Section>
      )}
    </Page>
  )
}

function WishEditor({ close, item }: { close: () => void; item?: WishItem }) {
  const { toast } = useApp()
  const [name, setName] = useState(item?.name ?? '')
  const [price, setPrice] = useState(item ? centsToKeypad(item.price) : '')
  const [days, setDays] = useState(item?.waitDays ?? 2)
  return (
    <>
      <SheetHeader title="Quiero comprar…" onClose={close} />
      <SheetBody>
        <div className="stack">
          <Field label="Qué">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
          </Field>
          <Field label="Precio">
            <input className="input money" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <Field label="Esperar">
            <div className="chips wrap">
              {[1, 2, 7, 30].map((d) => (
                <Chip key={d} selected={days === d} onClick={() => setDays(d)}>
                  {d === 1 ? '24 h' : pluralDays(d)}
                </Chip>
              ))}
            </div>
          </Field>
          <Button
            variant="primary"
            block
            onClick={async () => {
              const p = parseMoney(price) ?? 0
              if (!name.trim() || p <= 0) return
              await saveWish({ ...(item ?? {}), name: name.trim(), price: p, waitDays: days })
              toast('A la lista')
              close()
            }}
          >
            Guardar
          </Button>
        </div>
      </SheetBody>
    </>
  )
}

// ============================================================
// Ingresos y trabajo
// ============================================================

export function IncomeScreen() {
  const { ds, today, toast } = useApp()
  const s = ds.settings
  const [mode, setMode] = useState<IncomeMode>(s.incomeMode)
  const [amount, setAmount] = useState(s.incomeAmount ? centsToKeypad(s.incomeAmount) : '')
  const [payDay, setPayDay] = useState(s.incomePayDay)
  const [monthStart, setMonthStart] = useState(s.monthStartDay)
  const [until, setUntil] = useState(s.planUntil ?? addDays(today, 120))
  const history = earnedIncomeHistory(ds, today)
  const estimate = conservativeIncome(history)

  async function save() {
    await updateSettings({ incomeMode: mode, incomeAmount: parseMoney(amount || '0') ?? 0, incomePayDay: payDay, monthStartDay: monthStart, planUntil: mode === 'none' ? until : s.planUntil })
    toast('Guardado')
  }

  return (
    <Page>
      <NavHeader title="Ingresos y trabajo" right={<button className="icon-btn" style={{ fontWeight: 600 }} onClick={save}>Guardar</button>} />
      <div className="stack">
        <div className="chips wrap">
          {(['none', 'fixed', 'variable', 'freelance'] as IncomeMode[]).map((m) => (
            <Chip key={m} selected={mode === m} onClick={() => setMode(m)}>
              {INCOME_LABEL[m]}
            </Chip>
          ))}
        </div>
        {mode === 'none' && (
          <div className="card stack">
            <p className="small muted">Sin ingresos fijos, Margen reparte tu dinero libre para que dure hasta la fecha que elijas. Los regalos y el dinero que recibas se suman al apuntarlos.</p>
            <Field label="Mi dinero debe durar hasta">
              <input className="input" type="date" value={until} min={today} onChange={(e) => e.target.value && setUntil(e.target.value)} />
            </Field>
            <p className="tiny faint">¿Te dan una paga o beca cada mes? Añádela en Fijos como ingreso.</p>
          </div>
        )}
        {mode !== 'none' && (
          <div className="card stack">
            <Field label={mode === 'fixed' ? 'Sueldo neto al mes' : 'Lo que sueles ganar al mes (aprox.)'}>
              <input className="input money" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="1.200 €" />
            </Field>
            <Field label="Día de cobro">
              <input className="input" type="number" min={1} max={31} value={payDay} onChange={(e) => setPayDay(Math.min(31, Math.max(1, Number(e.target.value) || 1)))} />
            </Field>
            {mode !== 'fixed' && (
              <p className="small muted">
                Con ingresos variables planifico con una cifra prudente: lo menor entre el 85 % de tu media y tu peor cuarto de meses.{' '}
                {estimate !== null ? (
                  <>
                    Con tus últimos {history.length} meses: <strong>{formatMoney(estimate)}</strong>.
                  </>
                ) : (
                  'Hasta tener 2 meses de cobros uso la cifra que pongas aquí.'
                )}
              </p>
            )}
            <p className="tiny faint">Cuando cobres, apúntalo con + → Ingreso → Salario{mode === 'freelance' ? ' o Autónomo' : ''}.</p>
          </div>
        )}
        <div className="card stack">
          <Field label="Mi mes empieza el día">
            <input className="input" type="number" min={1} max={28} value={monthStart} onChange={(e) => setMonthStart(Math.min(28, Math.max(1, Number(e.target.value) || 1)))} />
          </Field>
          {mode !== 'none' && payDay !== monthStart && payDay <= 28 && (
            <Button small onClick={() => setMonthStart(payDay)}>
              Empezar el mes el día que cobro ({payDay})
            </Button>
          )}
          <p className="tiny faint">Si cobras el 25, empezar el mes el 25 hace que cada mes vaya de nómina a nómina.</p>
        </div>
        <Button variant="primary" block onClick={save}>
          Guardar
        </Button>
      </div>
    </Page>
  )
}

// ============================================================
// Ahorro y reparto
// ============================================================

export function SavingScreen() {
  const { ds, snap } = useApp()
  const s = ds.settings
  const goals = snap.goals.filter((g) => g.goal.status === 'active')
  return (
    <Page>
      <NavHeader title="Ahorro y reparto" />
      <Section title="Cómo repartir entre metas">
        <div className="card stack">
          <Segmented
            value={s.allocationMode}
            onChange={(v) => updateSettings({ allocationMode: v })}
            options={[
              { value: 'manual', label: 'Manual' },
              { value: 'cascade', label: 'Prioridad' },
              { value: 'proportional', label: 'Proporción' },
            ]}
          />
          <p className="small muted">
            {s.allocationMode === 'manual'
              ? 'Tú decides cuánto va a cada meta cada vez que repartes.'
              : s.allocationMode === 'cascade'
                ? 'Primero cubre lo de este mes de cada meta, en orden de prioridad; lo que sobre va a la más importante.'
                : 'Reparte en proporción a lo que le falta a cada meta.'}{' '}
            Puedes cambiarlo también al repartir.
          </p>
        </div>
      </Section>
      <Section title="Cuando cobres más de lo previsto">
        <div className="card stack">
          <div className="spread">
            <span>Proponer apartar</span>
            <strong className="num">{s.surplusToGoalsPct} %</strong>
          </div>
          <input type="range" min={0} max={100} step={5} value={s.surplusToGoalsPct} onChange={(e) => updateSettings({ surplusToGoalsPct: Number(e.target.value) })} aria-label="Porcentaje del extra para metas" />
          <p className="tiny faint">Solo es una propuesta: te aviso y decides tú.</p>
        </div>
      </Section>
      <Section title="Redondeo al ahorro">
        <div className="card stack">
          <div className="spread">
            <div>
              <div style={{ fontWeight: 500 }}>Redondear cada gasto al euro</div>
              <div className="tiny faint">Un café de 2,30 € aparta 0,70 € en tu meta</div>
            </div>
            <Switch checked={s.roundUpEnabled} onChange={(v) => updateSettings({ roundUpEnabled: v, roundUpGoalId: s.roundUpGoalId ?? goals[0]?.goal.id ?? null })} label="Redondeo" />
          </div>
          {s.roundUpEnabled && (
            <div className="chips">
              {goals.map((g) => (
                <Chip key={g.goal.id} icon={g.goal.icon} color={g.goal.color} selected={s.roundUpGoalId === g.goal.id} onClick={() => updateSettings({ roundUpGoalId: g.goal.id })}>
                  {g.goal.name}
                </Chip>
              ))}
            </div>
          )}
        </div>
      </Section>
    </Page>
  )
}

// ============================================================
// Recordatorios
// ============================================================

export function RemindersScreen() {
  const { ds } = useApp()
  const s = ds.settings
  const [perm, setPerm] = useState<string>(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported')
  return (
    <Page>
      <NavHeader title="Recordatorios" />
      <div className="card flush">
        <ToggleRow title="Recordatorios" subtitle="Avisos dentro de la app al abrirla" checked={s.remindersEnabled} onChange={(v) => updateSettings({ remindersEnabled: v })} />
      </div>
      {s.remindersEnabled && (
        <Section title="Qué recordar">
          <div className="card stack">
            <Field label={`Si llevo días sin apuntar (${s.reminderLogDays})`}>
              <input type="range" min={1} max={14} value={s.reminderLogDays} onChange={(e) => updateSettings({ reminderLogDays: Number(e.target.value) })} />
            </Field>
            <div className="spread">
              <span>Cobros de los próximos días</span>
              <Switch checked={s.reminderUpcoming} onChange={(v) => updateSettings({ reminderUpcoming: v })} label="Cobros próximos" />
            </div>
          </div>
        </Section>
      )}
      <Section title="Copia de seguridad">
        <div className="card stack">
          <Field label={s.reminderBackupDays ? `Recordarme cada ${pluralDays(s.reminderBackupDays)}` : 'No recordarme'}>
            <input type="range" min={0} max={60} step={1} value={s.reminderBackupDays} onChange={(e) => updateSettings({ reminderBackupDays: Number(e.target.value) })} />
          </Field>
          <p className="tiny faint">Recomendado: cada 14 días. 0 = nunca.</p>
        </div>
      </Section>
      <Section title="Número en el icono">
        <div className="card stack">
          <div className="spread">
            <div>
              <div style={{ fontWeight: 500 }}>Mostrar avisos en el icono</div>
              <div className="tiny faint">Necesita permiso de notificaciones (no te enviaré notificaciones).</div>
            </div>
            <Switch
              checked={s.badgeEnabled && perm === 'granted'}
              onChange={async (v) => {
                if (v && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
                  const p = await Notification.requestPermission()
                  setPerm(p)
                  if (p !== 'granted') return
                }
                await updateSettings({ badgeEnabled: v })
              }}
              label="Número en el icono"
            />
          </div>
          {perm === 'denied' && <p className="tiny warn">Permiso denegado. Actívalo en Ajustes del iPhone → Notificaciones → Margen.</p>}
          {perm === 'unsupported' && <p className="tiny faint">Disponible cuando abres Margen desde la pantalla de inicio.</p>}
        </div>
      </Section>
    </Page>
  )
}

// ============================================================
// Apariencia
// ============================================================

export function AppearanceScreen() {
  const { ds } = useApp()
  const s = ds.settings
  return (
    <Page>
      <NavHeader title="Apariencia" />
      <Section title="Tema">
        <Segmented
          value={s.theme}
          onChange={(v) => updateSettings({ theme: v })}
          options={[
            { value: 'system', label: 'Automático' },
            { value: 'light', label: 'Claro' },
            { value: 'dark', label: 'Oscuro' },
          ]}
        />
      </Section>
      <Section title="Vibración">
        <div className="card flush">
          <ToggleRow title="Vibrar al guardar y en avisos" subtitle="Vibración suave del sistema" checked={s.hapticsEnabled} onChange={(v) => updateSettings({ hapticsEnabled: v })} />
        </div>
      </Section>
      <p className="tiny faint" style={{ marginTop: 12 }}>
        Las animaciones se reducen solas si activas «Reducir movimiento» en el iPhone.
      </p>
    </Page>
  )
}

// ============================================================
// Bloqueo
// ============================================================

export function LockSettingsScreen() {
  const { ds, toast } = useApp()
  const s = ds.settings
  const [step, setStep] = useState<'idle' | 'pin1' | 'pin2'>('idle')
  const [pin1, setPin1] = useState('')
  const [pin, setPin] = useState('')
  const [canPasskey, setCanPasskey] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    passkeyAvailable().then(setCanPasskey)
  }, [])

  async function onPin(v: string) {
    setPin(v)
    if (v.length < 4) return
    if (step === 'pin1') {
      setPin1(v)
      setPin('')
      setStep('pin2')
    } else if (step === 'pin2') {
      if (v !== pin1) {
        setError('No coinciden. Empieza otra vez.')
        haptic('warning')
        setPin('')
        setStep('pin1')
        return
      }
      const { hash, salt } = await hashPin(v)
      await updateSettings({ lockEnabled: true, pinHash: hash, pinSalt: salt })
      haptic('success')
      toast('Bloqueo activado')
      setStep('idle')
      setPin('')
    }
  }

  if (step !== 'idle') {
    return (
      <Page noTabbar>
        <NavHeader title="PIN" onBack={() => setStep('idle')} />
        <p className="center" style={{ fontWeight: 600, marginTop: 20 }}>
          {step === 'pin1' ? 'Elige un PIN de 4 cifras' : 'Repítelo'}
        </p>
        {error && <p className="center error-text">{error}</p>}
        <PinPad value={pin} onChange={onPin} />
      </Page>
    )
  }

  return (
    <Page>
      <NavHeader title="Bloqueo" />
      <div className="card flush">
        <ToggleRow
          title="Pedir PIN al abrir"
          subtitle="También al volver tras 1 minuto fuera"
          checked={s.lockEnabled}
          onChange={async (v) => {
            if (v) {
              setError(null)
              setStep('pin1')
            } else {
              await updateSettings({ lockEnabled: false, pinHash: null, pinSalt: null, passkeyId: null })
              toast('Bloqueo desactivado')
            }
          }}
        />
        {s.lockEnabled && canPasskey && (
          <ToggleRow
            title="Face ID / Touch ID"
            subtitle="Con una llave de acceso guardada en tu iPhone"
            checked={!!s.passkeyId}
            onChange={async (v) => {
              if (!v) return updateSettings({ passkeyId: null })
              const id = await createPasskey()
              if (id) {
                await updateSettings({ passkeyId: id })
                toast('Face ID activado')
              } else toast('No se ha podido activar')
            }}
          />
        )}
      </div>
      <p className="tiny faint" style={{ marginTop: 12 }}>
        El bloqueo evita que alguien con tu iPhone desbloqueado vea tus cuentas. Si olvidas el PIN, tendrás que borrar los datos de Safari y restaurar una copia.
      </p>
    </Page>
  )
}

export function PinPad({ value, onChange, dark }: { value: string; onChange: (v: string) => void; dark?: boolean }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back']
  return (
    <div style={{ maxWidth: 300, margin: '0 auto', width: '100%' }}>
      <div className="pin-dots" aria-label={`${value.length} de 4`}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={i < value.length ? 'on' : ''} />
        ))}
      </div>
      <div className="keypad">
        {keys.map((k, i) =>
          k === '' ? (
            <span key={i} />
          ) : (
            <button
              key={i}
              className="key"
              style={dark ? { background: '#1C1F24', borderColor: '#262A30', color: '#F4F5F7', height: 64, borderRadius: 32 } : { height: 64, borderRadius: 32 }}
              aria-label={k === 'back' ? 'Borrar' : k}
              onClick={() => {
                haptic('light')
                if (k === 'back') onChange(value.slice(0, -1))
                else if (value.length < 4) onChange(value + k)
              }}
            >
              {k === 'back' ? <Icon name="delete" /> : k}
            </button>
          ),
        )}
      </div>
    </div>
  )
}

// ============================================================
// Copia de seguridad
// ============================================================

export function BackupScreen() {
  const { ds, toast, openSheet } = useApp()
  const s = ds.settings
  const [withPassword, setWithPassword] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const last = s.lastBackupAt ? new Date(s.lastBackupAt) : null

  async function save() {
    if (withPassword && password.length < 4) return toast('La contraseña debe tener al menos 4 caracteres')
    setBusy(true)
    try {
      const { text, filename } = await serializeBackup(withPassword ? password : undefined)
      const r = await shareOrDownload(text, filename)
      if (r !== 'cancelled') {
        await markBackupDone()
        haptic('success')
        toast(r === 'shared' ? 'Copia lista. Guárdala en Archivos o iCloud Drive.' : 'Copia descargada')
      }
    } finally {
      setBusy(false)
    }
  }

  async function onFile(file: File) {
    const text = await file.text()
    try {
      const preview = await readBackup(text)
      openSheet((c) => <RestoreSheet close={c} preview={preview} />)
    } catch (e) {
      if (e instanceof BackupError && e.needsPassword) openSheet((c) => <PasswordSheet close={c} text={text} />)
      else toast((e as Error).message)
    }
  }

  return (
    <Page>
      <NavHeader title="Copia de seguridad" />
      <div className="banner" style={{ alignItems: 'flex-start' }}>
        <Icon name="shield-check" />
        <p className="small">
          Tus datos viven solo en este iPhone. iOS podría borrarlos si te quedas sin espacio o si borras los datos de Safari. Una copia en <strong>Archivos → iCloud Drive</strong> te
          protege: restaurarla tarda segundos.
        </p>
      </div>
      <Section title="Guardar copia">
        <div className="card stack">
          <KV label="Última copia" value={last ? `${formatShort(isoFromTimestamp(last.getTime()))}, ${last.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}` : 'Nunca'} />
          <div className="spread">
            <span>Proteger con contraseña</span>
            <Switch checked={withPassword} onChange={setWithPassword} label="Proteger con contraseña" />
          </div>
          {withPassword && (
            <>
              <input className="input" type="password" autoComplete="new-password" placeholder="Contraseña" value={password} onChange={(e) => setPassword(e.target.value)} />
              <p className="tiny warn">Si la olvidas, no se puede recuperar la copia.</p>
            </>
          )}
          <Button variant="primary" block icon="share" onClick={save} disabled={busy}>
            {busy ? 'Preparando…' : 'Guardar copia'}
          </Button>
          <p className="tiny faint">Se abre el menú Compartir: elige «Guardar en Archivos» → iCloud Drive.</p>
        </div>
      </Section>
      <Section title="Restaurar">
        <div className="card stack">
          <p className="small muted">Sustituye todos los datos de este iPhone por los de la copia.</p>
          <Button block icon="upload" onClick={() => fileRef.current?.click()}>
            Elegir archivo de copia
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) onFile(f)
              e.target.value = ''
            }}
          />
        </div>
      </Section>
      <Section title="Exportar">
        <Button
          block
          icon="download"
          onClick={async () => {
            const r = await shareOrDownload(transactionsCSV(ds), `margen-movimientos-${isoFromTimestamp(Date.now())}.csv`, 'text/csv')
            if (r !== 'cancelled') toast('CSV listo')
          }}
        >
          Exportar CSV
        </Button>
      </Section>
    </Page>
  )
}

function PasswordSheet({ close, text }: { close: () => void; text: string }) {
  const { openSheet } = useApp()
  const [pw, setPw] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <SheetHeader title="Copia protegida" onClose={close} />
      <SheetBody>
        <div className="stack">
          <input className="input" type="password" placeholder="Contraseña" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
          {error && <div className="error-text">{error}</div>}
          <Button
            variant="primary"
            block
            onClick={async () => {
              try {
                const preview = await readBackup(text, pw)
                close()
                openSheet((c) => <RestoreSheet close={c} preview={preview} />)
              } catch (e) {
                setError((e as Error).message)
              }
            }}
          >
            Abrir
          </Button>
        </div>
      </SheetBody>
    </>
  )
}

export function RestoreSheet({ close, preview, after }: { close: () => void; preview: BackupPreview; after?: () => void }) {
  const { toast } = useApp()
  return (
    <>
      <SheetHeader title="Restaurar copia" onClose={close} />
      <SheetBody>
        <div className="stack">
          <p>
            Copia del <strong>{formatShort(preview.exportedAt.slice(0, 10))}</strong>, {new Date(preview.exportedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}.
          </p>
          <div className="card">
            <KV label="Movimientos" value={preview.counts.transactions} />
            <KV label="Cuentas" value={preview.counts.accounts} />
            <KV label="Metas" value={preview.counts.goals} />
            <KV label="Fijos" value={preview.counts.recurring} />
          </div>
          <p className="small warn">Se sustituirán TODOS los datos actuales de este iPhone.</p>
          <Button
            variant="primary"
            block
            onClick={async () => {
              await restoreBackup(preview)
              haptic('success')
              toast('Copia restaurada')
              close()
              after?.()
            }}
          >
            Restaurar
          </Button>
        </div>
      </SheetBody>
    </>
  )
}

// ============================================================
// Papelera
// ============================================================

export function TrashScreen() {
  const { toast, openSheet } = useApp()
  const [items, setItems] = useState<Transaction[]>([])
  const load = () => db.transactions.filter((t) => !!t.deletedAt).toArray().then((l) => setItems(l.sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))))
  useEffect(() => {
    load()
  }, [])
  return (
    <Page>
      <NavHeader
        title="Papelera"
        right={
          items.length ? (
            <button
              className="icon-btn bad"
              onClick={() =>
                openSheet((c) => (
                  <ConfirmSheet
                    close={c}
                    title="¿Vaciar la papelera?"
                    body={`Se borran para siempre ${items.length} movimientos.`}
                    confirm="Vaciar"
                    danger
                    onConfirm={async () => {
                      await emptyTrash()
                      load()
                    }}
                  />
                ))
              }
            >
              Vaciar
            </button>
          ) : null
        }
      />
      <p className="small muted" style={{ marginBottom: 10 }}>
        Lo borrado se guarda 30 días. Toca para recuperarlo.
      </p>
      {items.length === 0 ? (
        <Empty icon="trash" title="Papelera vacía" />
      ) : (
        <div className="card flush">
          {items.map((t) => (
            <TxRow
              key={t.id}
              tx={t}
              onClick={async () => {
                await restoreTransaction(t.id)
                toast('Recuperado')
                load()
              }}
            />
          ))}
        </div>
      )}
    </Page>
  )
}

// ============================================================
// Diagnóstico
// ============================================================

export function DiagnosticsScreen() {
  const { ds, toast } = useApp()
  const [info, setInfo] = useState<Awaited<ReturnType<typeof storageInfo>> | null>(null)
  const [pk, setPk] = useState<boolean | null>(null)
  const [sw, setSw] = useState<string>('…')
  const refresh = () => {
    storageInfo().then(setInfo)
    passkeyAvailable().then(setPk)
    navigator.serviceWorker?.getRegistration().then((r) => setSw(r?.active ? 'Activo' : 'No'))
  }
  useEffect(refresh, [])
  const yes = (v: boolean | null | undefined, good = true) => (v === null || v === undefined ? <Badge tone="neutral">?</Badge> : v === good ? <Badge tone="ok">Sí</Badge> : <Badge tone="tight">No</Badge>)
  const counts = useMemo(() => ({ tx: ds.transactions.length, goals: ds.goals.length, rec: ds.recurring.length }), [ds])
  return (
    <Page>
      <NavHeader title="Diagnóstico" />
      <div className="card flush">
        <ListRow plain title="Abierta desde el icono" subtitle="Modo app de la pantalla de inicio" trail={yes(isStandalone())} />
        <ListRow plain title="Almacenamiento persistente" subtitle="iOS no debería borrarlo solo" trail={yes(info?.persisted)} />
        <ListRow plain title="Espacio usado" trail={<span className="num small">{formatBytes(info?.usage ?? null)}</span>} />
        <ListRow plain title="Espacio disponible" trail={<span className="num small">{formatBytes(info?.quota ?? null)}</span>} />
        <ListRow plain title="Funciona sin internet" subtitle="Service worker" trail={<span className="small">{sw}</span>} />
        <ListRow plain title="Face ID / Touch ID para web" trail={yes(pk)} />
        <ListRow plain title="Notificaciones" trail={<span className="small">{typeof Notification !== 'undefined' ? Notification.permission : 'no disponible'}</span>} />
        <ListRow plain title="Versión de iOS" trail={<span className="small">{iosVersion() ?? '—'}</span>} />
        <ListRow plain title="Dirección" subtitle={location.origin + location.pathname} />
        <ListRow plain title="Datos" trail={<span className="small">{counts.tx} mov. · {counts.goals} metas · {counts.rec} fijos</span>} />
      </div>
      <div className="stack" style={{ marginTop: 16 }}>
        <Button
          block
          onClick={async () => {
            const r = await requestPersistence()
            toast(r ? 'Almacenamiento persistente concedido' : r === false ? 'Safari no lo ha concedido (es normal en la pestaña; mejor desde el icono)' : 'No disponible')
            refresh()
          }}
        >
          Pedir almacenamiento persistente
        </Button>
        <Button block icon="vibrate" onClick={() => haptic('success')}>
          Probar vibración
        </Button>
      </div>
      <p className="tiny faint" style={{ marginTop: 12 }}>
        Aunque todo diga «Sí», guarda copias: es la única garantía total.
      </p>
    </Page>
  )
}

// ============================================================
// Autónomo (próximamente)
// ============================================================

export function FreelanceScreen() {
  return (
    <Page>
      <NavHeader title="Autónomo" />
      <Empty icon="laptop" title="Próximamente" body="Cuando trabajes por tu cuenta podrás apuntar facturas con IVA y retención, gastos deducibles, y Margen apartará solo una hucha para impuestos y cuota. Tu ingreso neto alimentará el mismo plan." />
      <div className="card small muted">
        Mientras tanto: elige «Autónomo (variable)» en Ingresos y trabajo, y apunta lo que cobres como ingreso de tipo Autónomo. El plan ya usa una estimación prudente.
      </div>
    </Page>
  )
}

