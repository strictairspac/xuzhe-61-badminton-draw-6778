<script setup lang="ts">
import { computed, ref } from 'vue'
import { time } from '../domain/analysis'
import { defaultFocusClub, matchLabel, policies, planReferees, qualifiedReferees, refereeName, type RefereePolicy } from '../domain/referees'
import type { Snapshot } from '../core/types'
import { useWorkspace, workspace } from '../store'

const app = useWorkspace()
const props = defineProps<{ run: Snapshot }>()
const matches = computed(() => props.run.result.matches ?? [])
const focusClub = computed(() => focusClubChoice.value)
const policy = ref<RefereePolicy>('focus-senior')
const focusClubChoice = ref(defaultFocusClub(matches.value))
const seat = ref<'甲席' | '乙席'>('甲席')
const focusIndex = ref(0)
const focusOptions = computed(() => matches.value.map((match, index) => ({
  value: index,
  label: `${matchLabel(index)} · ${match.teams.map(team => team.name).join(' / ')}`,
})))
const baseRevision = ref(app.state.roster?.revision ?? 0)
const error = ref('')
const plan = computed(() => {
  const club = focusMatch.value?.teams.some(team => team.group === focusClub.value) ? focusClub.value : ''
  return planReferees(matches.value, club, policy.value)
})
const focusMatch = computed(() => matches.value[focusIndex.value])
const focusTeam = computed(() => focusMatch.value?.teams.find(team => team.group === focusClub.value))
const focusClubs = computed(() => [...new Set(matches.value.flatMap(match => match.teams.map(team => team.group)))])
const roster = computed(() => app.state.roster?.runId === props.run.id ? app.state.roster : undefined)
const stale = computed(() => Boolean(app.state.roster && app.state.roster.revision !== baseRevision.value))

function submit() {
  error.value = workspace.publish(props.run.id, seat.value, plan.value.focusClub, policy.value, baseRevision.value)
  if (!error.value) baseRevision.value = app.state.roster?.revision ?? baseRevision.value
}
function reload() {
  workspace.refresh()
  baseRevision.value = app.state.roster?.revision ?? 0
  error.value = ''
}
function togglePolicy(value: RefereePolicy) {
  policy.value = value
  error.value = ''
}
</script>

<template>
  <section class="panel referee-board">
    <div class="referee-head">
      <h2>主裁排班</h2>
      <StatusPill :tone="stale ? 'warn' : 'neutral'">第 {{ baseRevision }} 版 → 第 {{ baseRevision + 1 }} 版</StatusPill>
    </div>
    <p class="referee-hint">
      到岗且具备执裁资格：<strong v-for="referee in qualifiedReferees()" :key="referee.id">{{ referee.name }}（{{ referee.club }}{{ referee.senior ? '，老裁判' : '，新裁判' }}）</strong>。
      焦点场按有 {{ focusClub || '桥东' }} 队的场次判定。同一裁判同一时段只吹一场，轮空不派人。
    </p>

    <div class="focus-row">
      <label class="field"><span>焦点场</span>
        <select :value="focusIndex" @change="focusIndex = Number(($event.target as HTMLSelectElement).value)">
          <option v-for="option in focusOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </label>
      <label class="field focus-club"><span>按哪支球队判焦点</span>
        <select v-model="focusClubChoice">
          <option v-for="club in focusClubs" :key="club" :value="club">{{ club }}</option>
        </select>
      </label>
      <p class="muted">{{ focusTeam ? `${focusMatch!.label}有${focusTeam.name}，焦点场应让老裁判掌场。` : '本批没有该社球队，焦点场不成立。' }}</p>
    </div>

    <div class="policy-row">
      <button v-for="option in policies" :key="option.value" type="button" class="policy"
        :aria-pressed="policy === option.value" @click="togglePolicy(option.value)">
        <strong>{{ option.label }}</strong><small>{{ option.hint }}</small>
      </button>
    </div>

    <table class="referee-table" aria-label="拟排主裁">
      <thead><tr><th scope="col">场次</th><th scope="col">场地</th><th scope="col">开场</th><th scope="col">对阵</th><th scope="col">主裁</th><th scope="col">兼顾情况</th></tr></thead>
      <tbody>
        <tr v-for="(shift, index) in plan.shifts" :key="shift.key">
          <th scope="row">{{ shift.label }}<small v-if="shift.focus">焦点</small></th>
          <td>{{ shift.court }} 号场</td>
          <td>{{ time(shift.start) }}</td>
          <td class="teams">{{ shift.teams.map(team => team.name).join(' / ') }}</td>
          <td>{{ shift.refereeId ? refereeName(shift.refereeId) : '—' }}</td>
          <td><StatusPill :tone="shift.tradeoff ? 'warn' : 'good'">{{ shift.tradeoff ? shift.note : '已兼顾' }}</StatusPill></td>
        </tr>
      </tbody>
    </table>

    <ul v-if="plan.notes.length" class="tradeoffs">
      <li v-for="note in plan.notes" :key="note">{{ note }}</li>
    </ul>
    <p v-else class="feedback good-text">本批每场都兼顾焦点场与避开自家球队。</p>

    <div class="actions publish-row">
      <label class="field seat-field"><span>提交席位</span>
        <select v-model="seat"><option>甲席</option><option>乙席</option></select>
      </label>
      <AppButton primary :disabled="app.state.role !== 'reviewer' || !matches.length" @click="submit">提交裁判排班</AppButton>
      <AppButton v-if="stale" @click="reload">加载最新第 {{ app.state.roster?.revision }} 版</AppButton>
    </div>
    <p v-if="app.state.role !== 'reviewer'" class="muted">请切换到复核员提交排班。</p>
    <p v-if="error" class="feedback" role="alert">{{ error }}</p>
    <p v-if="props.run.result.byes?.length" class="muted byes-line">
      轮空不派人：{{ props.run.result.byes.map(team => team.name).join('、') }}。
    </p>
    <div v-if="roster" class="published-hint">
      已提交第 {{ roster.revision }} 版（{{ roster.seat }}，{{ roster.publishedAt.slice(11, 16) }}），可在
      <RouterLink class="app-link" to="/handoff">裁判交接</RouterLink> 签到与换班。
    </div>
  </section>
</template>
