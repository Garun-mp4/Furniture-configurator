import type { Point } from './model'
import type { Sketch } from './store'
import { direction, dist, eps, offset, segment, sizeIssue, wallIssue, type WallIssue } from './outline'

type Preview = {
  points: Point[]
  end?: Point
  issue?: WallIssue
  closing?: boolean
}

// Accepted segments are already valid. Moving the pointer only requires
// checking the new segment, including both joins when closing the outline.
export function previewWall(points: Point[], end: Point): Preview {
  const closing = points.length >= 3 && dist(points[0], end) < eps
  if (closing) {
    end = points[0]
    // Show the proposed correction for the small gap confirmation dialog.
    if (points.length > 3 && dist(points.at(-1)!, end) < 100) points = points.slice(0, -1)
  }
  const i = points.length - 1
  const list = points.map((p, j) => segment(p, points[j + 1] ?? end))
  let issue = wallIssue(list, i, closing)
  if (!issue) {
    const message =
      !closing && points.length >= 80
        ? 'Можно поставить до 80 углов. Замкните контур или уберите точку.'
        : sizeIssue(closing ? points : [...points, end], closing)
    if (message) issue = { message, walls: [i] }
  }
  return { points, end, issue, closing }
}

export function sketchPreview(s: Sketch): Preview {
  const { points, length, hover, close } = s
  const last = points.at(-1)
  if (!last) return { points }
  if (close) return previewWall(points, points[0])
  if (length) {
    const mm = Number(length)
    if (!Number.isFinite(mm) || mm < 80 || mm > 22000)
      return { points, issue: { message: 'Введите длину от 80 до 22 000 мм.', walls: [] } }
    return previewWall(points, offset(last, direction(s.angle), mm))
  }
  if (hover) return previewWall(points, hover)
  if (points.length >= 3) {
    const closure = previewWall(points, points[0])
    if (closure.issue) return closure
  }
  return { points }
}
