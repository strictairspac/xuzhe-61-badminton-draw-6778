export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type MatchTeam = { name: string; group: string }
export type MatchInfo = { key: string; label: string; court: number; start: number; latest: number; teams: MatchTeam[] }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot; matches?: MatchInfo[]; byes?: MatchTeam[] }
export type Parameters = Record<string, InputValue>

export type Referee = { id: string; name: string; club: string; qualified: boolean; senior: boolean }
export type PlannedShift = {
  key: string
  label: string
  court: number
  start: number
  teams: MatchTeam[]
  focus: boolean
  refereeId: string
  note: string
  tradeoff: boolean
}
export type RefereePlan = { shifts: PlannedShift[]; notes: string[]; focusClub: string }
export type ShiftAssignment = PlannedShift & { shiftId: string; checkedInAt?: string }
export type SupersededShift = {
  shiftId: string
  label: string
  court: number
  start: number
  refereeId: string
  checkedInAt?: string
  replacedAt: string
  replacedBy: string
  retriedAt?: string
  retryCount?: number
}
export type Roster = {
  runId: string
  revision: number
  seat: string
  focusClub: string
  publishedAt: string
  mutation: string
  shifts: ShiftAssignment[]
  superseded: SupersededShift[]
  tradeoffs: string[]
}
export type Seat = '甲席' | '乙席'

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }
export type Handoff = { runId: string; at: string; note: string }
export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; role: Role; roster?: Roster }
