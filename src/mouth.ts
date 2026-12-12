import { duration, reduced } from './motion'
const tips: Record<string, [string, string, string]> = {
  z: ['平舌音', '舌尖伸平，靠近上门牙', '46 80 C65 80 96 88 128 95'],
  zh: ['翘舌音', '舌尖翘起来，别碰到牙', '76 62 C76 88 100 91 128 95'],
  '-n': ['前鼻音', '舌尖顶上牙龈，气从鼻子走', '55 65 C78 67 102 87 128 96'],
  ng: ['后鼻音', '舌尖放低，舌头后面抬起来', '47 105 C90 109 115 61 141 68'],
  n: ['鼻音 n', '舌尖顶上牙龈，气从鼻子走', '55 65 C78 67 102 87 128 96'],
  l: ['边音 l', '舌尖顶上牙龈，气从两边走', '55 65 C71 69 99 96 128 99'],
  f: ['唇齿音 f', '上门牙轻轻碰下嘴唇', '49 103 C72 101 97 94 128 93'],
  h: ['舌根音 h', '舌根抬起来，气从喉咙擦出来', '47 105 C92 115 114 68 139 74'],
}
export function tip(k: string) {
  return tips[k === 's' || k === 'c' ? 'z' : k === 'sh' || k === 'ch' ? 'zh' : k]
}
const tongue = (k: string) =>
  'M' +
  tip(k)[2] +
  ' C151 99 154 131 154 157 L124 157 Q120 130 84 125 Q47 119 45 107 Q39 101 ' +
  tip(k)[2].split(' C')[0] +
  'Z'
const morph = (old: string, next: string) =>
  old === next ? '' : `<animate attributeName="d" from="${old}" to="${next}" dur="${duration.move}ms" />`
export function mouth(k: string, previous = k, large = false) {
  const nasal = ['-n', 'ng', 'n'].includes(k),
    lip = k === 'f',
    side = k === 'l'
  const stream = nasal
    ? 'M165 151 Q160 108 169 69 C177 15 101 46 69 41 Q40 39 12 58'
    : side
      ? 'M165 151 Q165 80 128 80 Q80 76 63 88 L10 89'
      : k === 'h'
        ? 'M165 151 Q163 80 134 69 Q81 53 53 78 Q42 89 6 89'
        : tip(k) === tips.zh
          ? 'M165 151 Q165 89 134 77 Q98 53 79 56 Q59 54 51 80 Q45 88 7 88'
          : 'M165 151 Q166 78 135 79 Q96 58 55 74 Q41 89 7 88'
  const rest =
    'M48 103 C72 104 102 99 128 102 C151 109 154 131 154 157 L124 157 Q120 130 84 125 Q47 119 45 107 Q39 101 48 103Z'
  const t = tongue(k),
    play = large && !reduced.matches
  return `<svg viewBox="0 0 196 166" aria-hidden="true" class="mouth ${k}">
 <path fill="#ffddc6" d="M62 6H143Q183 12 183 59V158H101L100 141Q42 151 34 123L34 103L20 94L26 80L34 65Q2 64 17 48L46 18Z"/>
 <path fill="#b9614e" d="M39 65Q73 37 120 53Q147 61 157 53L169 34Q177 40 177 64V157H143L130 121L44 111Z"/>
 <path fill="#fff6ea" d="M36 78L56 64Q88 36 148 71Q158 73 162 54Q171 50 172 72V158H152L128 118L43 107L31 92Z"/>
 <path fill="#ffd0b5" d="M46 70Q63 45 112 52Q143 55 154 68Q${nasal ? '152 86 142 75' : '175 75 173 59'}Q100 33 57 69Z"/>
 <path fill="#fff4ea" d="M23 52Q47 24 77 23Q147 7 162 33L169 53Q129 41 99 43Q60 40 39 55Z"/>
 <path d="M69 36Q82 24 116 28M92 36L128 36" stroke="#eaa588" stroke-width="5" stroke-linecap="round" fill="none"/>
 <path d="M27 80Q38 67 50 68L45 82Z M25 98Q39 98 47 106L36 113Z" fill="#ad5a4d"/>
 <path fill="#fff" stroke="#aa655b" stroke-width="1.8" d="M34 72Q43 66 48 70L43 84H34Z M34 108L36 96H43L47 111Z"/>
 <path fill="#ec7970" stroke="#b55150" stroke-width="2" d="${t}">${play ? morph(tongue(previous), t) + `<animate attributeName="d" begin="${duration.move}ms" dur="${duration.demo}ms" repeatCount="indefinite" values="${t};${t};${rest};${t}" keyTimes="0;.55;.77;1"/>` : ''}</path>
 <path fill="#d75453" d="M18 83Q15 72 34 70L34 84Z M19 ${lip ? 85 : 96}Q20 ${lip ? 82 : 92} 38 ${lip ? 84 : 94}L34 108Q17 107 19 ${lip ? 85 : 96}Z"/>
 <path d="M62 6L45 18L17 48Q3 63 34 65M34 111Q30 150 99 141L101 157" fill="none" stroke="#b97562" stroke-width="3" stroke-linecap="round"/>
 <g fill="none" stroke="#147897" stroke-width="4" stroke-linecap="round"><path class="air" d="${stream}"/>${side ? '<path class="air" d="M111 84Q71 105 15 92"/>' : ''}
 <path d="${nasal ? 'M14 49L9 60L21 59' : 'M13 82L5 88L13 94'}"/></g></svg>`
}
