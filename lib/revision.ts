// SR era el marcador de carga sin revisión detectada. El valor original se
// conserva en las fuentes históricas para que siga coincidiendo con su firma.
export const DEFAULT_REVISION = '0'

export function displayRevision(rev: string) {
  const value = rev.trim()
  return !value || value.toUpperCase() === 'SR' ? DEFAULT_REVISION : value
}
