const byId = id => document.getElementById(id)
const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const compare = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const day = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' })
const seriesNames = {
  input: '输入', output: '输出', read: '缓存读取', write: '缓存写入', calls: '请求数', cost: '估算费用'
}

let snapshot
let period
let metric = 'tokens'
let dimension = 'models'
let basis = 'left'
let ascending = true
let sort = { key: 'tokens', descending: true }
let requestId = 0
let timer

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function compact(value) {
  if (!Number.isFinite(value)) return '—'
  if (value >= 1e9) return number.format(value / 1e9) + 'B'
  if (value >= 1e6) return number.format(value / 1e6) + 'M'
  if (value >= 1e4) return number.format(value / 1e3) + 'K'
  return number.format(value)
}

function price(value) {
  if (!Number.isFinite(value)) return '—'
  if (value > 0 && value < .01) return '<$0.01'
  return dollars.format(value)
}

function select(id, value) {
  for (const button of byId(id).children) {
    button.setAttribute('aria-pressed', String(button.dataset.value === value))
  }
}

function onSelect(id, handler) {
  for (const button of byId(id).children) {
    button.onclick = () => {
      select(id, button.dataset.value)
      handler(button.dataset.value)
    }
  }
}

function stat(label, value, note, detail) {
  const box = element('div', 'stat')
  box.append(element('span', 'key', label), element('strong', '', value), element('small', '', note))
  if (detail) box.title = detail
  return box
}

function metrics(data) {
  const rate = Number.isFinite(data.hitRate) ? number.format(data.hitRate * 100) + '%' : '—'
  const costNote = data.unpriced > 0 ? '部分请求缺少价格' : '按网关单价估算'
  byId('metrics').replaceChildren(
    stat('Token 总量', compact(data.tokens), '输出 ' + compact(data.output), number.format(data.tokens) + ' Token'),
    stat('请求数', number.format(data.calls), '失败 ' + number.format(data.errors) + ' 次'),
    stat('估算费用', price(data.cost), costNote),
    stat('缓存命中率', rate, '读取 ' + compact(data.read) + ' Token')
  )
}

function axisMax(value) {
  const unit = 10 ** Math.floor(Math.log10(value))
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * unit >= value)
  return (step || 10) * unit
}

function renderChart() {
  const chart = byId('chart')
  if (!snapshot?.usage) return
  const hourly = snapshot.period === 'today'
  byId('interval').textContent = hourly ? '每小时用量' : '每日用量'
  const keys = metric === 'tokens' ? ['input', 'output', 'read', 'write'] : [metric]
  const format = value => metric === 'cost' ? price(value) : number.format(value)
  const points = snapshot.usage.series.filter(row => row.time <= snapshot.updated)
  const totals = points.map(row => keys.reduce((sum, key) => sum + (row[key] || 0), 0))
  const max = Math.max(0, ...totals)
  byId('legend').replaceChildren(...keys.map(key => {
    const item = element('span', 'legend-item ' + key)
    item.append(element('span', 'dot'), seriesNames[key])
    return item
  }))
  if (!max) {
    const message = metric === 'cost' ? '这个时段暂无可显示的费用' : '这个时段暂无用量'
    chart.replaceChildren(element('div', 'empty', message))
    return
  }
  const plot = element('div', 'plot')
  const steps = metric === 'calls' ? Math.min(4, max) : 4
  const top = metric === 'calls' ? Math.ceil(max / steps) * steps : axisMax(max)
  for (let i = 0; i <= steps; i++) {
    const line = element('div', 'gridline')
    line.style.bottom = i * 100 / steps + '%'
    const value = top * i / steps
    const label = metric === 'cost' ? '$' + Number(value.toPrecision(3)) : compact(value)
    line.append(element('span', 'tick', label))
    plot.append(line)
  }
  const bars = element('div', 'bars')
  const tip = element('div', 'tip')
  tip.hidden = true
  const labels = Math.max(2, Math.floor((chart.clientWidth - 50) / 56))
  const stride = Math.ceil(points.length / labels)
  points.forEach((point, i) => {
    const bar = element('button', 'bucket')
    const when = hourly ? clock.format(point.time) : day.format(point.time)
    const heading = when + ' · ' + (metric === 'tokens' ? format(totals[i]) + ' Token' : format(point[metric]))
    const descriptions = keys.map(key => seriesNames[key] + ' ' + format(point[key]))
    bar.setAttribute('aria-label', metric === 'tokens' ? [heading, ...descriptions].join('，') : heading)
    if (i % stride === 0) bar.append(element('span', 'tick-x', when))
    for (const key of keys) {
      if (!point[key]) continue
      const segment = element('span', 'segment ' + key)
      segment.style.height = point[key] / top * 100 + '%'
      bar.append(segment)
    }
    const show = () => {
      tip.replaceChildren(element('b', '', heading))
      if (metric === 'tokens') {
        for (const key of keys) {
          const line = element('p')
          line.append(seriesNames[key], element('span', '', format(point[key])))
          tip.append(line)
        }
      }
      tip.hidden = false
      const left = plot.offsetLeft + bar.offsetLeft
      const beyond = left + bar.offsetWidth + 10
      const position = beyond + tip.offsetWidth <= chart.clientWidth ? beyond : left - tip.offsetWidth - 10
      tip.style.left = Math.max(0, position) + 'px'
    }
    bar.onpointerenter = bar.onfocus = bar.onclick = show
    bar.onpointerleave = bar.onblur = () => { tip.hidden = true }
    bar.onkeydown = event => {
      if (event.key === 'Escape') tip.hidden = true
    }
    bars.append(bar)
  })
  plot.append(bars)
  chart.replaceChildren(plot, tip)
}

function renderTable() {
  if (!snapshot?.usage) return
  const list = [...snapshot.usage[dimension]]
  const headers = document.querySelectorAll('th button')
  headers[0].textContent = dimension === 'models' ? '模型' : '智能体'
  for (const button of headers) {
    const active = button.dataset.key === sort.key
    const direction = sort.descending ? 'descending' : 'ascending'
    if (active) button.parentNode.setAttribute('aria-sort', direction)
    else button.parentNode.removeAttribute('aria-sort')
  }
  list.sort((a, b) => {
    const x = a[sort.key]
    const y = b[sort.key]
    if (x == null || y == null) return Number(x == null) - Number(y == null)
    const difference = sort.key === 'name' ? compare.compare(x, y) : x - y
    return (sort.descending ? -difference : difference) || compare.compare(a.name, b.name)
  })
  const rows = byId('rows')
  rows.replaceChildren()
  if (!list.length) {
    const line = rows.insertRow()
    const cell = line.insertCell()
    cell.colSpan = 4
    cell.textContent = '这个时段没有请求'
    return
  }
  for (const item of list) {
    const row = rows.insertRow()
    row.insertCell().textContent = item.name
    row.insertCell().textContent = number.format(item.calls)
    const amount = row.insertCell()
    amount.textContent = compact(item.tokens)
    amount.title = number.format(item.tokens)
    const cost = row.insertCell()
    cost.textContent = price(item.cost)
    if (item.unpriced) cost.title = '部分请求缺少价格'
  }
}

function duration(ms) {
  const minutes = Math.max(1, Math.ceil(ms / 60000))
  if (minutes >= 1440) return Math.floor(minutes / 1440) + ' 天 ' + Math.floor(minutes % 1440 / 60) + ' 小时'
  if (minutes >= 60) return Math.floor(minutes / 60) + ' 小时 ' + minutes % 60 + ' 分'
  return minutes + ' 分钟'
}

function quotaLine(limit, now) {
  const used = limit.usedPercent
  const value = basis === 'left' ? 100 - used : used
  const tone = used >= 100 ? 'danger' : used >= 90 ? 'warning' : ''
  const line = element('div', 'limit ' + tone)
  const track = element('div', 'track')
  const fill = element('div', 'fill')
  fill.style.width = value + '%'
  track.append(fill)
  const reset = element('span', 'reset')
  if (limit.resetsAt) {
    const ms = limit.resetsAt - now
    reset.textContent = ms > 0 ? duration(ms) + (used >= 100 ? '后恢复' : '后重置') : '等待同步'
    reset.title = new Date(limit.resetsAt).toLocaleString('zh-CN')
  }
  line.append(element('span', '', limit.label), track, element('span', 'percent', number.format(value) + '%'), reset)
  return line
}

function accountCard(card, now) {
  const panel = element('article', card.pooled ? 'panel account pool' : 'panel account')
  const header = element('div', 'account-head')
  header.append(element('h2', '', card.title))
  if (card.pooled) header.append(element('span', 'badge', card.pooled.count + ' 个账号 · 等权'))
  if (card.tier) header.append(element('span', 'badge', card.tier))
  if (card.state === 'stale') header.append(element('span', 'warning', '待同步'))
  if (card.state === 'error') header.append(element('span', 'danger', '读取失败'))
  if (!card.state || card.state === 'ready') {
    const ago = now - card.observedAt
    const time = element('span', 'time', ago < 60000 ? '刚刚同步' : duration(ago) + '前同步')
    time.title = new Date(card.observedAt).toLocaleString('zh-CN')
    header.append(time)
  }
  panel.append(header)
  if (card.error) panel.append(element('p', 'danger', card.error))
  for (const limit of card.limits) panel.append(quotaLine(limit, now))
  for (const balance of card.balances) {
    const row = element('p', 'balance')
    const amount = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: balance.currency, maximumFractionDigits: 4 })
    row.append(balance.label, element('b', '', amount.format(balance.amount)))
    panel.append(row)
  }
  return panel
}

function renderCards() {
  const cards = [...(snapshot?.cards || [])]
  byId('quotas').hidden = !cards.length
  byId('empty').hidden = !snapshot?.cards || cards.length > 0
  cards.sort((a, b) => {
    if (!!a.pooled !== !!b.pooled) return a.pooled ? -1 : 1
    return compare.compare(a.title, b.title) * (ascending ? 1 : -1)
  })
  const now = Date.now()
  byId('cards').replaceChildren(...cards.map(card => accountCard(card, now)))
}

function load(options = {}) {
  clearTimeout(timer)
  byId('refresh').disabled = true
  byId('updated').textContent = '正在更新…'
  kettu.postMessage({ type: 'load', id: ++requestId, period, ...options })
  timer = setTimeout(() => {
    byId('refresh').disabled = false
    byId('updated').textContent = '更新超时'
    if (snapshot) {
      period = snapshot.period
      select('period', period)
    }
    byId('notice').hidden = false
    byId('notice').textContent = '读取网关超时，请刷新重试。'
    timer = setTimeout(() => load(), (snapshot?.refreshSeconds || 60) * 1000)
  }, 12000)
}

kettu.onMessage(message => {
  if (message.type === 'settings') return load()
  if (message.type !== 'snapshot' || message.id !== requestId) return
  clearTimeout(timer)
  snapshot = message
  period = snapshot.period
  select('period', period)
  byId('refresh').disabled = false
  byId('updated').textContent = snapshot.usage || snapshot.cards ? clock.format(snapshot.updated) + ' 更新' : '更新失败'
  const notices = [...new Set([message.usageError, message.quotaError].filter(Boolean))]
  byId('notice').textContent = notices.join(' ')
  byId('notice').hidden = !notices.length
  byId('usage').hidden = !snapshot.usage
  if (snapshot.usage) {
    metrics(snapshot.usage)
    renderChart()
    renderTable()
  }
  renderCards()
  timer = setTimeout(() => load(), snapshot.refreshSeconds * 1000)
})

onSelect('period', value => {
  if (value === period) return
  period = value
  load({ save: true })
})
onSelect('dimension', value => {
  dimension = value
  renderTable()
})
onSelect('metric', value => {
  metric = value
  renderChart()
})
onSelect('basis', value => {
  basis = value
  renderCards()
})
byId('refresh').onclick = () => load({ refresh: true })
byId('order').onclick = () => {
  ascending = !ascending
  byId('order').textContent = ascending ? '账号名称 ↑' : '账号名称 ↓'
  renderCards()
}
for (const button of document.querySelectorAll('th button')) {
  button.onclick = () => {
    const key = button.dataset.key
    sort = { key, descending: key === sort.key ? !sort.descending : key !== 'name' }
    renderTable()
  }
}
new ResizeObserver(renderChart).observe(byId('chart'))
load()
