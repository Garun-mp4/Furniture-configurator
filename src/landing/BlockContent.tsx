import {
  Box,
  Plus,
  ArrowUpRight,
  ChevronRight,
  DoorOpen,
  PanelsTopLeft,
  Phone,
  MessageCircle,
  Image as ImageIcon,
  Check,
} from 'lucide-react'
import { createContext, useContext, cloneElement, type ReactElement } from 'react'
import type { Block, Graphic } from '../platform/schema'

// The standalone landing page uses its original copy and artwork without a provider.
export const BlockContent = createContext<{
  block: Block
  media: (id: string) => string
  design?: boolean
} | null>(null)
export function useContent() {
  const c = useContext(BlockContent)
  return {
    design: c?.design,
    label: (key: string, fallback: string) => c?.block.parts?.[key]?.label || fallback,
    image: (key: string, fallback: string) => {
      const id = c?.block.parts?.[key]?.image
      return c && id ? c.media(id) : fallback
    },
    entryImage: (i: number) => {
      const id = c?.block.entries[i]?.image
      return c && id ? c.media(id) : undefined
    },
  }
}
export const symbols = {
  box: Box,
  plus: Plus,
  arrow: ArrowUpRight,
  next: ChevronRight,
  door: DoorOpen,
  layout: PanelsTopLeft,
  phone: Phone,
  chat: MessageCircle,
  image: ImageIcon,
  check: Check,
}
export function GraphicImage({
  value,
  media,
  field,
  children,
}: {
  value?: Graphic
  media: (id: string) => string
  field: string
  children?: ReactElement
}) {
  if (value?.hidden) return null
  const size = value?.size || (value?.file ? 22 : undefined)
  const props = {
    'data-edit': field,
    style: size ? { width: size, height: size, flex: 'none' } : undefined,
  }
  if (value?.file) return <img {...props} className="pf-button-icon" src={media(value.file)} alt="" />
  if (value?.symbol) {
    const Icon = symbols[value.symbol]
    return <Icon {...props} />
  }
  return children ? cloneElement(children, props) : null
}
export function ButtonIcon({ slot = 'primary', children }: { slot?: string; children?: ReactElement }) {
  const c = useContext(BlockContent)
  if (!c) return children || null
  return (
    <GraphicImage value={c.block.parts?.[slot]?.icon} media={c.media} field={'icon:' + slot}>
      {children}
    </GraphicImage>
  )
}
