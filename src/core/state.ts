import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, storageKey, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { buildShifts, planReferees, qualifiedReferees, refereeName, scheduleProblems, type RefereePolicy } from '../domain/referees'
import { validateFields } from './validation'
import type { Item, Parameters, Role, Roster, Seat, Snapshot, State, SupersededShift } from './types'

function now() {
  return new Date().toISOString()
}

export function createWorkspace() {
  let current: State = readState() ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator' }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  function sync() {
    const stored = readState()
    if (!stored) return
    if (JSON.stringify(stored) === JSON.stringify(current)) return
    current = stored
    for (const refresh of observers) refresh()
  }

  // 排班写入后立刻回读，确认自己那一次改动仍留在存储里。
  // 两席同时写入时只有最后一次能回读成功，先写的一份被覆盖时返回撞期提示。
  function commitRoster(roster: Roster) {
    const next: State = { ...current, roster }
    const error = writeState(next)
    if (error) return error
    const stored = readState()
    if (stored?.roster?.mutation !== roster.mutation) {
      sync()
      return '另一席已同时提交排班，只认先写入的一份；本次未记入，请加载最新排班后重试。'
    }
    current = next
    for (const refresh of observers) refresh()
    return ''
  }

  // 两席可能各自开着页面同时操作。每次提交前先取存储里的最新排班，
  // 版本号对不上就拒绝，保证撞期时只认先写入的一份。
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', event => {
      if (event.key === null || event.key === storageKey) sync()
    })
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    refresh() { sync() },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
    publish(runId: string, seat: Seat, focusClub: string, policy: RefereePolicy, baseRevision: number) {
      sync()
      if (current.role !== 'reviewer') return '请切换到复核员后提交裁判排班。'
      const run = current.runs.find(row => row.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      const matches = run.result.matches ?? []
      if (!matches.length) return '这份演算没有可排主裁的对阵，轮空不派人。'
      if (current.roster && current.roster.revision !== baseRevision) {
        return `另一席已先提交第 ${current.roster.revision} 版排班，两席撞期只认一份；请加载最新排班后再提交。`
      }
      const plan = planReferees(matches, focusClub, policy)
      const problems = scheduleProblems(matches, plan.shifts)
      if (problems.length) return problems.join('')
      const shifts = plan.shifts.map(shift => ({ ...shift, shiftId: crypto.randomUUID() }))
      const archived: SupersededShift[] = (current.roster?.shifts ?? []).map(shift => ({
        shiftId: shift.shiftId, label: shift.label, court: shift.court, start: shift.start,
        refereeId: shift.refereeId, checkedInAt: shift.checkedInAt,
        replacedAt: now(), replacedBy: shifts.find(item => item.key === shift.key)?.shiftId ?? '',
      }))
      const roster: Roster = {
        runId,
        revision: baseRevision + 1,
        seat,
        focusClub,
        publishedAt: now(),
        mutation: crypto.randomUUID(),
        shifts,
        superseded: [...archived, ...(current.roster?.superseded ?? [])],
        tradeoffs: plan.notes,
      }
      return commitRoster(roster)
    },
    swap(shiftId: string, refereeId: string, seat: Seat, baseRevision: number) {
      sync()
      if (current.role !== 'reviewer') return '请切换到复核员后换班。'
      const roster = current.roster
      if (!roster) return '当前还没有已提交的裁判排班。'
      if (roster.revision !== baseRevision) {
        return `另一席已先提交第 ${roster.revision} 版排班，只认一份；请加载最新排班后再换班。`
      }
      const referee = qualifiedReferees().find(item => item.id === refereeId)
      if (!referee) return '接班的不在到岗且具备资格的裁判名单中。'
      const shift = roster.shifts.find(item => item.shiftId === shiftId)
      if (!shift) return '这个班次已经不存在，可能已被换班。'
      if (shift.refereeId === refereeId) return `${referee.name}已经是这个班次的主裁。`
      const twin = roster.shifts.find(item => item.shiftId !== shiftId && item.start === shift.start && item.refereeId === refereeId)
      if (twin && twin.refereeId === shift.refereeId) return '两场的主裁已是对调状态。'
      const successorId = crypto.randomUUID()
      const partnerId = crypto.randomUUID()
      const replaced: SupersededShift[] = [{
        shiftId: shift.shiftId, label: shift.label, court: shift.court, start: shift.start,
        refereeId: shift.refereeId, checkedInAt: shift.checkedInAt,
        replacedAt: now(), replacedBy: successorId,
      }]
      if (twin) replaced.unshift({
        shiftId: twin.shiftId, label: twin.label, court: twin.court, start: twin.start,
        refereeId: twin.refereeId, checkedInAt: twin.checkedInAt,
        replacedAt: now(), replacedBy: partnerId,
      })
      const assignments: Record<string, string> = {}
      for (const item of roster.shifts) if (item.refereeId) assignments[item.key] = item.refereeId
      assignments[shift.key] = refereeId
      if (twin) assignments[twin.key] = shift.refereeId
      const refreshed = buildShifts(roster.shifts.map(item => ({ key: item.key, label: item.label, court: item.court, start: item.start, latest: item.start, teams: item.teams })), roster.focusClub, assignments)
      const shifts = roster.shifts.map(item => {
        const isShift = item.shiftId === shift.shiftId
        const isTwin = twin && item.shiftId === twin.shiftId
        if (!isShift && !isTwin) return item
        return {
          ...item,
          shiftId: isShift ? successorId : partnerId,
          refereeId: isShift ? refereeId : shift.refereeId,
          note: refreshed.find(row => row.key === item.key)?.note ?? item.note,
          tradeoff: refreshed.find(row => row.key === item.key)?.tradeoff ?? item.tradeoff,
          checkedInAt: undefined,
        }
      })
      const next: Roster = {
        ...roster, revision: baseRevision + 1, seat, publishedAt: now(), mutation: crypto.randomUUID(), shifts,
        superseded: [...replaced, ...roster.superseded],
        tradeoffs: shifts.filter(item => item.tradeoff).map(item => item.note),
      }
      return commitRoster(next)
    },
    checkIn(shiftId: string, refereeId: string) {
      sync()
      if (current.role !== 'reviewer') return '请切换到复核员后签到。'
      const roster = current.roster
      if (!roster) return '当前还没有已提交的裁判排班。'
      const stale = roster.superseded.find(item => item.shiftId === shiftId)
      if (stale) {
        const retried = roster.superseded.map(item => item.shiftId === shiftId
          ? { ...item, retriedAt: now(), retryCount: (item.retryCount ?? 0) + 1 }
          : item)
        const staleNext: Roster = { ...roster, mutation: crypto.randomUUID(), superseded: retried }
        const staleError = commitRoster(staleNext)
        if (staleError) return staleError
        const currentShift = roster.shifts.find(item => item.label === stale.label)
        return `旧班次（${stale.label}·${refereeName(stale.refereeId)}）已由${refereeName(currentShift?.refereeId ?? '')}接班，本次旧签到不记入，也不覆盖接班人。`
      }
      const shift = roster.shifts.find(item => item.shiftId === shiftId)
      if (!shift) return '这个班次已经不存在，可能已被换班，请刷新排班后按新班次签到。'
      if (shift.refereeId !== refereeId) return `${shift.label}当前主裁是${refereeName(shift.refereeId)}，只有当值主裁可以签到。`
      if (shift.checkedInAt) return `${refereeName(refereeId)}已在 ${shift.checkedInAt.slice(11, 16)} 签到，无需重复。`
      const shifts = roster.shifts.map(item => item.shiftId === shiftId ? { ...item, checkedInAt: now() } : item)
      const checked: Roster = { ...roster, mutation: crypto.randomUUID(), shifts }
      const checkedError = commitRoster(checked)
      if (checkedError) return checkedError
      return ''
    },
  }
}

export const workspace = createWorkspace()
