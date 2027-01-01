import { el } from '../../factory'

const Divider = el
  .config({ name: 'Divider', component: 'hr' })
  .theme((t) => ({
    borderColor: t.color.system.base[200],
    borderStyle: 'none',
    borderTopWidth: 1,
    borderTopStyle: t.borderStyle.base,
    borderTopColor: t.color.system.base[200],
    height: 0,
    width: '100%',
    margin: 0,
  }))
  .sizes(() => ({
    small: { borderTopWidth: 1 },
    medium: { borderTopWidth: 2 },
    large: { borderTopWidth: 4 },
  }))
  .variants((t) => ({
    solid: { borderTopStyle: t.borderStyle.base },
    dashed: { borderTopStyle: t.borderStyle.dashed },
    dotted: { borderTopStyle: 'dotted' },
  }))

export default Divider
