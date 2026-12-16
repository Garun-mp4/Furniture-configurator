import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Blocks,
  Box,
  ChartNoAxesCombined,
  CircleUserRound,
  Contact,
  Globe,
  House,
  Inbox,
  Layers,
  LogOut,
  Package,
  Palette,
  Plug,
  ReceiptText,
  Settings,
  UsersRound,
  Wallet,
} from 'lucide-react'
import { Account, NewCompany, SignIn, Team } from './Account'
import { Home, Setup } from './Setup'
import { Catalog } from './Catalog'
import { MediaLibrary } from './Uploads'
import { Domains } from './Domains'
import { Site } from './Site'
import { Billing } from './Billing'
import { Services } from './Services'
import { Privacy } from './Privacy'
import { Leads } from './Leads'
import { Reports, Connections } from './Reports'
import {
  api,
  appUrl,
  message,
  RequestError,
  roles,
  useAction,
  useQuery,
  type Dash,
  type Info,
  type Profile,
  type Workplace,
} from './api'
import { Sidebar, SectionNav, Brand, Feedback, Loading, Select } from './common'
import type { Draft } from './schema'
import { download } from '../core/storage'
import { OfficeGuide } from './Guide'
import { officeLessons } from './officeLessons'

const tabs: Record<string, [string, typeof House, string]> = {
  home: ['Обзор', House, 'oem'],
  setup: ['Настройка витрины', Settings, 'oe'],
  catalog: ['Каталог и цены', Package, 'oe'],
  media: ['Медиа и 3D', Box, 'oe'],
  site: ['Дизайн сайта', Blocks, 'oe'],
  domains: ['Подключение', Globe, 'o'],
  leads: ['Заявки', Inbox, 'om'],
  analytics: ['Аналитика', ChartNoAxesCombined, 'om'],
  connections: ['Уведомления', Plug, 'o'],
  billing: ['Подписка', Wallet, 'o'],
  services: ['Услуги', Palette, 'oe'],
  team: ['Команда', UsersRound, 'oem'],
  privacy: ['Мои данные', ReceiptText, 'o'],
  account: ['Мой аккаунт', CircleUserRound, 'oem'],
}
function leadHash(hash: string) {
  return /^#(?:ref-[a-f0-9]{8}|lead-[a-f0-9]{32}|new|late)$/.test(hash) ? hash : ''
}
export function Office({ info }: { info: Info }) {
  const me = useQuery<Profile>('team')
  if (me.error instanceof RequestError && me.error.status === 401)
    return (
      <SignIn
        info={info}
        done={() => {
          const params = new URLSearchParams(location.search)
          const company = params.get('company') || ''
          const ref = leadHash(location.hash)
          const target = params.get('tab') || ''
          history.replaceState(
            null,
            '',
            /^[a-f0-9]{32}$/.test(company) && Object.hasOwn(tabs, target)
              ? appUrl(company, target) + ref
              : !company && Object.hasOwn(tabs, target)
                ? '/app?tab=' + target
                : '/app',
          )
          location.reload()
        }}
      />
    )
  if (!me.data) return <Loading full error={me.error} retry={me.refresh} />
  const params = new URLSearchParams(location.search)
  const requested = params.get('company')
  const company = requested ? me.data.companies.find((c) => c.id === requested) : me.data.companies[0]
  if (requested && !company)
    return (
      <main className="pf-main pf-stack pf-narrow">
        <Brand />
        <h1>Нет доступа к этой компании</h1>
        <p>Проверьте аккаунт и действующие приглашения.</p>
        <a className="pf-btn" href="/app">
          К моим компаниям
        </a>
      </main>
    )
  if (!company || params.has('create'))
    return (
      <div className="pf-main pf-stack pf-narrow">
        <div className="pf-row between">
          <Brand />
          <div className="pf-row">
            {company && <a href={appUrl(company.id)}>Вернуться в кабинет</a>}
            <button
              onClick={() =>
                api('team/logout', {})
                  .then(() => location.reload())
                  .catch((e) => alert(message(e)))
              }
            >
              Выйти
            </button>
          </div>
        </div>
        <h1>Начало работы</h1>
        <p>
          Настройки сохраняются в черновике. Подтвердите контакты до публикации. Если вас пригласили в
          команду, примите приглашение в разделе аккаунта.
        </p>
        <NewCompany info={info} invited={!!me.data.invites.length && !params.has('create')} />
        <Account profile={me.data} reload={me.refresh} info={info} />
      </div>
    )
  return (
    <Workspace
      key={company.id}
      id={company.id}
      info={info}
      profile={me.data}
      refreshProfile={me.refresh}
    />
  )
}

function Workspace({
  id,
  info,
  profile,
  refreshProfile,
}: {
  id: string
  info: Info
  profile: Profile
  refreshProfile: () => void
}) {
  const path = 'team/' + id
  const { data, error, refresh } = useQuery<Dash>(path)
  const task = useAction()
  const [route, move] = useState(() => new URL(location.href))
  const tab = route.searchParams.get('tab') || 'home'
  const [draft, setDraft] = useState<Draft>()
  const [saveError, setError] = useState(''),
    [status, statusSet] = useState('')
  const state = useRef<{
    next?: Draft
    revision: number
    pending?: Promise<number>
    conflict: boolean
    timer?: number
  }>({ revision: 0, conflict: false }).current
  useEffect(() => {
    // Saving trims whitespace on the server. Replacing the live draft with that
    // same revision would eat the space when someone pauses between words.
    if (data && !state.next && !state.pending && data.company.revision > state.revision) {
      state.revision = data.company.revision
      setDraft(data.draft)
      state.conflict = false
    }
  }, [data])
  useEffect(() => {
    const exit = (e: BeforeUnloadEvent) => {
      if (state.next || state.pending) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', exit)
    return () => {
      clearTimeout(state.timer)
      window.removeEventListener('beforeunload', exit)
    }
  }, [])
  useEffect(() => {
    const back = () => move(new URL(location.href))
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])
  async function flush(): Promise<number> {
    clearTimeout(state.timer)
    if (state.conflict)
      throw new Error('В другой вкладке есть изменения. Скачайте черновик и обновите страницу.')
    if (state.pending) return state.pending
    if (!state.next) return state.revision
    const save = async () => {
      try {
        statusSet('Сохраняем…')
        while (state.next) {
          const current: Draft = state.next
          const r = await api<{ revision: number }>(
            path + '/draft',
            { revision: state.revision, draft: current },
            'PUT',
          )
          state.revision = r.revision
          if (state.next === current) state.next = undefined
        }
        setError('')
        statusSet('Черновик сохранён')
        refresh()
        return state.revision
      } catch (e) {
        state.conflict = e instanceof RequestError && e.status === 409
        setError(message(e))
        statusSet('Есть несохранённые изменения')
        throw e
      } finally {
        state.pending = undefined
      }
    }
    state.pending = save()
    return state.pending
  }
  function edit(patch: Partial<Draft>) {
    if (
      data &&
      !data.access.edit &&
      Object.keys(patch).some(
        (k) => !['phone', 'email', 'address', 'chat', 'secondChat', 'notify'].includes(k),
      )
    ) {
      setError(
        'Сейчас можно обновить контакты или снять сайт с публикации. Остальные изменения требуют активного доступа.',
      )
      return
    }
    const original = state.next || draft || data?.draft
    if (!original) return
    state.next = { ...original, ...patch }
    setDraft(state.next)
    statusSet('Есть изменения')
    clearTimeout(state.timer)
    state.timer = window.setTimeout(() => flush().catch(() => {}), 700)
  }
  function go(target: string, lead = '') {
    const [next, fragment] = target.split('#')
    if (!Object.hasOwn(tabs, next)) return
    const depth = lead && tab === 'leads' ? (history.state?.leadDepth ?? 0) + 1 : 0
    history.pushState(
      depth ? { leadDepth: depth } : null,
      '',
      appUrl(id, next) + (next === 'leads' ? leadHash(lead ? '#lead-' + lead : '#' + fragment) : ''),
    )
    move(new URL(location.href))
    window.scrollTo(0, 0)
    task.clear()
  }
  if (!data) return <Loading full error={error} retry={refresh} />
  const company = data.company
  // Older servers strip unrecognized section fields when saving a draft.
  if (
    ((!company.blockLayouts || !company.showcaseBlocks || !company.inlineEditing) &&
      (tab === 'site' || tab === 'domains')) ||
    typeof company.pageLive !== 'boolean'
  )
    return (
      <main className="pf-main pf-stack">
        <Brand />
        <h1>Сервер кабинета нужно обновить</h1>
        <p>
          Эта версия сервера не сохраняет макеты блоков. Откройте кабинет на обновлённом сервере, чтобы
          продолжить работу с черновиком.
        </p>
      </main>
    )
  const allowed = Object.entries(tabs).filter(([, v]) => v[2].includes(data.role[0]))
  const active = allowed.some(([k]) => k === tab) ? tab : 'home'
  const w: Workplace = {
    data,
    info,
    profile,
    path,
    draft: (draft || data.draft || { timezone: company.timezone }) as Draft,
    edit,
    refresh,
    go,
    run: task.run,
    busy: task.busy,
    flush,
    site: company.site,
  }
  const actions: Record<string, () => ReactNode> = {
    media: () => <MediaLibrary w={w} />,
    domains: () => <Domains w={w} />,
    site: () => <Site w={w} />,
    billing: () => <Billing w={w} />,
    services: () => <Services w={w} />,
    privacy: () => <Privacy w={w} />,
    leads: () => <Leads key={route.hash} w={w} hash={route.hash} open={(lead) => go('leads', lead)} />,
    analytics: () => <Reports w={w} />,
    connections: () => <Connections w={w} />,
    home: () => <Home w={w} />,
    setup: () => <Setup w={w} />,
    catalog: () => <Catalog w={w} />,
    team: () => <Team w={w} />,
    account: () => (
      <Account
        profile={profile}
        reload={() => {
          refreshProfile()
          refresh()
        }}
        info={info}
      />
    ),
  }
  return (
    <div className="pf-shell">
      <Sidebar>
        <Select
          label="Текущая компания"
          value={company.id}
          on={(v) =>
            task.run(async () => {
              await flush()
              location.assign(v === 'new' ? '/app?create=1' : appUrl(v))
            })
          }
          options={{
            ...Object.fromEntries(profile.companies.map((c) => [c.id, c.name])),
            new: '+ Создать компанию',
          }}
        />
        <SectionNav active={active} label="Разделы кабинета">
          {allowed
            .filter(([k]) => !!actions[k])
            .map(([k, [name, Icon]]) => (
              <button
                key={k}
                aria-label={name}
                data-section={k}
                aria-current={active === k ? 'page' : undefined}
                onClick={() => go(k)}
              >
                <Icon />
                {name}
              </button>
            ))}
        </SectionNav>
        <button
          className="pf-bottom"
          onClick={() =>
            task.run(async () => {
              await flush()
              await api('team/logout', {})
              location.assign('/app')
            })
          }
          aria-label="Выйти"
        >
          <LogOut />
          <span>Выйти</span>
        </button>
      </Sidebar>
      <main className="pf-main">
        <div className="pf-top pf-row between">
          <div>
            <small>
              {company.name} · {roles[data.role]}
            </small>
            <h1>{tabs[active][0]}</h1>
          </div>
          <div className="pf-row">
            <small role="status">{status}</small>
            <OfficeGuide
              detailed={officeLessons(w)}
              key={data.role}
              data={data}
              info={info}
              auto={active === 'home' || (active === 'setup' && !company.published)}
            />
            {data.role === 'owner' && (
              <span className={'pf-badge' + (!data.access.edit ? ' warn' : '')}>
                {data.access.label}
              </span>
            )}
          </div>
        </div>
        <div key={active} className="pf-stack pf-content">
          {saveError && (
            <div className="pf-card pf-stack">
              <Feedback error={saveError} />
              <div className="pf-row">
                {state.conflict ? (
                  <button
                    onClick={() =>
                      download(
                        'Мой черновик.json',
                        JSON.stringify(state.next, null, 2),
                        'application/json',
                      )
                    }
                  >
                    Скачать свой черновик
                  </button>
                ) : (
                  <button onClick={() => flush().catch(() => {})}>Повторить сохранение</button>
                )}
                <button
                  onClick={() => {
                    if (confirm('Загрузить сохранённую версию и отменить несохранённые правки?')) {
                      state.next = undefined
                      location.reload()
                    }
                  }}
                >
                  Отменить правки
                </button>
              </div>
            </div>
          )}
          {(task.error || task.notice || task.busy) && (
            <div className="pf-sticky">
              <Feedback {...task} />
            </div>
          )}
          {(actions[active] || actions.home)()}
        </div>
      </main>
    </div>
  )
}
