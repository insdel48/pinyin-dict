import { copy } from './copy'
import { base, initial, tone } from './data/keys'
import { paint } from './data/sounds'
export type Selection = { head?: string; final?: string; number?: number }
export function split(key: string) {
  const s = base(key),
    head = initial(s),
    tail = s.slice(head.length)
  return {
    head,
    final: ['j', 'q', 'x', 'y'].includes(head) ? tail.replace(/^u/, 'v') : tail,
    number: Number(key.at(-1)),
    key,
  }
}
export function matches(k: ReturnType<typeof split>, s: Selection) {
  return (
    (s.head === undefined || s.head === k.head) &&
    (!s.final || s.final === k.final) &&
    (!s.number || s.number === k.number)
  )
}
const order = [
  'b',
  'p',
  'm',
  'f',
  'd',
  't',
  'n',
  'l',
  'g',
  'k',
  'h',
  'j',
  'q',
  'x',
  'zh',
  'ch',
  'sh',
  'r',
  'z',
  'c',
  's',
  'y',
  'w',
  '',
]
const finals =
  'a o e i u v ai ei ui ao ou iu ie ve er an en in un vn ang eng ing ong ia iao ian iang iong ua uo uai uan uang van'.split(
    ' ',
  )
export function manual(keys: string[], selection: Selection, contour: (i: number) => string) {
  const all = keys.map(split)
  const sort = (items: string[], list: string[]) =>
    [...new Set(items)].sort((a, b) => list.indexOf(a) - list.indexOf(b))
  function group(field: keyof Selection, values: (string | number)[], label: string) {
    return `<section class="options ${field === 'head' && selection.head === undefined && selection.final && selection.number ? 'needed' : ''}"><h2>${label}</h2><div>${values
      .map((v) => {
        const option = { ...selection, [field]: v }
        const selected = selection[field] === v
        const possible = all.find((k) => matches(k, option))
        const content =
          typeof v === 'number'
            ? contour(v - 1) +
              (selection.head !== undefined && selection.final
                ? '<span>' +
                  paint(
                    selection.head +
                      selection.final.replace(
                        /^v/,
                        ['j', 'q', 'x', 'y'].includes(selection.head) ? 'u' : 'v',
                      ) +
                      v,
                  ) +
                  '</span>'
                : '')
            : tone(v) || copy.empty
        return `<button class="py ${selected ? 'chosen' : ''}" data-${field}="${v}" aria-pressed="${selected}" ${possible ? '' : 'disabled'}>${content}</button>`
      })
      .join('')}</div></section>`
  }
  const heads = sort(
      all.map((k) => k.head),
      order,
    ),
    tails = sort(
      all.map((k) => k.final),
      finals,
    )
  return `<div class="builder card ${tails.length > 20 ? 'dense' : ''}">${group('head', heads, copy.initial)}${group('final', tails, copy.final)}${group('number', [1, 2, 3, 4], '')}</div>`
}
