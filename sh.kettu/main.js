const periods = { today: '今天', '7d': '近 7 天', '30d': '近 30 天' }
const money = { format: 'currency', unit: 'USD' }
// Kettu resolves quota icons and account identities from the brand, not the display name.
const providerNames = new Map([
  ['codex', 'Codex'],
  ['copilot', 'GitHub Copilot'],
  ['github-copilot', 'GitHub Copilot'],
  ['deepseek', 'DeepSeek'],
  ['duckcoding-codex', 'DuckCoding Codex'],
  ['opencode', 'OpenCode'],
  ['opencode-go', 'OpenCode Go'],
  ['workbuddy', 'WorkBuddy'],
  ['workbuddy-ai', 'WorkBuddy AI']
])
const names = new Map([
  ['5 hours', '5 小时'], ['7 days', '7 天'], ['weekly', '每周'],
  ['month', '每月'], ['monthly', '每月'], ['daily', '每天'],
  ['premium requests', '高级请求'], ['credits', '积分'],
  ['extra credits', '额外积分'], ['total credits', '总积分']
])

async function interval() {
  return (await kettu.call('settings.get', 'interval')) || 60
}

async function request(path) {
  const address = await kettu.call('settings.get', 'gateway')
  const root = (address || '').trim().replace(/\/+$/, '').replace(/\/v1$/i, '')
  if (!/^https?:\/\/[^/?#@\s\\]+$/i.test(root)) {
    throw new Error('请在插件设置中填写 Magpie 网关地址，例如 http://127.0.0.1:3425')
  }
  const token = (await kettu.call('settings.secret', 'token') || '').trim()
  const headers = { accept: 'application/json' }
  if (token) headers.authorization = 'Bearer ' + token

  let response
  try {
    response = await kettu.call('network.fetch', root + '/v1/magpie/' + path, {
      method: 'GET', headers, timeoutMs: 6500
    })
  } catch (error) {
    if (/large|bytes|size|limit/i.test(error.message)) {
      throw new Error('网关响应过大，请切换到较短的统计周期。')
    }
    throw new Error('无法连接 Magpie，请检查网关地址、运行状态及插件网络权限。')
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('网关拒绝访问，请检查密钥及其用量和额度权限。')
  }
  if (response.status !== 200) {
    throw new Error('Magpie 返回 HTTP ' + response.status + '，请检查网关地址和版本。')
  }
  try {
    return JSON.parse(response.body)
  } catch {
    throw new Error('网关返回的内容无法解析，请确认地址指向 Magpie。')
  }
}

function timestamp(value) {
  const ms = typeof value === 'number' ? (value < 1e11 ? value * 1000 : value) : Date.parse(value)
  return Number.isFinite(ms) && ms > 0 ? ms : null
}

function balances(value) {
  const match = typeof value === 'string' && value.trim().match(/^([$¥￥€£]|[A-Z]{3})\s*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)$/)
  if (!match) return []
  const symbols = { '$': 'USD', '¥': 'CNY', '￥': 'CNY', '€': 'EUR', '£': 'GBP' }
  const amount = Number(match[2].replace(/,/g, ''))
  if (!Number.isFinite(amount)) return []
  return [{ label: '余额', currency: symbols[match[1]] || match[1], amount }]
}

function limitFor(window, index, observedAt) {
  if (!window || window.display === 'Unlimited') return null
  let used = window.used
  if (!Number.isFinite(used) && Number.isFinite(window.remaining)) used = 100 - window.remaining
  if (!Number.isFinite(used)) return null
  const name = String(window.name || '额度 ' + (index + 1)).trim()
  const usedPercent = Math.round(Math.min(100, Math.max(0, used)) * 100) / 100
  return {
    window: index + '-' + name,
    label: names.get(name.toLowerCase()) || name,
    usedPercent,
    resetsAt: timestamp(window.resetsAt),
    observedAt,
    state: usedPercent >= 100 ? 'reached' : usedPercent >= 90 ? 'warning' : 'ok'
  }
}

function accountTitle(provider, account, email) {
  const displayName = providerNames.get(provider) || provider
  if (provider === 'codex') {
    const user = account.user?.trim?.() || account.name?.trim?.()
    return user && user.toLowerCase() !== provider ? displayName + ' · ' + user : displayName
  }
  if (email) return displayName + ' · ' + email.slice(0, 1) + '***' + email.slice(email.indexOf('@'))
  const user = typeof account.user === 'string' ? account.user.trim() : ''
  return user && /[*…]/.test(user) ? displayName + ' · ' + user : displayName
}

function makeCard(account, index, merge, now) {
  const provider = String(account.provider || 'magpie').trim().toLowerCase()
  const brand = provider === 'opencode-go' ? 'opencode' : provider
  const pin = String(account.pin || '')
  const id = /^[a-zA-Z0-9._:/-]{1,90}$/.test(pin) ? 'pin-' + pin : 'row-' + index
  const email = typeof account.user === 'string' && /^[^\s@]+@[^\s@]+$/.test(account.user)
    ? account.user : null
  const title = accountTitle(provider, account, email)
  const readAt = timestamp(account.readAt)
  const observedAt = readAt ? Math.min(now, readAt) : now
  const card = { id, title, brand, observedAt, limits: [], balances: [] }
  if (account.plan) {
    const tier = String(account.plan).trim().slice(0, 48)
    card.tier = provider === 'codex' && tier.toLowerCase() === 'plus' ? 'Plus' : tier
  }
  if (!account.error) {
    card.balances = balances(account.balance)
    const windows = Array.isArray(account.windows) ? account.windows : []
    card.limits = windows.map((w, i) => limitFor(w, i, observedAt)).filter(Boolean)
  }
  if (!card.limits.length && !card.balances.length) {
    card.state = 'error'
    card.error = account.error ? '请在 Magpie 中检查该账号的连接状态。' : '暂时没有可显示的额度或余额。'
    return card
  }

  // Never win a native merge using the time we polled an undated or expired snapshot.
  const expired = card.limits.some(limit => limit.resetsAt && limit.resetsAt <= now)
  if (!readAt || expired) card.state = 'stale'
  else if (merge && email) card.accountEmail = email
  return card
}

async function accounts(now) {
  const result = await request('quotas?kept=1')
  if (!Array.isArray(result?.data)) throw new Error('Magpie 额度响应缺少账号列表。')
  const merge = await kettu.call('settings.get', 'merge')
  return result.data.filter(entry => entry && typeof entry === 'object').map((account, index) => ({
    card: makeCard(account, index, merge !== false, now),
    identity: typeof account.user === 'string' ? account.user.trim().toLowerCase() : null,
    served: timestamp(account.lastServedAt)
  }))
}

function poolLimit(members, key, label) {
  const windows = members.map(member => member[key])
  const total = windows.reduce((sum, window) => sum + window.usedPercent, 0)
  const reset = windows[0].resetsAt
  // Kettu zeros the entire bar at resetsAt. A partial reset must not clear the pool.
  const sharedReset = windows.every(window => window.resetsAt === reset) ? reset : null
  return {
    window: key,
    label,
    usedPercent: Math.round(total * 100 / members.length) / 100,
    resetsAt: sharedReset
  }
}

async function displayCards(entries) {
  const cards = entries.map(entry => entry.card)
  const mode = await kettu.call('settings.get', 'codexMode')
  if (mode === 'individual') return cards

  const byAccount = new Map()
  const included = new Set()
  for (const { card, identity } of entries) {
    if (card.brand !== 'codex' || card.tier !== 'Plus' || card.state) continue
    const fiveHour = card.limits.find(limit => limit.label === '5 小时')
    const weekly = card.limits.find(limit => limit.label === '7 天' || limit.label === '每周')
    if (!fiveHour || !weekly) continue
    const key = identity || card.id
    const previous = byAccount.get(key)
    if (!previous || previous.observedAt < card.observedAt) {
      byAccount.set(key, { five_hour: fiveHour, seven_day: weekly, observedAt: card.observedAt })
    }
    included.add(card)
  }
  if (byAccount.size < 2) return cards

  const members = Array.from(byAccount.values())
  const pool = {
    id: 'pool-codex-plus',
    // Kettu re-sorts external cards by their displayed title in account-name mode.
    title: '★ Codex Plus',
    brand: 'codex',
    pooled: { count: members.length },
    observedAt: Math.min(...members.map(member => member.observedAt)),
    limits: [
      poolLimit(members, 'five_hour', '5 小时'),
      poolLimit(members, 'seven_day', '7 天')
    ],
    balances: []
  }
  const details = mode === 'pool' ? cards.filter(card => !included.has(card)) : cards
  return [pool, ...details]
}

kettu.on('quota.read', async ({ now }) => {
  const cards = await displayCards(await accounts(now))
  return { version: 1, nextRefreshSeconds: await interval(), cards }
})

function remaining(limit) {
  return Number((100 - limit.usedPercent).toFixed(2)) + '%'
}

kettu.on('slot.item', async () => {
  const refreshSeconds = await interval()
  try {
    const entries = await accounts(Date.now())
    const recent = entries.filter(entry => entry.served).sort((a, b) => b.served - a.served)[0]
    if (!recent) return { text: 'Magpie', value: '暂无路由', refreshSeconds }
    const { card } = recent
    const item = { text: '最近 · ' + card.brand, detail: card.title, refreshSeconds }
    if (card.state) return { ...item, value: card.state === 'error' ? '读取失败' : '待同步' }
    if (!card.limits.length) {
      const balance = card.balances[0]
      return { ...item, value: balance.currency + ' ' + balance.amount.toFixed(2) }
    }
    const tightest = card.limits.reduce((a, b) => a.usedPercent >= b.usedPercent ? a : b)
    item.value = '余 ' + remaining(tightest)
    item.detail += ' · ' + card.limits.map(w => w.label + ' 剩余 ' + remaining(w)).join(' / ')
    if (tightest.usedPercent >= 90) item.tone = 'warning'
    return item
  } catch (error) {
    return { text: 'Magpie', value: '连接待检查', detail: error.message, refreshSeconds }
  }
})

function tokens(row) {
  // Magpie reports reasoning within output and separates both cache counts from input.
  return (row.input || 0) + (row.output || 0) + (row.cache_read || 0) + (row.cache_write || 0)
}

function summary(data) {
  const rate = Number.isFinite(data.cache_hit_rate) ? (100 * data.cache_hit_rate).toFixed(1) + '%' : '—'
  const cost = Number.isFinite(data.cost) ? { value: data.cost, ...money } : { value: '—' }
  return {
    type: 'stats',
    items: [
      { label: 'Token 总量', value: tokens(data) },
      { label: '请求数', value: data.calls, note: '失败 ' + (data.errors || 0) + ' 次' },
      { label: '估算费用', ...cost, note: data.unpriced > 0 ? '部分请求缺少价格' : '美元' },
      { label: '缓存命中率', value: rate }
    ]
  }
}

// A model can have one record per upstream account. Sum by the displayed dimension.
function usageRows(rows, field) {
  const groups = new Map()
  for (const row of rows) {
    const name = String(row[field] || row.name || row.id || '未知')
    const group = groups.get(name) || { name, calls: 0, tokens: 0, cost: null, unpriced: false }
    group.calls += row.calls || 0
    group.tokens += tokens(row)
    if (Number.isFinite(row.cost)) group.cost = (group.cost || 0) + row.cost
    if (row.unpriced > 0 || !Number.isFinite(row.cost)) group.unpriced = true
    groups.set(name, group)
  }
  return Array.from(groups.values())
}

function usageTable(id, title, label, rows) {
  return {
    type: 'table', id, title,
    columns: [
      { key: 'name', label },
      { key: 'calls', label: '请求数', sortable: true },
      { key: 'tokens', label: 'Token', sortable: true },
      { key: 'cost', label: '估算费用', sortable: true, ...money }
    ],
    sort: { column: 'tokens', descending: true },
    rows: usageRows(rows, id === 'models' ? 'model' : 'agent').slice(0, 1000).map((row, i) => ({
      id: 'row-' + i,
      cells: {
        name: row.name, calls: row.calls, tokens: row.tokens, cost: row.cost ?? '—'
      }
    })),
    empty: { title: '这个时段没有请求' }
  }
}

function breakdown(data, period) {
  const blocks = []
  const points = (data.series || []).filter(point => timestamp(point.time))
  if (points.length) {
    blocks.push({
      type: 'chart', chart: 'stacked-bar', title: period === 'today' ? '每小时 Token' : '每日 Token',
      times: points.map(point => timestamp(point.time)),
      series: [
        { name: '输入', values: points.map(p => p.input || 0) },
        { name: '输出', values: points.map(p => p.output || 0) },
        { name: '缓存读取', values: points.map(p => p.cache_read || 0) },
        { name: '缓存写入', values: points.map(p => p.cache_write || 0) }
      ]
    })
  }
  blocks.push(usageTable('models', '按模型', '模型', data.models || []))
  blocks.push(usageTable('agents', '按智能体', '智能体', data.agents || []))
  return blocks
}

function accountTable(cards) {
  return {
    type: 'table', id: 'accounts', title: '各账号最新额度',
    columns: [
      { key: 'account', label: '账号名称', sortable: true },
      { key: 'left', label: '剩余额度或余额' },
      { key: 'read', label: '同步时间', format: 'ago' }
    ],
    sort: { column: 'account' },
    rows: cards.slice(0, 64).map((card, i) => {
      const values = card.limits.map(w => w.label + ' 余 ' + remaining(w))
      for (const balance of card.balances) values.push(balance.currency + ' ' + balance.amount)
      const stale = card.state === 'stale' ? '待同步 · ' : ''
      return {
        id: 'account-' + i,
        cells: {
          account: card.pooled ? card.title + ' · ' + card.pooled.count + ' 个账号（等权）' : card.title,
          left: card.error || stale + values.join(' / '),
          read: card.state ? '—' : card.observedAt
        }
      }
    }),
    empty: { title: '请先在 Magpie 中添加账号' }
  }
}

async function loadUsage(period, dashboard) {
  const tasks = [request('usage?period=' + period)]
  if (dashboard) tasks.push(accounts(Date.now()).then(displayCards))
  const [usage, quotas] = await Promise.allSettled(tasks)
  const result = { period, refreshSeconds: await interval() }
  if (usage.status === 'rejected') result.usageError = usage.reason.message
  else if (!Number.isFinite(usage.value?.calls)) result.usageError = 'Magpie 用量响应缺少请求统计。'
  else result.data = usage.value
  if (quotas?.status === 'fulfilled') result.cards = quotas.value
  if (quotas?.status === 'rejected') result.quotaError = quotas.reason.message
  return result
}

function overviewUsage(data) {
  const series = (data.series || []).filter(row => timestamp(row.time)).map(row => ({
    time: timestamp(row.time),
    input: row.input || 0,
    output: row.output || 0,
    read: row.cache_read || 0,
    write: row.cache_write || 0,
    calls: row.calls || 0,
    cost: row.cost ?? null
  }))
  return {
    tokens: tokens(data), calls: data.calls, errors: data.errors || 0,
    cost: data.cost, unpriced: data.unpriced, hitRate: data.cache_hit_rate,
    read: data.cache_read || 0, output: data.output || 0, series,
    models: usageRows(data.models || [], 'model'),
    agents: usageRows(data.agents || [], 'agent')
  }
}

async function savedPeriod() {
  const saved = await kettu.call('storage.get', 'period')
  return Object.keys(periods).includes(saved) ? saved : 'today'
}

kettu.on('ui.message', async ({ view, message, frame }) => {
  if (view !== 'overview' || message?.type !== 'load' || !Number.isSafeInteger(message.id)) return
  const selected = Object.keys(periods).includes(message.period)
  const period = selected ? message.period : await savedPeriod()
  if (selected && message.save === true) await kettu.call('storage.set', 'period', period)
  if (message.refresh === true) await kettu.call('quota.invalidate')
  const { data, cards, ...state } = await loadUsage(period, true)
  await kettu.call('ui.postMessage', {
    ...state, id: message.id, type: 'snapshot', updated: Date.now(),
    usage: data && overviewUsage(data),
    cards: cards?.slice(0, 64).map(({ title, tier, pooled, limits, balances, state, error, observedAt }) =>
      ({ title, tier, pooled, limits, balances, state, error, observedAt }))
  }, { frame })
})

kettu.on('view.data', async ({ view }) => {
  const dashboard = view === 'dashboard'
  const period = dashboard ? await savedPeriod() : 'today'
  const blocks = []
  if (dashboard) {
    blocks.push({
      type: 'buttons',
      actions: Object.keys(periods).map(id => ({ id, label: periods[id], primary: period === id }))
    })
  }
  const { data, cards, refreshSeconds, usageError, quotaError } = await loadUsage(period, dashboard)
  if (usageError) {
    blocks.push({ type: 'notice', tone: 'warning', text: usageError })
  } else {
    blocks.push(summary(data))
    if (dashboard) blocks.push(...breakdown(data, period))
  }
  if (cards) blocks.push(accountTable(cards))
  else if (quotaError && quotaError !== usageError) {
    blocks.push({ type: 'notice', tone: 'warning', text: quotaError })
  }
  const actions = [{ id: 'refresh', label: '刷新' }]
  if (!dashboard) actions.push({ id: 'details', label: '查看详情', open: { view: 'overview' } })
  return { scope: ['Magpie 网关', periods[period]], refreshSeconds, blocks, actions }
})

kettu.on('view.action', async ({ action }) => {
  if (Object.keys(periods).includes(action)) await kettu.call('storage.set', 'period', action)
  else if (action === 'refresh') await kettu.call('quota.invalidate')
})

kettu.on('settings.changed', async () => {
  await kettu.call('views.refresh')
  await kettu.call('ui.postMessage', { type: 'settings' }, { view: 'overview' })
  await kettu.call('quota.invalidate')
})
