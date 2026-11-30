import type { ReactNode } from 'react'

export function Icon({ name, className = '' }: { name: 'leaf' | 'ideas' | 'bag' | 'clock' | 'people' | 'spark' | 'arrow' | 'check'; className?: string }) {
  const paths = {
    leaf: <><path d="M20 4c-7-1-15 2-15 9a6 6 0 0 0 6 6c7 0 10-8 9-15Z" /><path d="m4 21 11-11M9 15v-4m4 0h4" /></>,
    ideas: <><rect x="4" y="3" width="16" height="18" rx="3" /><path d="M8 7h8M8 12h3m3 0h2m-8 5h3m3 0h2" /></>,
    bag: <><path d="M5 7h14l1 14H4L5 7Z" /><path d="M8 8V6a4 4 0 0 1 8 0v2" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    people: <><circle cx="9" cy="8" r="3" /><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-16a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 5" /></>,
    spark: <><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z" /><path d="m20 2 .5 1.5L22 4l-1.5.5L20 6l-.5-1.5L18 4l1.5-.5L20 2Z" /></>,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    check: <path d="m5 12 4 4L19 6" />,
  }
  return <svg className={`icon ${className}`} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}

export function Badge({ children, sage = false }: { children: ReactNode; sage?: boolean }) {
  return <span className={`badge${sage ? ' badge-sage' : ''}`}>{children}</span>
}

export function KitchenPhoto({
  className = '',
  showCaption = true,
  imageUrl,
  alt = 'A colorful bowl of fresh vegetables and greens on a rustic table',
  caption = 'Illustrative food photo',
}: {
  className?: string
  showCaption?: boolean
  imageUrl?: string | null
  alt?: string
  caption?: string
}) {
  return <figure className={`kitchen-photo ${className}`}>
    <img src={imageUrl ?? '/images/kitchen-inspiration.jpg'} alt={imageUrl ? alt : 'A colorful bowl of fresh vegetables and greens on a rustic table'} width="1400" height="933" />
    {showCaption && <figcaption>{caption}</figcaption>}
  </figure>
}

