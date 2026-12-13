// Raw colors are allowed only in src/styles/ (the theme contract and theme files).
import { Glob } from 'bun'

const raw = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/
// CSS named colors (CSS Color 4), matched as whole words: not inside a name like --ctp-red or .tan-label, and not
// as a function like tan(). transparent, currentColor and inherit are keywords, not colors, so they stay allowed.
const named = new RegExp(
  `(?<![\\w-])(?:${[
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood',
    'cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray',
    'darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen',
    'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue',
    'firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew',
    'hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan',
    'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray',
    'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue',
    'mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred',
    'midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid',
    'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple',
    'rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue',
    'slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white',
    'whitesmoke yellow yellowgreen',
  ]
    .join(' ')
    .split(' ')
    .join('|')})(?![\\w(-])`,
  'i',
)

/** The values of a stylesheet's declarations (comments, strings, url() and selectors left out), with their lines. */
function values(css: string) {
  const text = css
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/(["'])(?:\\.|(?!\1)[^\\\n])*\1|url\([^)]*\)/g, (s) => ' '.repeat(s.length))
  const found: { line: number; value: string }[] = []
  for (const match of text.matchAll(/(?:^|[;{}])\s*(--[\w-]+|[a-z-]+)\s*:([^;{}]*)(?=[;}])/gim)) {
    const at = match.index + match[0].indexOf(match[2]!)
    found.push({ line: text.slice(0, at).split('\n').length, value: match[2]! })
  }
  return found
}

const offenders: string[] = []
for await (const file of new Glob('src/**/*.css').scan('.')) {
  if (file.startsWith('src/styles/')) continue
  const css = await Bun.file(file).text()
  const lines = css.split('\n')
  lines.forEach((line, i) => {
    if (raw.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim()}`)
  })
  for (const { line, value } of values(css))
    if (named.test(value)) offenders.push(`${file}:${line}: ${lines[line - 1]!.trim()}`)
}
if (offenders.length) {
  console.error(`Raw colors outside src/styles/ (use theme tokens):\n${offenders.join('\n')}`)
  process.exit(1)
}
