import type { MatchInfo, PlannedShift, Referee, RefereePlan } from '../core/types'

export const referees: Referee[] = [
  { id: 'R01', name: '桥东老裁判', club: '桥东球社', qualified: true, senior: true },
  { id: 'R02', name: '无球社新裁判', club: '无球社', qualified: true, senior: false },
]

export type RefereePolicy = 'focus-senior' | 'avoid-club'

export const policies: { value: RefereePolicy; label: string; hint: string }[] = [
  { value: 'focus-senior', label: '焦点场老裁判优先', hint: '先保证有主队的那场由老裁判掌场，再尽量避开自家球队。' },
  { value: 'avoid-club', label: '避开自家球队优先', hint: '先保证裁判不碰本社球队，再考虑焦点场由谁掌场。' },
]

const ordinals = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛']

export function matchLabel(index: number) {
  return ordinals[index] ? `${ordinals[index]}场` : `第 ${index + 1} 场`
}

export function refereeName(id: string) {
  return referees.find(referee => referee.id === id)?.name ?? '未派主裁'
}

export function qualifiedReferees(pool: Referee[] = referees) {
  return pool.filter(referee => referee.qualified)
}

export function defaultFocusClub(matches: MatchInfo[], pool: Referee[] = referees) {
  const clubs = new Set(matches.flatMap(match => match.teams.map(team => team.group)))
  const host = qualifiedReferees(pool).find(referee => referee.senior)
  return host && clubs.has(host.club) ? host.club : ''
}

function isFocusMatch(match: MatchInfo, focusClub: string) {
  return Boolean(focusClub) && match.teams.some(team => team.group === focusClub)
}

function hasOwnTeam(match: MatchInfo, referee: Referee) {
  return match.teams.some(team => team.group === referee.club)
}

export function buildShifts(
  matches: MatchInfo[],
  focusClub: string,
  assignments: Record<string, string>,
  pool: Referee[] = referees,
): PlannedShift[] {
  const qualified = qualifiedReferees(pool)
  return matches.map((match, index) => {
    const label = matchLabel(index)
    const referee = qualified.find(item => item.id === assignments[match.key])
    const focus = isFocusMatch(match, focusClub)
    const own = referee ? match.teams.filter(team => team.group === referee.club) : []
    const reasons: string[] = []
    if (focus && (!referee || !referee.senior)) {
      reasons.push(`焦点场有${focusClub}队，应由老裁判掌场，实际${referee ? `由${referee.name}掌场` : '没有主裁'}`)
    }
    if (referee && own.length) {
      reasons.push(`${referee.name}属${referee.club}，${label}有${own.map(team => team.name).join('、')}，未能避开自家球队`)
    }
    if (!referee) reasons.push('没有可派的合格裁判')
    const note = reasons.length
      ? `${label}未能兼顾：${reasons.join('；')}。`
      : `${label}${focus ? '（焦点场）' : ''}由${referee!.name}掌场，已避开自家球队。`
    return {
      key: match.key, label, court: match.court, start: match.start, teams: match.teams,
      focus, refereeId: referee?.id ?? '', note, tradeoff: reasons.length > 0,
    }
  })
}

export function scheduleProblems(matches: MatchInfo[], shifts: PlannedShift[], pool: Referee[] = referees) {
  const qualified = qualifiedReferees(pool)
  const problems: string[] = []
  const byStart = new Map<number, { label: string; name: string }[]>()

  for (const [index, shift] of shifts.entries()) {
    const match = matches[index]
    if (!shift.refereeId) continue
    const referee = qualified.find(item => item.id === shift.refereeId)
    if (!referee) {
      problems.push(`${shift.label}的主裁不在到岗且具备资格的名单中。`)
      continue
    }
    const group = byStart.get(match.start) ?? []
    group.push({ label: shift.label, name: referee.name })
    byStart.set(match.start, group)
  }

  for (const group of byStart.values()) {
    const counts = new Map<string, string[]>()
    for (const row of group) {
      counts.set(row.name, [...(counts.get(row.name) ?? []), row.label])
    }
    for (const [name, labels] of counts) {
      if (labels.length > 1) problems.push(`${labels.join('、')}同时开打，${name}同一时段只能吹一场，不能兼派。`)
    }
  }
  return problems
}

const weights = {
  assign: 120,
  focusSenior: 1500,
  focusJunior: 200,
  focusSeniorAvoidMode: 300,
  ownClub: 1600,
  ownClubFocusMode: 60,
  empty: 1600,
  reuse: 25,
}

export function planReferees(
  matches: MatchInfo[],
  focusClub: string,
  policy: RefereePolicy = 'focus-senior',
  pool: Referee[] = referees,
): RefereePlan {
  const qualified = qualifiedReferees(pool)
  const assignments: Record<string, string> = {}
  const usedBefore = new Set<string>()

  if (matches.length && qualified.length) {
    const groups = new Map<number, number[]>()
    matches.forEach((match, index) => {
      const group = groups.get(match.start) ?? []
      group.push(index)
      groups.set(match.start, group)
    })
    for (const start of [...groups.keys()].sort((a, b) => a - b)) {
      const indices = groups.get(start)!.slice().sort((a, b) => {
        const focusA = isFocusMatch(matches[a], focusClub) ? 0 : 1
        const focusB = isFocusMatch(matches[b], focusClub) ? 0 : 1
        return focusA - focusB || matches[a].court - matches[b].court
      })
      const chosen: (Referee | undefined)[] = Array.from({ length: indices.length })
      const used = new Set<string>()
      let best = { score: -Infinity, count: -1, chosen: chosen.slice() }

      const scoreCandidate = () => {
        let score = 0
        let count = 0
        for (const [position, index] of indices.entries()) {
          const match = matches[index]
          const referee = chosen[position]
          if (!referee) {
            score -= weights.empty
            continue
          }
          count++
          score += weights.assign
          if (isFocusMatch(match, focusClub)) {
            score += referee.senior ? (policy === 'avoid-club' ? weights.focusSeniorAvoidMode : weights.focusSenior)
              : -weights.focusJunior
          }
          if (hasOwnTeam(match, referee)) score -= policy === 'focus-senior' ? weights.ownClubFocusMode : weights.ownClub
          if (usedBefore.has(referee.id)) score -= weights.reuse
        }
        if (score > best.score || (score === best.score && count > best.count)) {
          best = { score, count, chosen: chosen.slice() }
        }
      }

      const search = (position: number) => {
        if (position === indices.length) {
          scoreCandidate()
          return
        }
        chosen[position] = undefined
        search(position + 1)
        for (const referee of qualified) {
          if (used.has(referee.id)) continue
          used.add(referee.id)
          chosen[position] = referee
          search(position + 1)
          used.delete(referee.id)
        }
        chosen[position] = undefined
      }
      search(0)

      for (const [position, index] of indices.entries()) {
        const referee = best.chosen[position]
        if (!referee) continue
        assignments[matches[index].key] = referee.id
        usedBefore.add(referee.id)
      }
    }
  }

  const shifts = buildShifts(matches, focusClub, assignments, pool)
  return { shifts, notes: shifts.filter(shift => shift.tradeoff).map(shift => shift.note), focusClub }
}

