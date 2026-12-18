import { useEffect, useState } from 'react'
import { api, date, useAction } from './api'
import { Feedback } from './common'
import { labelAmount, type Quote } from './schema'
import { finishes, type Project, type Item } from '../core/model'
import { extent } from '../core/outline'
import { generate } from '../core/parts'
import { projectFinishes } from './products'
import './proposal.css'
type Offer = {
  project: Project
  quote: Quote
  brand: string
  phone: string
  email: string
  version: string
  created: number
  expires: number
  timezone: string
  accent: string
  grant: string
}
function Drawing({ o, grant }: { o: Item; grant: string }) {
  if (o.asset)
    return <img src={'/api/guest-media/' + grant + '/' + o.asset + '/poster'} alt="Вид модели" />
  return (
    <svg viewBox={[-o.w / 2 - 8, -8, o.w + 16, o.h + 16].join(' ')} role="img" aria-label="Вид спереди">
      {generate(o)
        .sort((a, b) => a.z + a.d / 2 - b.z - b.d / 2)
        .map((part, i) => (
          <rect
            key={i}
            x={part.x - part.w / 2}
            y={o.h - part.y - part.h / 2}
            width={part.w}
            height={part.h}
            fill={finishes[part.mat][1]}
            stroke="#273339"
            strokeWidth="3"
          />
        ))}
    </svg>
  )
}
export function Proposal() {
  const key = location.hash.slice(1)
  const [offer, show] = useState<Offer>()
  const task = useAction()
  useEffect(() => {
    void task.run(async () => show(await api<Offer>('offer', { key })))
  }, [])
  if (!offer)
    return (
      <main className="pf pf-main">
        <Feedback {...task} />
        {!task.error && 'Открываем предложение…'}
      </main>
    )
  const { project: p, quote: q, timezone: zone } = offer
  const b = extent(p.room.vertices)
  function answer(decision: string) {
    void task.run(async () => {
      await api('offer', { key, decision })
    }, 'Ответ записан для версии ' + offer!.version)
  }
  return (
    <main className="pf pf-proposal" style={{ borderTopColor: offer.accent }}>
      <header>
        <strong>{offer.brand}</strong>
        <span>
          {offer.phone} · {offer.email}
        </span>
      </header>
      <h1>Предложение · {offer.version}</h1>
      <p>
        От {date(offer.created, zone)} до {date(offer.expires, zone)} · {zone} · прайс № {q.release}
      </p>
      <h2>
        {q.partial ? 'Известная часть' : 'Предварительно'} · {labelAmount(q.total)}
      </h2>
      <p>
        Размеры, оттенки и итоговая стоимость требуют подтверждения после замера. Работы вне сметы не
        включены. Схемы для согласования, без производственных допусков.
      </p>
      <div className="pf-proposal-plan">
        <svg
          viewBox={[b.left - 100, b.back - 100, b.w + 200, b.d + 200].join(' ')}
          role="img"
          aria-label="План размещения"
        >
          <polygon
            points={p.room.vertices.map((v) => v.x + ',' + v.z).join(' ')}
            fill="#f3f5f4"
            stroke="#1b3640"
            strokeWidth="32"
          />
          {p.items.map((o, i) => (
            <g key={o.id} transform={'translate(' + o.x + ' ' + o.z + ') rotate(' + o.angle + ')'}>
              <rect
                x={-o.w / 2}
                y={-o.d / 2}
                width={o.w}
                height={o.d}
                fill={finishes[o.body][1]}
                stroke="#172b34"
                strokeWidth="18"
              />
              <text
                transform={'rotate(' + -o.angle + ')'}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={Math.min(o.w * 0.4, b.w / 13)}
                stroke="#fff"
                strokeWidth="14"
                paintOrder="stroke"
              >
                {i + 1}
              </text>
            </g>
          ))}
        </svg>
        <p>
          План помещения · {b.w} × {b.d} мм
        </p>
      </div>
      {p.items.map((o, i) => {
        const line = q.items[i]
        const parts = o.asset ? [] : generate(o)
        return (
          <article key={o.id}>
            <Drawing o={o} grant={offer.grant} />
            <div>
              <h3>
                {i + 1}. {line.name} · {line.sku}
              </h3>
              <p>
                {[o.w, o.h, o.d].join(' × ')} мм ·{' '}
                {[...projectFinishes(o)].map((f) => finishes[f][0]).join(', ')}
              </p>
              {!o.asset && (
                <p>
                  Двери · {parts.filter((x) => x.role === 'door').length}, ящики ·{' '}
                  {parts.filter((x) => x.role === 'drawer').length}, полки ·{' '}
                  {parts.filter((x) => x.role === 'shelf').length}. Толщина {o.t} мм
                </p>
              )}
              {line.lines.map((l, i) => (
                <div key={i}>
                  {l.name} · {labelAmount(l.value)}
                </div>
              ))}
              <strong>{labelAmount(line.amount)}</strong>
            </div>
          </article>
        )
      })}
      {(['delivery', 'assembly'] as const).map((k) => (
        <p key={k}>
          {k === 'assembly' ? 'Монтаж' : 'Доставка'} ·{' '}
          {q.pending?.includes(k)
            ? 'уточняется после замера'
            : q.pending && !q[k]
              ? 'включено'
              : labelAmount(q[k])}
        </p>
      ))}
      {q.serviceTerms && <p>{q.serviceTerms}</p>}
      <footer>
        <p>Ответ увидит менеджер. Выбор варианта не оформляет заказ и не требует оплаты.</p>
        <div className="pf-row">
          <button onClick={() => window.print()}>Печать или PDF</button>
          <button disabled={task.busy} onClick={() => answer('measure')}>
            Запросить замер
          </button>
          <button disabled={task.busy} onClick={() => answer('agree')}>
            Согласовать вариант {offer.version}
          </button>
        </div>
        <Feedback {...task} />
      </footer>
    </main>
  )
}
