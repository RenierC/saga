// Raw colors are allowed only in src/styles/ (the theme contract and theme files).
import { Glob } from 'bun'

const raw = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/
const offenders: string[] = []
for await (const file of new Glob('src/**/*.css').scan('.')) {
  if (file.startsWith('src/styles/')) continue
  const lines = (await Bun.file(file).text()).split('\n')
  lines.forEach((line, i) => {
    if (raw.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim()}`)
  })
}
if (offenders.length) {
  console.error(`Raw colors outside src/styles/ (use theme tokens):\n${offenders.join('\n')}`)
  process.exit(1)
}
