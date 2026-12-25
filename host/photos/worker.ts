// Family Photos online: its own addresses and its own password page, behind the shared front door.
import { gate } from '../shared/gate.ts'
import { doorOf } from '../shared/door.ts'
import { find } from './files.ts'
import css from '../built/css.txt'
import art from '../built/art.txt'
import icon from '../../web/public/icon.svg'
export { Guesses } from '../shared/gate.ts'

const name = 'Family Photos'
export default gate({
  name, find,
  door: doorOf({ title: name, label: 'Password', open: 'Open the Album', note: "You'll stay signed in on this device.", wall: '#e9eef2', css, art, icon: `data:image/svg+xml,${encodeURIComponent(icon)}` }),
})
