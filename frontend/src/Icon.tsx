export const catalogPath = 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z'
const paths = {
  catalog: catalogPath,
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  external: 'M14 4h6v6m0-6L10 14m0-9H5v14h14v-5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  filter: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
}

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg className="action-icon" width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
